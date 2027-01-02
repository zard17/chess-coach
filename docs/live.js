// Gemini Live (BidiGenerateContent) 연결: 마이크, 영상 프레임, 음성 재생, 도구 호출, 자동 재연결.
const URL_ = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=';
const b64 = buf => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const WORKLET = `registerProcessor('mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Int16Array(1600); this.n = 0; }
  process([i]) { const c = i[0]; if (c) for (const v of c) { this.b[this.n++] = Math.max(-1, Math.min(1, v)) * 32767;
    if (this.n === 1600) { this.port.postMessage(this.b.slice().buffer); this.n = 0; } } return true; } })`;

export class Live {
  // on: {status(text, state), said(text), turn(), listening(bool), stale(item) -> bool, tool(name, args) -> object}
  // wants(글) -> bool: 들은 말이 코치에게 한 말인지
  // micMode 'ptt': 버튼을 눌렀을 때만 마이크를 보낸다. 'call', 'open': 늘 듣되 wants가 참인 말에만 소리를 낸다.
  constructor({ key, model, system, tools, on, micMode }) {
    Object.assign(this, { key, model, system, tools, on, micMode });
    this.spokeAt = 0; this.listening = false; this.approved = false; this.dropping = false; this.held = []; this.heard = '';
    this.handle = null; this.ready = false; this.closed = false; this.tries = 0; this.queued = null;
    this.playing = new Set(); this.nextAt = 0; this.generating = false; this.muted = false;
  }
  // 버튼을 누른 순간에 불러야 소리 재생이 허용된다.
  async start(stream) {
    this.out = new AudioContext({ sampleRate: 24000 }); await this.out.resume();
    this.mic = new AudioContext({ sampleRate: 16000 }); await this.mic.resume();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    await this.mic.audioWorklet.addModule(url); URL.revokeObjectURL(url);
    const node = new AudioWorkletNode(this.mic, 'mic');
    this.mic.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(node);
    let idle = 0;
    node.port.onmessage = e => {
      const open = this.micMode === 'ptt' ? this.listening : !this.muted && !this.talking();
      // 입력이 120초 없으면 서버가 연결을 끊으므로, 마이크가 닫혀 있으면 20초마다 무음을 보낸다.
      if (!open && ++idle < 200) return;
      if (!open) new Uint8Array(e.data).fill(0);
      idle = 0; this.send({ realtimeInput: { audio: { data: b64(e.data), mimeType: 'audio/pcm;rate=16000' } } });
    };
    this.connect();
  }
  connect() {
    if (this.closed) return;
    this.on.status('연결 중', 'wait');
    const ws = this.ws = new WebSocket(URL_ + encodeURIComponent(this.key));
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(JSON.stringify({ setup: {
      model: 'models/' + this.model,
      generationConfig: { responseModalities: ['AUDIO'] },
      systemInstruction: { parts: [{ text: this.system }] },
      tools: [{ functionDeclarations: this.tools }],
      // 주변 소리가 코치의 말을 끊고 처음부터 다시 말하게 만들지 않게 한다.
      realtimeInputConfig: { activityHandling: 'NO_INTERRUPTION', automaticActivityDetection: { silenceDurationMs: 500 } },
      inputAudioTranscription: {}, outputAudioTranscription: {},
      contextWindowCompression: { slidingWindow: {} },
      sessionResumption: this.handle ? { handle: this.handle } : {},
    } }));
    ws.onmessage = e => {
      if (ws !== this.ws) return;
      this.receive(JSON.parse(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data)));
    };
    ws.onclose = e => {
      if (ws !== this.ws || this.closed) return;
      this.on.log('ws-close', { code: e.code, reason: e.reason, ready: this.ready });
      const wasReady = this.ready; this.ready = false; this.reset();
      if (wasReady) this.tries = 0;
      // 이어받기 표가 낡았으면 새 대화로 다시 붙는다.
      else if (this.handle) this.handle = null;
      if (++this.tries > 4 || (!wasReady && /key|quota|billing|permission|not found|not supported/i.test(e.reason)))
        return this.on.status('Gemini 연결 실패: ' + (e.reason || '코드 ' + e.code), 'bad');
      this.on.status('다시 연결 중' + (e.reason ? ': ' + e.reason : ''), 'wait');
      setTimeout(() => this.connect(), 500 * 2 ** this.tries);
    };
  }
  send(o) { if (this.ready && this.ws.readyState === 1) { this.ws.send(JSON.stringify(o)); return true; } return false; }
  // 코치의 목소리가 스피커에서 마이크로 되돌아와 스스로 대답하지 않게, 말하는 동안은 듣지 않는다.
  talking() { return this.playing.size > 0 || performance.now() - this.spokeAt < 250 && this.spokeAt > 0; }
  // 코치가 마지막으로 소리를 낸 뒤 지난 시간(ms)
  idleFor() { return this.playing.size || this.queued ? 0 : this.spokeAt ? performance.now() - this.spokeAt : 1e9; }
  listen(on) {
    clearTimeout(this.timer);
    if (on && !this.ready) return;
    if (on) { this.hush(); this.dropping = this.generating; this.queued = null; this.timer = setTimeout(() => this.listen(false), 12000); }
    else if (this.listening) this.send({ realtimeInput: { audioStreamEnd: true } });
    this.listening = on; this.on.listening(on);
  }
  // 코치가 말하는 중이면 끝난 뒤에 최신 알림 하나만 보낸다.
  // item: {text, fen, valid, big}
  notify(item) { if (this.queued?.big && !item.big && !this.on.stale(this.queued)) return; this.queued = item; this.flush(); }
  flush() {
    if (this.queued && this.on.stale(this.queued)) this.queued = null;
    if (!this.queued || this.generating || this.listening || this.playing.size || !this.ready) return;
    if (this.send({ realtimeInput: { text: this.queued.text } })) { this.on.log('told', { text: this.queued.text }); this.queued = null; this.approve(); this.generating = true; this.watch(); }
  }
  // 주변 대화에 만든 대답은 소리로 내지 않고 버린다.
  approve() { this.approved = true; for (const f of this.held) f(); this.held = []; }
  allowed() { return this.micMode === 'ptt' || this.approved; }
  emit(f) { if (this.dropping) return; if (this.allowed()) f(); else this.held.push(f); }
  reset() { this.generating = this.approved = this.dropping = false; this.held = []; this.heard = ''; }
  // 코치가 대답하지 않기로 하면 끝 신호가 없을 수 있어, 조용하면 차례를 끝낸다.
  watch() { clearTimeout(this.quiet); this.quiet = setTimeout(() => { this.reset(); this.flush(); }, 15000); }
  async receive(m) {
    this.watch();
    if (m.setupComplete) { this.ready = true; this.on.status('코치 연결됨', 'ok'); this.flush(); }
    if (m.sessionResumptionUpdate?.resumable && m.sessionResumptionUpdate.newHandle) this.handle = m.sessionResumptionUpdate.newHandle;
    if (m.goAway) { this.on.log('go-away'); this.ready = false; const old = this.ws; this.connect(); old.close(); return; }
    const c = m.serverContent;
    if (c) {
      if (c.interrupted) { this.hush(); this.generating = false; }
      for (const p of c.modelTurn?.parts ?? []) if (p.inlineData) { this.generating = true; if (this.listening && !this.dropping) this.listen(false); this.emit(() => this.play(p.inlineData.data)); }
      if (c.inputTranscription?.text) { this.heard += c.inputTranscription.text; if (this.on.wants(this.heard)) this.approve(); }
      if (c.outputTranscription?.text) this.emit(() => this.on.said(c.outputTranscription.text));
      if (c.interrupted) this.on.log('interrupted');
      // 부르지 않은 주변 대화의 내용은 남기지 않고, 무시했다는 사실만 남긴다.
      if (c.turnComplete) { this.on.log('turn', this.allowed() && !this.dropping ? { heard: this.heard } : { ignored: true }); this.reset(); this.on.turn(); this.flush(); }
    }
    if (m.toolCall) {
      const ws = this.ws;
      const functionResponses = await Promise.all(m.toolCall.functionCalls.map(async f => {
        let response; try { response = await this.on.tool(f.name, f.args ?? {}); } catch (e) { response = { error: e.message }; }
        this.on.log('tool', { name: f.name, args: f.args, response: response.error ?? (f.name === 'get_position' ? response.recommended_now : response) });
        return { id: f.id, name: f.name, response };
      }));
      if (ws === this.ws) this.send({ toolResponse: { functionResponses } });
    }
  }
  play(data) {
    const s = atob(data), n = s.length >> 1; if (!n) return;
    const buf = this.out.createBuffer(1, n, 24000), ch = buf.getChannelData(0);
    for (let i = 0; i < n; i++) ch[i] = ((s.charCodeAt(2 * i) | s.charCodeAt(2 * i + 1) << 8) << 16 >> 16) / 32768;
    const src = this.out.createBufferSource(); src.buffer = buf; src.connect(this.out.destination);
    this.nextAt = Math.max(this.nextAt, this.out.currentTime + .05); src.start(this.nextAt); this.nextAt += buf.duration;
    this.playing.add(src); src.onended = () => { this.playing.delete(src); this.spokeAt = performance.now(); this.flush(); };
  }
  hush() { for (const s of this.playing) { s.onended = null; s.stop(); } this.playing.clear(); this.nextAt = 0; }
  stop() { clearTimeout(this.timer); clearTimeout(this.quiet); this.closed = true; this.ready = false; this.ws?.close(); if (this.out) this.hush(); this.out?.close(); this.mic?.close(); }
}

// 색 차이로 확신이 없을 때 전후 사진을 보여 주고 후보 중에서 고르게 한다.
export async function askVision({ key, model, before, after, fen, side, turn, candidates }) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [
        { text: `Two photos of the same chessboard from the same camera. White's home side is at the ${side} of the photo. Nearer pieces can hide farther ones. Position in the first photo (FEN): ${fen}. ${turn} moved at most once between the photos. Which move was completed? Answer "none" if no move was completed, a hand hides the board, or you are not sure.\nBefore:` },
        { inlineData: { mimeType: 'image/jpeg', data: before } }, { text: 'After:' }, { inlineData: { mimeType: 'image/jpeg', data: after } }] }],
      generationConfig: { responseMimeType: 'application/json', responseSchema: { type: 'OBJECT', properties: { move: { type: 'STRING', enum: [...candidates, 'none'] } }, required: ['move'] } },
    }),
  });
  if (!r.ok) throw new Error('사진 확인 실패 ' + r.status);
  const j = await r.json(), t = j.candidates?.[0]?.content?.parts?.filter(p => p.text && !p.thought).map(p => p.text).join('');
  const move = JSON.parse(t).move;
  return candidates.includes(move) ? move : null;
}
