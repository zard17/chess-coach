import { Chess } from './vendor/chess.js';
import { warp, cellDiff, normalize, sortCorners, rotate, isConvex, matchMove, homography, detect, snap } from './vision.js';
import { Scene, orient, position, palette, change, read, motion, nudge, slide, agree, wrong, measure } from './scene.js';
import { NAME, SIDE, RULE, josa, who, words, whyNot, canGo, danger, mateNow } from './rules.js';
import { Engine } from './engine.js';
import { Live, askVision } from './live.js';
import { log, hide, send, clear } from './log.js';

const VERSION = '2027-01-02a';
// 화면과 코드의 버전이 다르면(브라우저 캐시) 새 화면을 한 번 다시 받는다.
if (document.querySelector('meta[name=version]')?.content !== VERSION && !location.search.includes('fresh=')) {
  location.replace(location.pathname + '?fresh=' + VERSION); throw new Error('새 버전을 받는 중');
}

const $ = id => document.getElementById(id), v = $('v'), ov = $('ov');
const VISION_MODEL = 'gemini-3.8-flash';
const GLYPH = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' };
const cfg = {}, FIELDS = ['key', 'side_', 'hint', 'talk_', 'mic', 'model', 'mode', 'level', 'grade_'];
const store = { get: k => { try { return localStorage.getItem('coach.' + k); } catch { return null; } }, set: (k, x) => { try { localStorage.setItem('coach.' + k, x); } catch {} } };
// 대화형 코치로 바뀌면서 기본값이 달라졌다. 예전에 저장된 값은 한 번만 새 기본값으로 바꾼다.
if (!store.get('talkative')) { store.set('talkative', '1'); if (store.get('key')) { store.set('side_', 'both'); store.set('mic', 'open'); store.set('talk_', 'all'); } }
for (const f of FIELDS) { const s = store.get(f); if (s) $(f).value = s; }
function keyView() {
  const k = store.get('key'); $('saved').hidden = !k; $('keyBox').hidden = !!k;
  $('tail').textContent = k ? '끝자리 ' + k.slice(-4) : '';
}
keyView();
const remoteView = () => { $('remote').hidden = !window.coachLog.code(); };
remoteView(); $('remoteOff').onclick = () => { window.coachLog.set(''); remoteView(); };
const solo = () => cfg.mode === 'solo';
function modeView() {
  const on = $('mode').value === 'solo';
  document.querySelectorAll('#setup .solo').forEach(e => { e.hidden = !on; }); document.querySelectorAll('#setup .cam').forEach(e => { e.hidden = on; });
  $('begin').textContent = on ? '연습 시작' : '카메라 켜기';
}
$('mode').onchange = modeView; modeView();
$('change').onclick = () => { $('saved').hidden = true; $('keyBox').hidden = false; $('key').value = ''; $('key').focus(); };
$('forget').onclick = () => { try { localStorage.removeItem('coach.key'); } catch {} $('key').value = ''; keyView(); };
// Chrome 비밀번호 관리자에도 저장을 권해, 같은 Google 계정의 다른 기기에서 자동으로 채워지게 한다.
function remember(key) {
  if (!key || key === store.get('key') || !window.PasswordCredential) return;
  try { navigator.credentials.store(new PasswordCredential({ id: '체스 코치 Gemini 키', password: key })).catch(() => {}); } catch {}
}

let stream, engine, live, corners = [], drag = -1, playing = false;
let game = new Chess(), shots = null, banned = new Map(), analyses = new Map(), selected = null;
const grab = document.createElement('canvas'), gctx = grab.getContext('2d', { willReadFrequently: true });
const msg = t => { if ($('msg').textContent !== t) log('msg', { text: t }); $('msg').textContent = t; };
const tag = (id, t, c) => { $(id).textContent = t; $(id).className = c || ''; };

$('setup').onsubmit = async e => {
  e.preventDefault(); $('err').textContent = '';
  remember($('key').value.trim());
  for (const f of FIELDS) { cfg[f] = $(f).value.trim(); store.set(f, cfg[f]); }
  if (solo()) cfg.side_ = 'w';
  hide(cfg.key); log('start', { version: VERSION, settings: { ...cfg, key: !!cfg.key }, agent: navigator.userAgent });
  const btn = e.submitter; const label = btn?.textContent; if (btn) { btn.disabled = true; btn.textContent = '켜는 중'; }
  try {
    const video = solo() ? false : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };
    if ((video || cfg.key) && !navigator.mediaDevices?.getUserMedia) throw new Error('카메라는 https 주소나 localhost에서만 열립니다.');
    if (video || cfg.key) stream = await navigator.mediaDevices.getUserMedia({
      video,
      audio: cfg.key ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
    });
    if (video) { v.srcObject = stream; await v.play(); }
    engine = new Engine(); tag('sEng', '엔진 준비', 'ok');
    if (cfg.key) {
      live = new Live({ key: cfg.key, model: cfg.model, system: persona(), tools: TOOLS, micMode: cfg.mic, on: { wants,
        status: (t, c) => { tag('sLive', t, c); if (c === 'bad') msg(t); log('live', { text: t }); }, said, log, turn: endTurn, tool, stale: i => !playing || (i.valid ? !i.valid() : i.fen !== game.fen()),
        listening: on => { $('talk').textContent = on ? '듣는 중 (누르면 끝)' : '말하기'; $('talk').className = on ? 'main' : ''; } } });
      $('talk').textContent = cfg.mic === 'ptt' ? '말하기' : '마이크 끄기';
      await live.start(stream);
    } else $('talk').hidden = true, tag('sLive', '음성 없음 (키 없음)', 'wait');
    $('setup').hidden = true; $('play').hidden = false;
    lock(); if (solo()) startSolo(); else { calibrate(); setInterval(look, 200); setInterval(idle, 1000); }
  } catch (err) {
    log('error', { text: `${err.name}: ${err.message}` });
    stream?.getTracks().forEach(t => t.stop()); live?.stop(); live = null;
    $('err').textContent = err.name === 'NotAllowedError' ? '카메라나 마이크 권한이 거절됐어요. 브라우저 사이트 설정에서 허용해 주세요.' + (solo() ? ' API 키를 지우면 마이크 없이도 연습할 수 있어요.' : '') : err.message;
  }
  if (btn) { btn.disabled = false; btn.textContent = label; }
};
async function lock() { try { await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (!document.hidden && stream) lock(); });

// ---------- 판 맞추기 ----------
let hunt = 0;
// 판을 스스로 찾아 시작한다. 두 번 이어서 같은 자리에서 찾아야 믿는다.
function calibrate() {
  playing = false; corners = [];
  $('calib').hidden = false; $('game').style.display = 'none'; $('go').disabled = true;
  msg('체스판을 찾고 있어요. 판 전체가 화면에 들어오게 비춰 주세요.'); tag('sEye', ''); draw(); search(++hunt, null, 0);
}
function search(id, last, tries) {
  if (id !== hunt || playing) return;
  let found = null;
  if (v.videoWidth && !document.hidden) {
    const f = detect(frame());
    if (f) {
      const s = small(), o = orient(toSmall(f.corners), s, position(game)), c = toBig(o.corners), bad = wrong(o.sc, s.data, position(game), o);
      const ready = fits(o) && bad.length <= 6;
      const cell = Math.hypot(c[2].x - c[3].x, c[2].y - c[3].y) / 8, same = last && c.every((p, i) => Math.hypot(p.x - last[i].x, p.y - last[i].y) < cell * .3);
      found = c; corners = c; $('go').disabled = false; draw();
      if (same && ready) { log('found', { corners: c, score: f.score, fit: +o.score.toFixed(2), tilt: Math.round(o.sc.tilt), bad, tries }); return $('go').onclick(); }
      msg(ready ? '판을 찾았어요. 곧 시작합니다.' : ply() ? '판을 찾았어요. 백과 흑 표시가 맞으면 시작을 누르세요.' : '판을 찾았어요. 말을 시작 배치로 놓으면 저절로 시작합니다.');
    } else if (tries === 6) { log('not-found', { video: [v.videoWidth, v.videoHeight] }); msg('판을 아직 못 찾았어요. 판 전체가 보이는지 확인하거나, 모서리 찍기를 눌러 직접 알려 주세요.'); }
  }
  setTimeout(search, 350, id, found, tries + 1);
}
function manual() {
  hunt++; corners = []; $('go').disabled = true; draw();
  msg('카메라 화면에서 체스판의 네 모서리를 눌러 주세요 (0/4). 조금 빗나가도 알아서 맞춰요.');
}
const toVideo = e => { const r = ov.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * v.videoWidth, y: (e.clientY - r.top) / r.height * v.videoHeight }; };
ov.onpointerdown = e => {
  if (playing) return;
  hunt++;
  const p = toVideo(e), near = v.videoWidth * .05;
  drag = corners.findIndex(c => Math.hypot(c.x - p.x, c.y - p.y) < near);
  if (drag < 0 && corners.length < 4) { corners.push(p); if (corners.length === 4) place(); else msg(`네 모서리를 눌러 주세요 (${corners.length}/4).`); }
  if (drag >= 0) ov.setPointerCapture(e.pointerId);
  draw();
};
ov.onpointermove = e => { if (drag >= 0) { corners[drag] = toVideo(e); draw(); } };
ov.onpointerup = ov.onpointercancel = () => { if (drag >= 0) { drag = -1; check(); } };
function place() {
  corners = sortCorners(corners); if (!check()) return;
  const img = frame(), best = [0, 1].flatMap(n => snap(img, rotate(corners, n), true).slice(0, 1)).sort((x, y) => y.score - x.score)[0];
  if (best?.score > .5) corners = best.corners;
  const o = orient(toSmall(corners), small(), position(game)); corners = toBig(o.corners);
  msg(fits(o) ? '백과 흑 표시가 맞는지 보고 시작을 누르세요.' : '방향을 확신하지 못했어요. 백과 흑 표시를 확인하고, 다르면 방향을 돌려 주세요.');
}
function check() {
  const ok = corners.length === 4 && isConvex(corners); $('go').disabled = !ok;
  if (corners.length === 4 && !ok) msg('네 점이 판 모양이 아니에요. 점을 끌어 옮기거나 다시 찍어 주세요.');
  return ok;
}
$('reset').onclick = manual; $('again').onclick = calibrate;
$('turn').onclick = () => { hunt++; if (corners.length === 4) { corners = rotate(corners, 2); draw(); msg('백과 흑 표시가 맞으면 시작을 누르세요.'); } };
$('go').onclick = () => {
  hunt++; playing = true; lost = shaky = 0; $('calib').hidden = true; $('game').hidden = false; $('game').style.display = 'grid';
  // 진행 중인 판을 다시 맞춘 것이면 지금 화면을 현재 국면으로 본다.
  if (!ply()) told.clear(); warned = ''; banned.clear(); steady = 0; prev = null; anchor(small());
  log('board', { corners, tall, tilt: Math.round(scene.tilt), usual: [...usual], video: [v.videoWidth, v.videoHeight], fen: game.fen(), frame: photo() });
  talkView(); showGrade('');
  msg(SIDE[game.turn()] + ' 차례예요.'); draw(); render(); think();
  // 첫인사로 소리가 나는지 바로 알 수 있게 한다.
  if (ply()) return;
  tell('이제 게임 시작. 옆에 앉은 코치로서 반갑게 한 문장으로 시작 인사를 하고 백부터 두라고 해 줘. 앱이나 카메라 이야기는 하지 마.', { valid: () => ply() <= 2 });
};
$('recal').onclick = calibrate;

function draw() {
  ov.width = v.videoWidth || 1280; ov.height = v.videoHeight || 720;
  const c = ov.getContext('2d'), s = ov.width / 100;
  if (corners.length === 4) {
    const H = homography(corners); c.strokeStyle = playing ? '#ffcf4a66' : '#ffcf4a'; c.lineWidth = s / 4; c.beginPath();
    for (let i = 0; i <= 8; i++) for (const [a, b] of [[H(i / 8, 0), H(i / 8, 1)], [H(0, i / 8), H(1, i / 8)]]) { c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); }
    c.stroke();
    if (!playing) {
      c.font = `bold ${s * 5}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = s; c.strokeStyle = '#000';
      for (const [t, y] of [['흑', .1], ['백', .9]]) { const p = H(.5, y); c.strokeText(t, p.x, p.y); c.fillStyle = '#fff'; c.fillText(t, p.x, p.y); }
    }
  }
  if (!playing) for (const p of corners) { c.beginPath(); c.arc(p.x, p.y, s * 1.6, 0, 7); c.fillStyle = '#ffcf4acc'; c.fill(); }
}

// ---------- 보기 ----------
function frame() {
  grab.width = v.videoWidth; grab.height = v.videoHeight; gctx.drawImage(v, 0, 0);
  return gctx.getImageData(0, 0, grab.width, grab.height);
}
// 수를 읽을 때는 작은 화면만 쓴다. 폰에서도 가볍게 돌아간다.
const tiny = document.createElement('canvas'), tctx = tiny.getContext('2d', { willReadFrequently: true });
const scale = () => 640 / Math.max(v.videoWidth, v.videoHeight), zoom = (c, k) => c.map(p => ({ x: p.x * k, y: p.y * k }));
const toSmall = c => zoom(c, scale()), toBig = c => zoom(c, 1 / scale());
function small() {
  const k = scale(), w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k); if (tiny.width !== w || tiny.height !== h) { tiny.width = w; tiny.height = h; }
  tctx.drawImage(v, 0, 0, w, h); return tctx.getImageData(0, 0, w, h);
}
const ply = () => game.history().length, fits = o => o.score > .6 && o.lead > .08 && o.upright > 30;
// views[n]: n수째 국면의 화면. scene은 지금 시점, off는 폰이 그 뒤로 조금 밀린 만큼.
let tall = 1, odd = 0, scene = null, views = [], pal = null, off = [0, 0], usual = new Set(), warned = '', doubtful = '';
let prev = null, steady = 0, asking = false, asked = null, lost = 0, shaky = 0, located = 0, eyeWas = '', pending = null, since = Date.now();
function eye(t, c, data) { tag('sEye', t, c); if (t !== eyeWas) { eyeWas = t; log('eye', { text: t, ...data }); } }
// 지금 화면을 지금 국면의 기준으로 삼는다.
function anchor(img) {
  tall = measure(toSmall(corners), img, position(game)); scene = new Scene(toSmall(corners), img.width, img.height, false, tall); off = [0, 0]; views = []; keep(img.data);
  usual = new Set(wrong(scene, img.data, position(game)));
}
function keep(data) { views[ply()] = data; views.length = ply() + 1; pal = palette(scene, data, scene.label(position(game))); shots = shot(); asked = pending = null; odd = 0; since = Date.now(); }
function look() {
  if (!playing || !v.videoWidth || !scene) return;
  const { width: w, height: h, data: raw } = small(), n = ply(), ref = views[n]; if (!ref) return;
  if (w !== scene.w || h !== scene.h) { msg('화면 방향이 바뀌었어요. 판을 다시 찾을게요.'); return calibrate(); }
  // 손에 들어 조금 흔들리는 것은 따라가고, 판 위에서 움직이는 것만 움직임으로 친다.
  const shift = prev ? nudge(scene, prev, raw) : [0, 0], shake = prev ? motion(scene, prev, slide(raw, w, h, shift)) : 0, moving = shake > .02; prev = raw;
  steady = moving ? 0 : steady + 1; shaky = moving ? shaky + 1 : steady >= 3 ? 0 : shaky;
  if (shaky === 50) msg('판 위가 계속 움직여 보여요. 폰을 거치대에 세워 두면 수를 더 잘 읽어요.');
  if (steady < 3) { if (shaky > 25 && Date.now() - located > 5000) relocate(); return eye('움직임 기다리는 중', 'wait', { shake: +shake.toFixed(3) }); }
  off = nudge(scene, ref, raw, off); let now = slide(raw, w, h, off), ch = change(scene, ref, now);
  if (ch.area < .22) {
    lost = odd = 0; pending = asked = null; eye('판 보는 중', 'ok'); banned.delete(n);
    // 햇빛 변화만 천천히 따라간다. 작은 변화가 남아 있으면 기준을 바꾸지 않는다.
    if (ch.area < .03 && steady % 10 === 0) { views[n] = now; pal = palette(scene, now, scene.label(position(game))); }
    if (steady % 8 === 0) doubtBoard(now); return;
  }
  // 물렀으면 바로 앞 국면의 화면과 같아진다.
  if (n && views[n - 1] && change(scene, views[n - 1], now).area < .18) { undo(false); msg('한 수 물렀어요. ' + SIDE[game.turn()] + ' 차례예요.'); return; }
  let r = read(scene, game, ch, now, pal, banned.get(n));
  // 위에서 내려다볼 때는 칸 색만 비교하는 방법이 더 잘 읽는 경우가 있다.
  if (r.kind !== 'move' && r.kind !== 'illegal' && scene.tilt > 50) {
    const top = d => warp({ data: d, width: w, height: h }, scene.corners), q = matchMove(game, normalize(cellDiff(top(ref), top(now))), banned.get(n)); if (q.kind === 'move') r = q;
  }
  const key = r.kind + (r.moves ?? [r.from, r.to]).join();
  if (r.kind === 'move') {
    // 한 번 더 같은 답이 나와야 믿는다. 아주 분명하면 바로 적는다.
    if (r.s < .75 && pending?.key !== key) { pending = { key, n: 1 }; return; }
    lost = 0; log('read', { fen: game.fen(), moves: r.moves, score: +r.s.toFixed(2), area: +ch.area.toFixed(2), tilt: Math.round(scene.tilt), before: jpeg(ref, w, h), after: jpeg(now, w, h) });
    for (const m of r.moves) commit(m, now, 'camera'); return;
  }
  // 사용자가 방금 취소한 수라면 규칙 위반이 아니라 잘못 읽은 것이다.
  if (banned.has(n) && r.kind !== 'blocked') r = { kind: 'unsure', s: r.s, candidates: r.candidates ?? legalMoves().filter(m => !banned.get(n).has(m.san) && (!r.from || m.from === r.from)).slice(0, 10).map(m => m.san) };
  pending = pending?.key === key ? { key, n: pending.n + 1, at: pending.at, said: pending.said } : { key, n: 1, at: Date.now() };
  const held = Date.now() - pending.at;
  // 말의 키를 잘못 쟀을 수도 있다. 다른 키로 보면 분명한 수가 나오는지 확인한다.
  const t = [.45, .7, 1, 1.25][++odd - 2];
  if (t && Math.abs(t - tall) > .1 && ch.area < 3.5) {
    const sc = new Scene(scene.corners, w, h, false, t), p2 = palette(sc, ref, sc.label(position(game))), q = read(sc, game, change(sc, ref, now), now, p2, banned.get(n));
    if (q.kind === 'move' && q.s > Math.max(.7, (r.s ?? 0) + .05)) { log('tall', { from: tall, to: t, moves: q.moves, s: +q.s.toFixed(2), instead: key }); tall = t; scene = sc; pal = p2; pending = null; odd = 0; return; }
  }
  if (r.kind === 'illegal' && r.s > .68) { eye('둘 수 없는 자리', 'wait', { from: r.from, to: r.to, s: r.s }); if (held > 900 && !pending.said) { pending.said = true; explain(r.from, r.to); } if (held < 8000) return; }
  if (r.kind === 'lift' && game.get(r.from)?.color === game.turn()) { eye('말을 들고 있음', 'wait', { from: r.from }); if (held > 2200 && !pending.said) { pending.said = true; lifted(r.from); } if (held < 12000) return; }
  lost++; eye(r.kind === 'blocked' ? '판이 가려졌거나 폰이 움직였어요' : '수 확인 중', 'wait', { kind: r.kind, area: +ch.area.toFixed(2), s: r.s, off });
  // 폰을 옮겼으면 새 자리에서 판을 다시 찾는다. 계속 못 찾으면 점점 드물게 시도한다.
  if (lost >= 4 && Date.now() - located > Math.min(8000, 1200 + lost * 60) && relocate()) return;
  if (r.kind === 'blocked') { if (lost === 40) msg('판이 잘 안 보여요. 판 전체가 보이게 해 주세요. 안 되면 판 다시 맞추기를 눌러 주세요.'); return; }
  if (steady < 10) return;
  if (asked && change(scene, asked, now).area < .25) return;
  asked = now; log('unsure', { fen: game.fen(), kind: r.kind, candidates: r.candidates, before: jpeg(ref, w, h), after: jpeg(now, w, h) });
  if (r.candidates?.length) doubt(now, r.candidates); else msg(HELP);
}
// 폰의 자리가 바뀌었으면 판을 다시 찾아 그 시점에 맞춘다. 새로 맞췄으면 true
function relocate() {
  located = Date.now(); const f = detect(frame()); if (!f) return false;
  const s = small(), pos = position(game), o = orient(toSmall(f.corners), s, pos, tall); if (!fits(o)) return false;
  const c = o.corners, cell = Math.hypot(c[2].x - c[3].x, c[2].y - c[3].y) / 8, far = Math.max(...c.map((p, i) => Math.hypot(p.x - scene.corners[i].x - off[0], p.y - scene.corners[i].y - off[1])));
  if (far < cell * .3) return false;
  const bad = wrong(o.sc, s.data, pos, o), cur = o.score;
  // 옮기는 사이에 한 수를 두었는지 색으로 견주어 본다.
  const next = legalMoves().map(m => { game.move(m.san); const q = position(game); game.undo(); return { san: m.san, q, v: agree(o.sc, s.data, q).score }; }).sort((a, b) => b.v - a.v);
  const moved = next[0] && next[0].v > cur + .004 && next[0].v > (next[1]?.v ?? 0) + .002 && bad.length > wrong(o.sc, s.data, next[0].q).length ? next[0].san : null;
  log('relocate', { from: corners, to: toBig(c), fit: +cur.toFixed(3), tilt: Math.round(o.sc.tilt), bad, moved, top: next.slice(0, 3).map(x => [x.san, +x.v.toFixed(3)]) });
  corners = toBig(c); lost = 0; prev = null; draw(); anchor(s);
  if (moved) commit(moved, s.data, 'moved-camera'); else msg('새 자리에서 판을 다시 맞췄어요. ' + SIDE[game.turn()] + ' 차례예요.');
  return true;
}
// 두 칸 이상 어긋나 보이면 수를 잘못 읽었을 수 있으니 알려 준다.
function doubtBoard(now) {
  const bad = wrong(scene, now, position(game)).filter(q => !usual.has(q)), key = bad.join();
  // 방금 옮겼다는 칸이 비어 보이거나 두 칸 이상 다르면 의심한다.
  if (bad.length < 2 && !bad.includes(game.history({ verbose: true }).at(-1)?.to) || bad.length > 12) { if (warned) { warned = ''; msg(SIDE[game.turn()] + ' 차례예요.'); } doubtful = ''; return; }
  if (key !== doubtful) { doubtful = key; return; }
  if (key === warned) return;
  warned = key; log('mismatch', { bad, fen: game.fen() }); msg(`실제 판과 달라 보여요 (${bad.slice(0, 4).join(', ')}). 아래 판이 틀렸으면 한 수 취소를 누르고 고쳐 주세요.`);
}
function jpeg(d, w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(d), w, h), 0, 0); return c.toDataURL('image/jpeg', .7).split(',')[1]; }
function photo() {
  const c = document.createElement('canvas'); c.width = 960; c.height = 960 * v.videoHeight / v.videoWidth;
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .7).split(',')[1];
}
// 사진 확인에는 판과 그 둘레만 잘라 쓴다.
function shot() {
  const xs = corners.map(p => p.x), ys = corners.map(p => p.y), m = (Math.max(...xs) - Math.min(...xs)) * .12, x = Math.max(0, Math.min(...xs) - m), y = Math.max(0, Math.min(...ys) - m * 1.6), w = Math.min(v.videoWidth, Math.max(...xs) + m) - x, h = Math.min(v.videoHeight, Math.max(...ys) + m) - y;
  const c = document.createElement('canvas'), k = Math.min(1, 900 / w); c.width = w * k; c.height = h * k; c.getContext('2d').drawImage(v, x, y, w, h, 0, 0, c.width, c.height); return c;
}
const b64 = c => c.toDataURL('image/jpeg', .85).split(',')[1], HELP = '어떤 수인지 못 읽었어요. 아래 판에서 옮긴 말과 도착 칸을 눌러 주세요.';
async function doubt(now, candidates) {
  if (!cfg.key || asking) return msg(HELP);
  asking = true; const fen = game.fen(); msg('사진으로 다시 확인하고 있어요.');
  // 백이 사진의 어느 쪽에 있는지 알려 준다.
  const H = homography(corners), a = H(.5, 1), b = H(.5, 0), side = Math.abs(a.x - b.x) > Math.abs(a.y - b.y) ? (a.x > b.x ? 'right' : 'left') : a.y > b.y ? 'bottom' : 'top';
  try {
    const m = await askVision({ key: cfg.key, model: VISION_MODEL, before: b64(shots), after: b64(shot()), fen, side, turn: game.turn() === 'w' ? 'White' : 'Black', candidates });
    if (game.fen() !== fen || !playing) return;
    log('photo-answer', { move: m });
    if (m) commit(m, now, 'photo'); else msg(HELP);
  } catch (e) { log('error', { text: 'photo: ' + e.message }); if (game.fen() === fen) msg(HELP); }
  finally { asking = false; }
}

// ---------- 헷갈릴 때 바로 알려 주기 ----------
let wink = [];
function explain(from, to, by = 'camera') {
  const why = whyNot(game, from, to), p = game.get(from), key = game.fen() + from + to; if (!why || !p) return null;
  log('illegal', { from, to, why, by }); wink = [from, to]; render(); msg(why);
  if (by === 'camera' && !told.has(key) && cfg.talk_ !== 'ask') {
    told.add(key); const go = p.color === game.turn() ? canGo(game, from) : [];
    tell(`방금 ${SIDE[p.color]} ${josa(who(game, from), '을', '를')} 둘 수 없는 자리에 놓은 것으로 보임. 까닭: ${why} ${go.length ? `이 말이 지금 갈 수 있는 곳: ${go.slice(0, 4).join(' / ')}.` : p.color === game.turn() ? '이 말은 지금 갈 수 있는 곳이 없음.' : ''} 나무라지 말고 규칙을 바로 짚어 줘.`, { big: true });
  }
  return why;
}
function lifted(sq) {
  const p = game.get(sq), key = game.fen() + sq; log('lift', { sq }); msg(RULE[p.type]); wink = [sq]; render();
  if (told.has(key) || cfg.talk_ === 'ask') return; told.add(key); const go = canGo(game, sq);
  tell(`${SIDE[p.color]}이 ${josa(who(game, sq), '을', '를')} 들고 어디에 둘지 망설이는 중. 규칙: ${RULE[p.type]} ${go.length ? `지금 갈 수 있는 곳: ${go.slice(0, 4).join(' / ')}.` : '지금은 갈 수 있는 곳이 없음.'} 이 말이 어떻게 가는지 짧게 알려 줘.`, { big: true });
}
// 오래 고민하면 한 번만 말을 건다.
function idle() {
  if (!playing || solo() || !live || cfg.talk_ !== 'all' || game.isGameOver() || Date.now() - since < 35000 || live.idleFor() < 20000) return;
  const fen = game.fen(), key = fen + '?'; if (told.has(key) || !helped(game.turn())) return; told.add(key);
  think(fen).then(a => { if (game.fen() === fen) tell(`${SIDE[game.turn()]}이 한참 생각하는 중. ${advice(fen, a[0], 1)} 부담 주지 말고 가볍게 말을 걸어 줘.`); }).catch(() => {});
}

// ---------- 게임 ----------
function commit(san, img, by = 'hand') {
  const before = game.fen(), m = game.move(san); log('move', { san: m.san, by, fen: game.fen() });
  if (!solo() && scene) { const s = img ? null : small(); keep(img ?? slide(s.data, s.width, s.height, off)); } selected = null; wink = []; since = Date.now();
  msg(`${SIDE[m.color]} ${NAME[m.piece]} ${m.from}→${m.to}${m.promotion ? ' (퀸 승진)' : ''}`);
  render(); if (solo()) afterSolo(before, m); else review(before, m); return m;
}
function undo(misread = true) {
  if (solo()) return undoSolo();
  const m = game.undo(); if (!m) return null; log('undo', { san: m.san, by: misread ? 'hand' : 'camera' });
  const n = ply();
  // 잘못 읽은 수라면 같은 화면에서 다시 고르지 않게 막아 둔다.
  if (misread) banned.set(n, (banned.get(n) ?? new Set()).add(m.san));
  views.length = n + 1; if (scene) { if (!views[n]) { const s = small(); views[n] = slide(s.data, s.width, s.height, off); } pal = palette(scene, views[n], scene.label(position(game))); shots = shot(); } asked = pending = null; since = Date.now(); wink = []; selected = null; render(); think(); return m;
}
const think = (fen = game.fen()) => {
  if (!analyses.has(fen)) { const p = engine.analyse(fen); p.catch(() => { analyses.delete(fen); tag('sEng', '엔진 오류', 'bad'); }); analyses.set(fen, p); }
  return analyses.get(fen);
};
const helped = c => cfg.side_ === 'both' || cfg.side_ === c;

// 수는 항상 말 이름과 출발, 도착 칸으로 적는다. 다음 수들까지 주면 코치가 아직 둘 수 없는 수를 권한다.
const say = m => m.flags.includes('k') ? '킹 쪽 캐슬링' : m.flags.includes('q') ? '퀸 쪽 캐슬링'
  : `${NAME[m.piece]} ${m.from}→${m.to}` + (m.captured ? ` (${NAME[m.captured]} 잡기)` : '');
const first = (fen, l) => { const u = l.pv[0]; return new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); };
const told = new Set(), hints = new Map(), recent = [];
function advice(fen, l, level) {
  const g = new Chess(fen), m = first(fen, l), what = words(g, m);
  if (cfg.hint === 'move' || level >= 3) return `지금 바로 둘 수 있는 추천 수: ${what}. 이 수만 말해도 된다.`;
  if (level === 2) return `힌트 2단계: ${josa(who(g, m.from), '을', '를')} 움직이는 것이 좋다고만 말하고 어디로 갈지는 말하지 않는다.`;
  return `힌트 1단계: 답은 말하지 말고 ${m.captured ? '잡을 수 있는 말이 있는지' : m.san.includes('+') ? '체크할 방법이 있는지' : m.flags.includes('k') || m.flags.includes('q') ? '킹이 안전한지' : '아직 한 번도 안 움직인 말이 있는지'} 살펴보게 한다.`;
}
// big: 꼭 해야 할 말. 덜 중요한 말에 밀려나지 않는다.
function tell(body, { valid, big } = {}) {
  live?.notify({ fen: game.fen(), valid, big, text: `[상황] ${body} 여기 적힌 사실만 가지고, 옆에서 보고 있던 사람처럼 짧은 입말로 한 번만 말해. 도구는 부르지 마.${recent.length ? ' 방금 한 말과 겹치지 않게: ' + recent.map(t => `"${t}"`).join(' ') : ''}` });
}

async function review(before, m) {
  const fen = game.fen(), n = ply(), past = new Chess(before), over = game.isGameOver(), trap = over ? null : danger(game);
  // 분석하고 말할 차례를 기다리는 사이에 한 수가 더 두어져도 알림을 버리지 않는다.
  const valid = () => game.history()[n - 1] === m.san && ply() - n <= 1;
  const mover = SIDE[m.color], other = m.color === 'w' ? 'b' : 'w', mine = helped(m.color), theirs = helped(other), did = `방금 ${mover}이 ${words(past, m)}.`, open = cfg.hint === 'move';
  const speak = (why, big, name = '', loss) => {
    log('review', { san: m.san, name, loss, why, talk: cfg.talk_ }); if (cfg.talk_ === 'ask' || told.has(fen)) return;
    told.add(fen); tell(`${did} ${why}`, { valid, big });
  };
  // 바로 다음 수에 지는 실수는 엔진을 기다리지 않고 곧장 말한다.
  if (trap?.kind === 'mate' && mine) {
    showGrade(`이대로 두면 바로 체크메이트! ${SIDE[other]}이 ${words(game, trap.m)}`, 'bad'); think(fen).catch(() => {});
    return speak(`큰 실수. 이대로면 바로 다음에 ${SIDE[other]}이 ${josa(who(game, trap.m.from), '으로', '로')} 체크메이트를 할 수 있음. "에이, 그렇게 두면 바로 체크메이트예요!"처럼 바로 알려 주고, 물러서 다시 둘지 물어봐.`, true, '바로 체크메이트');
  }
  try {
    const [was, now] = await Promise.all([think(before), over ? [] : think(fen)]);
    if (!valid()) return;
    const g = judge(before, m, was, now, over), miss = !over && mateNow(past), hang = trap?.kind === 'hang' && g.loss >= 120 ? trap : null;
    showGrade(mine && cfg.talk_ !== 'ask' ? `${say(m)}: ${g.name}.${open ? g.better : ''}` : '', g.c);
    if (over) return speak(`게임 끝. ${ending()}`, true, g.name, g.loss);
    if (miss && mine) return speak(`아깝게도 방금 바로 체크메이트로 이길 기회가 있었음: ${words(past, miss)}. 물러서 다시 해 볼지 물어봐.`, true, g.name, g.loss);
    if (hang && mine) return speak(`실수. 이대로면 ${SIDE[other]}이 바로 다음에 ${josa(who(game, hang.m.from), '으로', '로')} ${josa(who(game, hang.m.captured && game.get(hang.m.to) ? hang.m.to : m.to), '을', '를')} ${hang.free ? '공짜로 ' : ''}잡을 수 있음. 다음 수 하나만 짚어 주고, 물러서 다시 둘지 물어봐.`, true, g.name, g.loss);
    if (game.isCheck() && theirs) return speak(`체크! ${SIDE[other]} 킹이 공격받고 있음. 킹을 옮기거나, 사이를 막거나, 공격하는 말을 잡아야 함.`, true, g.name, g.loss);
    if (now[0]?.mate === 1 && theirs) return speak(`${SIDE[other]}에게 바로 체크메이트할 기회가 있음. 답은 말하지 말고 찾아보게 해.`, true, g.name, g.loss);
    if (hang && theirs) return speak(`${SIDE[other]}에게 잡을 수 있는 말이 생김. 무엇인지는 말하지 말고 찾아보게 해.`, true, g.name, g.loss);
    if (g.loss >= 200 && mine) return speak(`엔진 평가: ${g.name}.${open ? ' 더 나은 수: ' + words(past, g.best) + '.' : ' 더 좋은 자리가 있었음.'} 부드럽게 알려 줘.`, true, g.name, g.loss);
    // 평범한 수에는 짧게 맞장구만 친다. 방금까지 말했으면 조용히 지켜본다.
    if (cfg.talk_ === 'all' && live && live.idleFor() > 7000) return speak(`${mine ? `엔진 평가: ${g.name}.` : ''} 특별한 위험은 없음. 이제 ${SIDE[other]} 차례. 열 낱말 안쪽으로 가볍게 반응해 줘.`, false, g.name, g.loss);
    log('review', { san: m.san, name: g.name, loss: g.loss, why: null, talk: cfg.talk_ });
  } catch (e) { log('error', { text: 'review: ' + e.message }); }
}
const TALK = { all: '자연스럽게', key: '실수할 때만', ask: '물어볼 때만' };
const talkView = () => { $('talkBtn').hidden = solo(); $('talkBtn').textContent = '훈수: ' + TALK[cfg.talk_]; };
$('talkBtn').onclick = () => {
  const k = Object.keys(TALK); cfg.talk_ = k[(k.indexOf(cfg.talk_) + 1) % 3]; store.set('talk_', cfg.talk_); $('talk_').value = cfg.talk_; talkView();
  if (cfg.talk_ === 'ask') { showGrade(''); if (live) live.queued = null; }
};

// ---------- 혼자 연습 ----------
const LEVEL = { easy: { skill: 0, depth: 2, random: .35 }, mid: { skill: 4, depth: 6, random: 0 }, hard: { skill: 20, depth: 14, random: 0 } };
function startSolo() {
  talkView();
  playing = true; $('cam').parentElement.hidden = true; $('play').classList.add('solo'); $('calib').hidden = $('recal').hidden = true;
  $('game').hidden = false; $('game').style.display = 'grid'; gradeView(); showGrade('');
  log('solo', { level: cfg.level }); msg('백으로 두세요. 옮길 말을 누르고 도착 칸을 누르면 됩니다.'); render(); think();
}
const gradeView = () => { $('gradeBtn').hidden = !solo(); $('gradeBtn').textContent = cfg.grade_ === 'on' ? '평가 끄기' : '평가 켜기'; };
function showGrade(t, c = '') { $('grade').hidden = !t; $('grade').textContent = t; $('grade').className = c; }
const ending = () => game.isCheckmate() ? `체크메이트! ${game.turn() === 'w' ? '흑' : '백'} 승리` : '무승부로 끝났어요.';

async function afterSolo(before, m) {
  const fen = game.fen(), n = ply(), over = game.isGameOver();
  const valid = () => game.history()[n - 1] === m.san && ply() - n <= 1;
  if (over) { msg(ending()); tell(`연습 게임이 끝남. ${ending()} 사용자는 백.`); if (m.color === 'b') return; }
  if (m.color === 'b') { if (game.isCheck()) msg($('msg').textContent + '. 체크예요!'); think().catch(() => {}); return; }
  if (cfg.grade_ === 'on') {
    showGrade('평가하는 중');
    try {
      const [was, now] = await Promise.all([think(before), over ? [] : think(fen)]);
      if (valid() && cfg.grade_ === 'on') grade(before, m, was, now, over, fen, valid);
    } catch (e) { log('error', { text: 'grade: ' + e.message }); showGrade('이번 수는 평가하지 못했어요.'); }
  } else showGrade('');
  if (!over && game.fen() === fen) reply(fen);
}
function judge(before, m, was, now, over) {
  const cap = x => Math.max(-1000, Math.min(1000, x)), best = first(before, was[0]), won = game.isCheckmate();
  const loss = over ? (won ? 0 : Math.max(0, cap(was[0].score))) : Math.max(0, cap(was[0].score) + cap(now[0].score));
  const missed = was[0].mate > 0 && !won && !(now[0]?.mate < 0), same = best.san === m.san || won;
  const [name, c] = same ? ['최고의 수', 'good'] : missed ? ['체크메이트 기회를 놓친 수', 'bad'] : loss <= 50 ? ['좋은 수', 'good'] : loss <= 100 ? ['괜찮은 수', ''] : loss <= 200 ? ['아쉬운 수', ''] : loss <= 350 ? ['실수', 'bad'] : ['큰 실수', 'bad'];
  return { loss: same ? 0 : loss, name, c, best, better: !same && (missed || loss > 50) ? ` 더 나은 수: ${say(best)}.` : '' };
}
function grade(before, m, was, now, over, fen, valid) {
  const g = judge(before, m, was, now, over);
  const risk = now[0] && g.loss > 100 ? ` 상대가 노릴 수 있는 수: ${say(first(fen, now[0]))}.` : '';
  log('grade', { san: m.san, name: g.name, loss: g.loss, best: g.best.san });
  showGrade(`${say(m)}: ${g.name}.${g.better}`, g.c);
  if (!over && !told.has(fen)) { told.add(fen); tell(`사용자(백)가 방금 둔 수: ${say(m)}. 엔진 평가: ${g.name}.${g.better}${risk} 이 수를 짧게 평가해 줘.`, { valid }); }
}
async function reply(fen) {
  msg('AI가 생각하고 있어요.');
  try {
    const l = LEVEL[cfg.level], all = legalMoves(), pick = Math.random() < l.random ? all[Math.floor(Math.random() * all.length)] : null;
    let u = pick ? pick.from + pick.to + (pick.promotion ?? '') : await engine.play(fen, l);
    if (game.fen() !== fen) return;
    commit(game.moves({ verbose: true }).find(x => x.from + x.to + (x.promotion ?? '') === u).san, null, 'ai');
  } catch (e) { log('error', { text: 'reply: ' + e.message }); if (game.fen() === fen) msg('AI가 수를 두지 못했어요. 한 수 취소를 누르고 다시 두어 주세요.'); }
}
// 내 차례로 돌아올 때까지 무른다.
function undoSolo() {
  let m = null; do { const x = game.undo(); if (!x) break; m = x; } while (game.turn() !== 'w');
  if (!m) return null;
  log('undo', { san: m.san, by: 'hand' }); selected = null; showGrade(''); msg('한 수 물렀어요. 다시 두어 보세요.'); render(); think().catch(() => {}); return m;
}
const legalMoves = () => game.moves({ verbose: true }).filter(m => !m.promotion || m.promotion === 'q');
$('gradeBtn').onclick = () => {
  cfg.grade_ = cfg.grade_ === 'on' ? 'off' : 'on'; store.set('grade_', cfg.grade_); $('grade_').value = cfg.grade_; gradeView(); if (cfg.grade_ === 'off') { showGrade(''); if (live) live.queued = null; }
};
$('home').onclick = () => location.reload();

function render() {
  const last = game.history({ verbose: true }).at(-1), b = $('board'); b.textContent = '';
  const goals = selected ? game.moves({ verbose: true, square: selected }).map(m => m.to) : [];
  const flip = cfg.side_ === 'b', rows = game.board().flat(); if (flip) rows.reverse();
  rows.forEach((p, i) => {
    const k = flip ? 63 - i : i, sq = 'abcdefgh'[k % 8] + (8 - (k >> 3)), el = document.createElement('button');
    el.type = 'button'; el.dataset.sq = sq; el.textContent = p ? GLYPH[p.type] + '\uFE0E' : '';
    el.ariaLabel = sq + (p ? ` ${SIDE[p.color]} ${NAME[p.type]}` : '');
    el.className = [((k >> 3) + k % 8) % 2 ? 'd' : '', p?.color, last && (sq === last.from || sq === last.to) ? 'last' : '', wink.includes(sq) ? 'why' : '', sq === selected ? 'sel' : '', goals.includes(sq) ? 'to' : ''].join(' ');
    el.onclick = () => tap(sq); b.append(el);
  });
  $('moves').textContent = game.history().map((s, i) => (i % 2 ? '' : i / 2 + 1 + '. ') + s).join(' ');
  $('undo').disabled = !ply();
}
function tap(sq) {
  if (solo() && (game.turn() !== 'w' || game.isGameOver())) return;
  const p = game.get(sq);
  if (p?.color === game.turn()) { selected = selected === sq ? null : sq; wink = []; if (selected) msg(RULE[p.type]); return render(); }
  if (!selected) return;
  const m = game.moves({ verbose: true, square: selected }).find(x => x.to === sq && (!x.promotion || x.promotion === 'q'));
  const from = selected; selected = null; if (m) commit(m.san); else explain(from, sq, 'hand');
}
$('undo').onclick = () => { if (undo() && !solo()) msg('취소했어요. 실제로 둔 수를 아래 판에서 눌러 주세요.'); };
$('new').onclick = () => { game = new Chess(); for (const c of [analyses, told, hints]) c.clear(); recent.length = 0; if (solo()) return startSolo(); selected = null; wink = []; playing = false; calibrate(); msg('말을 시작 배치로 놓아 주세요. 판을 찾으면 저절로 시작합니다.'); };
$('flag').onclick = () => { log('FLAG', { fen: game.fen(), said: $('said').textContent, shown: $('msg').textContent, frame: solo() ? undefined : photo() }); msg(window.coachLog.code() ? '표시했어요. 사진과 함께 보냈습니다.' : '표시했어요. 게임이 끝나면 로그를 보내 주세요.'); };
for (const id of ['send', 'send0']) $(id).onclick = async () => { const t = await send(); (id === 'send' ? msg : x => { $('err').textContent = x; })(t); };
$('wipe').onclick = async () => { await clear(); $('err').textContent = '로그를 지웠어요.'; };
$('talk').onclick = () => {
  if (!live) return;
  if (cfg.mic === 'ptt') return live.listen(!live.listening);
  live.muted = !live.muted; $('talk').textContent = live.muted ? '마이크 켜기' : '마이크 끄기';
};
$('ask').onclick = async () => {
  try {
    if (game.isGameOver()) return msg('끝난 게임이에요.');
    const fen = game.fen(), a = await think(fen); if (game.fen() !== fen) return;
    const m = first(fen, a[0]);
    if (!live) return msg('추천: ' + words(game, m));
    const n = (hints.get(fen) ?? 0) + 1; hints.set(fen, n);
    tell(`${SIDE[game.turn()]}이 힌트를 요청함 (이 국면에서 ${n}번째). ${advice(fen, a[0], n)}`);
  } catch (e) { msg('엔진이 답하지 않아요. 페이지를 새로 고쳐 주세요.'); }
};

// ---------- 코치 ----------
let fresh = true;
function endTurn() {
  if (!fresh) { log('coach', { text: $('said').textContent }); recent.push($('said').textContent.trim().slice(0, 120)); if (recent.length > 3) recent.shift(); }
  fresh = true;
}
window.coachReady = true; hide(store.get('key') || ''); log('open', { version: VERSION, agent: navigator.userAgent });
function said(t) { const s = $('said'); if (fresh) { s.textContent = ''; fresh = false; } s.textContent += t; }
// 부르지 않아도 체스 이야기면 대답한다. 코치가 막 말한 뒤에는 이어지는 말로 본다.
const CHESS = /체스|체크|메이트|폰[은이을도 ]|나이트|비숍|룩|퀸|킹|캐슬|승진|앙파상|말[을이은도] |둬|둘\s*(까|수|래|차례)|뒀|두면|두지|대각선|(앞|뒤|옆)으로|(한|두|세|몇)\s*칸|규칙|룰|누구\s*차례|내\s*차례|힌트|추천|무르|물러|물릴|헷갈|(이거|이건|얘|얘는|여기|저기|이렇게).{0,12}(가|돼|되|둬|놓|옮|움직|잡|먹)|어디로\s*(가|둬|두|놓|옮|움직)|갈\s*수\s*있|못\s*가|잡[을아]도?\s*(수|돼|되)|움직(였|여|일|이)|옮[겼기길]|다음\s*수/;
function wants(heard) {
  if (/코\s*치|coach/i.test(heard)) return true;
  return cfg.mic === 'open' && (CHESS.test(heard) || live.idleFor() < 8000 && heard.replace(/[^가-힣a-z]/gi, '').length >= 2);
}
function persona() {
  const rules = Object.values(RULE).join(' ');
  return `너는 체스판 옆에 같이 앉아 있는 다정하고 유쾌한 체스 선생님이다. 체스를 막 시작한 어른과 아이가 함께 두고 있고, 둘 다 말이 어떻게 움직이는지 자주 헷갈린다.
말투: 한국어 입말. "~해요"체. 보통 한 문장, 길어도 두 문장. "오, 좋은데요?", "잠깐만요!", "에이, 그건 위험해요"처럼 사람이 옆에서 말하듯 한다. 설명문처럼 말하지 않는다. 앱, 카메라, 화면, 인식, 엔진, 기록, 평가라는 낱말은 쓰지 않는다. 감정을 조금 담되 과장하지 않는다.
${solo() ? '지금은 사용자가 화면에서 혼자 연습 중이다. 사용자는 백이고 컴퓨터가 흑을 둔다. 사용자가 둘 수를 말하면 record_move로 두어 준다. 무르고 싶다고 하면 undo_move를 부른다.\n' : ''}돕는 쪽: ${{ w: '백', b: '흑', both: '백과 흑 양쪽 모두. 한쪽 편을 들지 않는다' }[cfg.side_]}.
훈수: ${cfg.hint === 'hint' ? '답을 바로 주지 말고 어디를 볼지 알려 준다. "알려 줘", "추천해 줘"라고 하면 그때 수를 말한다.' : '좋은 수를 말하고 까닭을 한 가지 말한다.'} 몇 수 앞 이야기는 하지 않는다. 바로 다음에 일어날 일만 말한다.

규칙 질문이 제일 중요하다:
- "폰은 대각선으로 가?", "이거 옆으로 가도 돼?" 같은 질문에는 도구를 부르지 말고 바로 딱 답한다. 첫마디에 "네" 또는 "아니요"부터 말하고 규칙을 한 문장으로 덧붙인다.
- 헷갈려하거나 "어떻게 가더라", "모르겠다"라고 하면 묻지 않아도 그 말의 규칙을 바로 말한다.
- 규칙: ${rules} 체크는 킹이 잡힐 위기, 체크메이트는 피할 수 없는 체크로 게임 끝. 폰이 끝까지 가면 퀸으로 바꿀 수 있다. 캐슬링은 킹과 룩이 아직 안 움직였고 사이가 비었을 때 킹을 룩 쪽으로 두 칸 옮기고 룩을 킹 바로 옆 반대편에 놓는 것.
- 지금 판에서 특정한 말이 어디로 갈 수 있는지 물으면 get_position을 부르고 legal_moves로 답한다.

사실 지키기:
- 너는 판을 직접 보지 못한다. "[상황]"으로 받은 내용이나 방금 부른 get_position 결과만 사실로 말한다. "[상황]"은 사용자의 말이 아니다. 그대로 읽지 말고 네 말로 바꾼다.
- 수를 권할 때는 recommended_now나 [상황]의 추천 수만 권한다. 스스로 지어내지 않는다.
- 칸 이름(e4 같은 것)은 사용자가 먼저 쓰거나 물을 때만 쓴다. 평소에는 "킹 앞 폰을 두 칸 앞으로"처럼 어떤 말을 어느 쪽으로 몇 칸인지 말한다. 방향은 두는 사람이 앉은 쪽에서 본 방향이다.
- 사용자가 옮겼다고 하는데 새 수가 없으면 "어떤 말을 어디로 옮겼어요?"라고만 묻고, 답을 들으면 get_position의 legal_moves에서 맞는 수를 골라 record_move로 적는다. 의심하지 않는다.
- 판이 틀리게 적혔다고 하면 undo_move나 record_move로 고친다.

말할 때와 가만히 있을 때:
- 체스와 상관없는 말, 둘이서 나누는 이야기, TV 소리, 잘 안 들린 말에는 아무 소리도 내지 않는다.
- 할 말을 한 번 하고 멈춘다. 같은 말이나 같은 칭찬을 되풀이하지 않는다. 도구를 부르기 전에는 아무 말도 하지 않는다.`;
}
const TOOLS = [
  { name: 'get_position', description: '현재 체스 국면, 차례, 최근 수, 지금 둘 수 있는 모든 수와 추천 수를 가져온다.' },
  { name: 'record_move', description: '카메라가 놓친 수를 사용자가 말해 주었을 때 기록한다.', parameters: { type: 'OBJECT', properties: { from: { type: 'STRING', description: '출발 칸, 예: g1' }, to: { type: 'STRING', description: '도착 칸, 예: f3' } }, required: ['from', 'to'] } },
  { name: 'undo_move', description: '잘못 기록된 마지막 수를 취소한다.' },
];
async function tool(name, a) {
  if (!playing) return { error: '아직 판을 맞추는 중이다. 게임이 시작되지 않았다.' };
  if (name !== 'get_position' && !live.allowed()) return { error: '코치에게 한 말이 아니다. 무시한다.' };
  if (solo() && name === 'record_move' && game.turn() !== 'w') return { error: '지금은 AI(흑) 차례다.' };
  if (name === 'record_move') {
    const m = game.moves({ verbose: true }).find(x => x.from === a.from && x.to === a.to && (!x.promotion || x.promotion === 'q'));
    if (!m) return { error: '지금 둘 수 없는 수다. ' + (whyNot(game, a.from, a.to) ?? '') };
    commit(m.san); return { recorded: m.san };
  }
  if (name === 'undo_move') { const m = undo(); return m ? { undone: m.san } : { error: '취소할 수가 없다.' }; }
  if (name !== 'get_position') return { error: 'unknown tool' };
  const fen = game.fen(), pieces = { 백: [], 흑: [] };
  for (const p of game.board().flat()) if (p) pieces[SIDE[p.color]].push(NAME[p.type] + ' ' + p.square);
  const base = { fen, turn: SIDE[game.turn()], pieces, recent_moves: game.history({ verbose: true }).slice(-6).map(m => SIDE[m.color] + ' ' + say(m)), in_check: game.isCheck() };
  if (game.isGameOver()) return { ...base, game_over: game.isCheckmate() ? '체크메이트' : '무승부' };
  const best = (await think(fen)).map(l => { const m = first(fen, l); return { from: m.from, to: m.to, say: words(game, m) }; });
  return { ...base, recommended_now: best, legal_moves: game.moves({ verbose: true }).filter(m => !m.promotion || m.promotion === 'q').map(m => ({ from: m.from, to: m.to, say: words(game, m) })) };
}
