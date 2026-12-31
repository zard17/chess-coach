import { Chess } from './vendor/chess.js';
import { SIZE, warp, cellDiff, normalize, sortCorners, rotate, isConvex, guessRotation, matchMove, homography, learn, mismatches, detect, snap, align, pieceRows } from './vision.js';
import { Engine } from './engine.js';
import { Live, askVision } from './live.js';
import { log, hide, send, clear } from './log.js';

const VERSION = '2026-12-31h';
// 화면과 코드의 버전이 다르면(브라우저 캐시) 새 화면을 한 번 다시 받는다.
if (document.querySelector('meta[name=version]')?.content !== VERSION && !location.search.includes('fresh=')) {
  location.replace(location.pathname + '?fresh=' + VERSION); throw new Error('새 버전을 받는 중');
}

const $ = id => document.getElementById(id), v = $('v'), ov = $('ov');
const VISION_MODEL = 'gemini-3.8-flash';
const NAME = { p: '폰', n: '나이트', b: '비숍', r: '룩', q: '퀸', k: '킹' }, SIDE = { w: '백', b: '흑' };
const GLYPH = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' };
const cfg = {}, FIELDS = ['key', 'side_', 'hint', 'talk_', 'mic', 'model', 'mode', 'level', 'grade_'];
const store = { get: k => { try { return localStorage.getItem('coach.' + k); } catch { return null; } }, set: (k, x) => { try { localStorage.setItem('coach.' + k, x); } catch {} } };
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
let game = new Chess(), refs = [], banned = new Map(), analyses = new Map(), selected = null;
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
      live = new Live({ key: cfg.key, model: cfg.model, system: persona(), tools: TOOLS, micMode: cfg.mic, on: {
        status: (t, c) => { tag('sLive', t, c); if (c === 'bad') msg(t); log('live', { text: t }); }, said, log, turn: endTurn, tool, stale: i => !playing || (i.valid ? !i.valid() : i.fen !== game.fen()),
        listening: on => { $('talk').textContent = on ? '듣는 중 (누르면 끝)' : '말하기'; $('talk').className = on ? 'main' : ''; } } });
      $('talk').textContent = cfg.mic === 'ptt' ? '말하기' : '마이크 끄기';
      await live.start(stream);
    } else $('talk').hidden = true, tag('sLive', '음성 없음 (키 없음)', 'wait');
    $('setup').hidden = true; $('play').hidden = false;
    lock(); if (solo()) startSolo(); else { calibrate(); setInterval(look, 250); }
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
let hunt = 0, resume = null;
// 판을 스스로 찾아 시작한다. 두 번 이어서 같은 자리에서 찾아야 믿는다.
function calibrate() {
  resume = playing && ply() ? refs[ply()] : resume; playing = false; corners = [];
  $('calib').hidden = false; $('game').style.display = 'none'; $('go').disabled = true;
  msg('체스판을 찾고 있어요. 판 전체가 화면에 들어오게 비춰 주세요.'); tag('sEye', ''); draw(); search(++hunt, null, 0);
}
function search(id, last, tries) {
  if (id !== hunt || playing) return;
  let found = null;
  if (v.videoWidth && !document.hidden) {
    const img = frame(), f = detect(img);
    if (f) {
      let ready = false, c;
      if (resume && ply()) {
        const all = [0, 1, 2, 3].map(n => { const q = rotate(f.corners, n), d = normalize(cellDiff(resume, warp(img, q))); return { q, n: d.filter(x => x > .4).length }; }).sort((x, y) => x.n - y.n);
        c = all[0].q; ready = all[0].n <= 4;
      } else { const g = guessRotation(img, f.corners); c = rotate(f.corners, g.turns); ready = g.sure && pieceRows(img, c) > .6; }
      const cell = Math.hypot(c[2].x - c[3].x, c[2].y - c[3].y) / 8, same = last && c.every((p, i) => Math.hypot(p.x - last[i].x, p.y - last[i].y) < cell * .3);
      found = c; corners = c; $('go').disabled = false; draw();
      if (same && ready) { log('found', { corners: c, score: f.score, tries }); return $('go').onclick(); }
      msg(ready ? '판을 찾았어요. 곧 시작합니다.' : ply() ? '판을 찾았어요. 백과 흑 표시가 맞으면 시작을 누르세요.' : '판을 찾았어요. 말을 시작 배치로 놓으면 저절로 시작합니다.');
    } else if (tries === 6) { log('not-found', { video: [v.videoWidth, v.videoHeight] }); msg('판을 아직 못 찾았어요. 조금 더 위에서 비추거나, 모서리 찍기를 눌러 직접 알려 주세요.'); }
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
  if (drag < 0 && corners.length < 4) { corners.push(p); if (corners.length === 4) orient(); else msg(`네 모서리를 눌러 주세요 (${corners.length}/4).`); }
  if (drag >= 0) ov.setPointerCapture(e.pointerId);
  draw();
};
ov.onpointermove = e => { if (drag >= 0) { corners[drag] = toVideo(e); draw(); } };
ov.onpointerup = ov.onpointercancel = () => { if (drag >= 0) { drag = -1; check(); } };
function orient() {
  corners = sortCorners(corners); if (!check()) return;
  const img = frame(), best = [0, 1].flatMap(n => snap(img, rotate(corners, n), true).slice(0, 1)).sort((x, y) => y.score - x.score)[0];
  if (best?.score > .5) corners = best.corners;
  const g = guessRotation(img, corners); corners = rotate(corners, g.turns);
  msg(g.sure ? '백과 흑 표시가 맞는지 보고 시작을 누르세요.' : '방향을 확신하지 못했어요. 백과 흑 표시를 확인하고, 다르면 방향을 돌려 주세요.');
}
function check() {
  const ok = corners.length === 4 && isConvex(corners); $('go').disabled = !ok;
  if (corners.length === 4 && !ok) msg('네 점이 판 모양이 아니에요. 점을 끌어 옮기거나 다시 찍어 주세요.');
  return ok;
}
$('reset').onclick = manual; $('again').onclick = calibrate;
$('turn').onclick = () => { hunt++; if (corners.length === 4) { corners = rotate(corners, 2); draw(); msg('백과 흑 표시가 맞으면 시작을 누르세요.'); } };
$('go').onclick = () => {
  hunt++; playing = true; resume = null; lost = shaky = 0; $('calib').hidden = true; $('game').hidden = false; $('game').style.display = 'grid';
  // 진행 중인 판을 다시 맞춘 것이면 지금 화면을 현재 국면으로 본다.
  refs = []; refs[ply()] = view(); if (!ply()) told.clear(); if (!ply()) know = learn(refs[0], corners, game); warned = ''; banned.clear(); steady = 0; prev = null;
  log('board', { corners, video: [v.videoWidth, v.videoHeight], fen: game.fen(), frame: photo() });
  talkView(); showGrade('');
  msg(SIDE[game.turn()] + ' 차례예요.'); draw(); render(); think();
  // 첫인사로 소리가 나는지 바로 알 수 있게 한다.
  if (ply()) return;
  tell('카메라로 판을 잘 보고 있고 게임이 시작됨. 시작 인사를 한 문장으로 짧게 해 줘.', () => ply() <= 2);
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
const view = () => warp(frame(), corners);
const ply = () => game.history().length;
let know = null, warned = '';
let prev = null, steady = 0, asking = false, asked = null, lost = 0, shaky = 0, aligned = 0, eyeWas = '';
function eye(t, c, data) { tag('sEye', t, c); if (t !== eyeWas) { eyeWas = t; log('eye', { text: t, ...data }); } }
function look() {
  if (!playing || !v.videoWidth) return;
  let now = view(); const shake = prev ? Math.max(...cellDiff(prev, now)) : 0, moving = shake > 8; prev = now;
  steady = moving ? 0 : steady + 1; shaky = moving ? shaky + 1 : steady >= 4 ? 0 : shaky;
  if (shaky === 40) msg('화면이 계속 움직여요. 폰을 세워 두면 수를 읽을 수 있어요.');
  if (steady < 4) return eye('움직임 기다리는 중', 'wait', { shake: +shake.toFixed(1) });
  const n = ply(); let d = normalize(cellDiff(refs[n], now)), top = Math.max(...d);
  // 두 칸보다 많이 바뀌어 보이면 폰이 밀렸을 수 있으니 판 위치부터 다시 맞춘다.
  if (top >= .3 && d.filter(x => x > .15).length > 2 && Date.now() - aligned > 700) {
    const far = lost >= 4 && lost % 4 === 0, a = align(frame(), corners, refs[n], far); aligned = Date.now();
    if (a.moved) {
      log('align', { far, from: corners, to: a.corners, before: d.filter(x => x > .4).length, after: a.d.filter(x => x > .4).length });
      corners = a.corners; now = prev = a.view; d = a.d; top = Math.max(...d); draw();
    }
  }
  if (top < .3) {
    lost = 0; eye('판 보는 중', 'ok'); banned.delete(n); asked = null;
    // 햇빛 변화만 천천히 따라간다. 작은 변화가 남아 있으면 기준을 바꾸지 않는다.
    if (top < .05) refs[n] = now;
    if (know && steady % 8 === 0) doubtBoard(now);
    return;
  }
  if (n && refs[n - 1] && Math.max(...normalize(cellDiff(refs[n - 1], now))) < .2) { undo(false); msg('한 수 물렀어요. ' + SIDE[game.turn()] + ' 차례예요.'); return; }
  const r = matchMove(game, d, banned.get(n));
  if (r.kind === 'move') { lost = 0; log('read', { fen: game.fen(), moves: r.moves, score: r.s, d: d2(d), before: small(refs[n]), after: small(now) }); for (const m of r.moves) commit(m, now, 'camera'); return; }
  if (r.kind === 'blocked') {
    if (++lost === 24) msg('판이 가려졌거나 폰이 많이 움직였어요. 판 다시 맞추기를 눌러 주세요.');
    return eye('판이 가려졌거나 폰이 움직였어요', 'wait', { changed: d.filter(x => x > .4).length, d: d2(d).join(' ') });
  }
  eye('수 확인 중', 'wait');
  if (steady < 12) return;
  if (asked && Math.max(...normalize(cellDiff(asked, now))) < .3) return;
  asked = now; log('unsure', { fen: game.fen(), candidates: r.candidates, d: d2(d), before: small(refs[n]), after: small(now) }); doubt(now, r.candidates);
}
// 두 칸 이상 어긋나 보이면 수를 잘못 읽었을 수 있으니 알려 준다.
function doubtBoard(now) {
  const bad = mismatches(know, now, corners, game), key = bad.join();
  if (bad.length < 2 || bad.length > 12) { if (warned) { warned = ''; msg(SIDE[game.turn()] + ' 차례예요.'); } return; }
  if (key === warned) return;
  warned = key; log('mismatch', { bad, fen: game.fen(), after: small(now) }); msg(`실제 판과 달라 보여요 (${bad.slice(0, 4).join(', ')}). 아래 판이 틀렸으면 한 수 취소를 누르고 고쳐 주세요.`);
}
const d2 = d => d.map(x => +x.toFixed(2)), small = w => jpeg(w, 256);
function photo() {
  const c = document.createElement('canvas'); c.width = 960; c.height = 960 * v.videoHeight / v.videoWidth;
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .7).split(',')[1];
}
function jpeg(w, to = 768) {
  const c = document.createElement('canvas'); c.width = c.height = SIZE; const x = c.getContext('2d'), im = x.createImageData(SIZE, SIZE);
  for (let i = 0, j = 0; i < w.length; i += 3, j += 4) { im.data[j] = w[i]; im.data[j + 1] = w[i + 1]; im.data[j + 2] = w[i + 2]; im.data[j + 3] = 255; }
  x.putImageData(im, 0, 0);
  const o = document.createElement('canvas'); o.width = o.height = to; o.getContext('2d').drawImage(c, 0, 0, to, to);
  return o.toDataURL('image/jpeg', .85).split(',')[1];
}
async function doubt(now, candidates) {
  const help = '어떤 수인지 못 읽었어요. 아래 판에서 옮긴 말과 도착 칸을 눌러 주세요.';
  if (!cfg.key || asking || !candidates.length) return msg(help);
  asking = true; const fen = game.fen(), n = ply(); msg('사진으로 다시 확인하고 있어요.');
  try {
    const m = await askVision({ key: cfg.key, model: VISION_MODEL, before: jpeg(refs[n]), after: jpeg(now), fen, turn: game.turn() === 'w' ? 'White' : 'Black', candidates });
    if (game.fen() !== fen || !playing) return;
    log('photo-answer', { move: m });
    if (m) commit(m, now, 'photo'); else msg(help);
  } catch (e) { log('error', { text: 'photo: ' + e.message }); if (game.fen() === fen) msg(help); }
  finally { asking = false; }
}

// ---------- 게임 ----------
function commit(san, img, by = 'hand') {
  const before = game.fen(), m = game.move(san); log('move', { san: m.san, by, fen: game.fen() });
  if (!solo()) { refs[ply()] = img ?? view(); refs.length = ply() + 1; } asked = null; selected = null;
  msg(`${SIDE[m.color]} ${NAME[m.piece]} ${m.from}→${m.to}${m.promotion ? ' (퀸 승진)' : ''}`);
  render(); if (solo()) afterSolo(before, m); else review(before, m); return m;
}
function undo(misread = true) {
  if (solo()) return undoSolo();
  const m = game.undo(); if (!m) return null; log('undo', { san: m.san, by: misread ? 'hand' : 'camera' });
  const n = ply();
  // 잘못 읽은 수라면 같은 화면에서 다시 고르지 않게 막아 둔다.
  if (misread) banned.set(n, (banned.get(n) ?? new Set()).add(m.san));
  refs.length = n + 1; asked = null; selected = null; render(); think(); return m;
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
  const m = first(fen, l);
  if (cfg.hint === 'move' || level >= 3) return `지금 바로 둘 수 있는 추천 수: ${say(m)}. 이 수만 말해도 된다.`;
  if (level === 2) return `힌트 2단계: ${m.from}에 있는 ${NAME[m.piece]}을 움직이는 것이 좋다고만 말하고 도착 칸은 말하지 않는다.`;
  return `힌트 1단계: 어떤 말이나 칸인지 밝히지 말고 ${m.captured ? '잡을 수 있는 말이 있는지' : m.san.includes('+') ? '체크할 방법이 있는지' : m.flags.includes('k') || m.flags.includes('q') ? '킹이 안전한지' : '아직 일을 하지 않는 말이 있는지'} 살펴보게 한다.`;
}
function tell(body, valid) {
  live?.notify({ fen: game.fen(), valid, text: `[앱 알림] ${body} 여기 적힌 사실만 써서 한두 문장으로 한 번만 말해. 도구는 부르지 마.${recent.length ? ' 최근에 이미 한 말이니 되풀이하지 마: ' + recent.map(t => `"${t}"`).join(' ') : ''}` });
}

async function review(before, m) {
  const fen = game.fen(), n = ply();
  // 분석하고 말할 차례를 기다리는 사이에 한 수가 더 두어져도 알림을 버리지 않는다.
  const valid = () => game.history()[n - 1] === m.san && ply() - n <= 1;
  try {
    const over = game.isGameOver(), [was, now] = await Promise.all([think(before), over ? [] : think(fen)]);
    if (!valid()) return;
    const mover = SIDE[m.color], other = m.color === 'w' ? 'b' : 'w', mine = helped(m.color);
    const g = judge(before, m, was, now, over), open = cfg.hint === 'move';
    showGrade(mine && cfg.talk_ !== 'ask' ? `${say(m)}: ${g.name}.${open ? g.better : ''}` : '', g.c);
    let why = null;
    if (over) why = ending();
    else if (now[0]?.mate > 0 && now[0].mate <= 3 && helped(other)) why = `${SIDE[other]}에게 ${now[0].mate}수 안에 체크메이트 기회가 있음.`;
    else if (g.loss >= 150 && mine) why = `엔진 평가: ${g.name}. 상대가 다음에 ${say(first(fen, now[0]))} 로 응수할 수 있음.${open ? g.better : ''}`;
    else if (g.loss >= 150 && helped(other)) why = `${mover}이 실수해서 ${SIDE[other]}에게 기회가 생김.`;
    else if (game.isCheck() && helped(other)) why = `${SIDE[other]}이 체크를 당함.`;
    // '매 수마다'는 돕는 쪽이 둔 수를 평가하고, 상대가 둔 뒤에는 생각할 거리를 준다.
    else if (cfg.talk_ === 'all') why = mine ? `엔진 평가: ${g.name}.${open ? g.better : ''} 이 수를 짧게 평가해 줘.` : '특별한 위험은 없음.';
    log('review', { san: m.san, name: g.name, loss: g.loss, why, talk: cfg.talk_ });
    if (cfg.talk_ === 'ask' || !why || told.has(fen)) return;
    told.add(fen);
    tell(`방금 ${mover} ${say(m)}. ${over ? '' : `이제 ${SIDE[other]} 차례.`} ${why}${now[0] && !mine ? ' ' + advice(fen, now[0], 1) : ''}`, valid);
  } catch (e) { log('error', { text: 'review: ' + e.message }); }
}
const TALK = { all: '매 수마다', key: '중요할 때만', ask: '물어볼 때만' };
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
  if (!over && !told.has(fen)) { told.add(fen); tell(`사용자(백)가 방금 둔 수: ${say(m)}. 엔진 평가: ${g.name}.${g.better}${risk} 이 수를 짧게 평가해 줘.`, valid); }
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
    el.className = [((k >> 3) + k % 8) % 2 ? 'd' : '', p?.color, last && (sq === last.from || sq === last.to) ? 'last' : '', sq === selected ? 'sel' : '', goals.includes(sq) ? 'to' : ''].join(' ');
    el.onclick = () => tap(sq); b.append(el);
  });
  $('moves').textContent = game.history().map((s, i) => (i % 2 ? '' : i / 2 + 1 + '. ') + s).join(' ');
  $('undo').disabled = !ply();
}
function tap(sq) {
  if (solo() && (game.turn() !== 'w' || game.isGameOver())) return;
  const p = game.get(sq);
  if (p?.color === game.turn()) { selected = selected === sq ? null : sq; return render(); }
  if (!selected) return;
  const m = game.moves({ verbose: true, square: selected }).find(x => x.to === sq && (!x.promotion || x.promotion === 'q'));
  selected = null; if (m) commit(m.san); else { render(); msg('둘 수 없는 수예요.'); }
}
$('undo').onclick = () => { if (undo() && !solo()) msg('취소했어요. 실제로 둔 수를 아래 판에서 눌러 주세요.'); };
$('new').onclick = () => { game = new Chess(); for (const c of [analyses, told, hints]) c.clear(); recent.length = 0; if (solo()) return startSolo(); selected = null; resume = null; playing = false; know = null; calibrate(); msg('말을 시작 배치로 놓아 주세요. 판을 찾으면 저절로 시작합니다.'); };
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
    if (!live) return msg('엔진 추천: ' + say(m));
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
function persona() {
  return `너는 체스판 옆에 앉은 다정하고 유쾌한 체스 코치다. 항상 한국어로, 짧고 쉬운 말로, 한두 문장만 말한다.
${solo() ? '지금은 사용자가 화면에서 혼자 연습 중이다. 사용자는 백이고 앱의 체스 엔진이 흑을 둔다. 사용자가 "나이트 f3"처럼 둘 수를 말하면 record_move로 두어 준다. 무르고 싶다고 하면 undo_move를 부른다.\n' : ''}돕는 쪽: ${{ w: '백', b: '흑', both: '양쪽 모두 공평하게' }[cfg.side_]}. 상대에게 돕는 쪽의 계획을 알려 주지 않는다.
훈수 방식: ${cfg.hint === 'hint' ? '힌트만 준다. 어디를 살펴볼지 질문하듯 알려 준다. 사용자가 답을 알려 달라고 분명히 말하면 그때만 수를 말한다.' : '좋은 수를 말하고 이유를 한 가지 설명한다.'}
중요한 규칙:
- 너는 판을 직접 보지 못한다. 앱이 판을 읽어 알려 준다. "[앱 알림]"에 적힌 사실이나 방금 부른 get_position 결과에 있는 것만 말한다.
- 수를 권할 때는 get_position의 recommended_now나 알림의 추천 수만 권한다. 다른 수를 스스로 생각해 내지 않는다. 사용자가 어떤 수를 물으면 legal_moves에 있는지 먼저 확인하고, 없으면 지금은 둘 수 없다고 말한다.
- "[앱 알림]"은 읽어 주지 말고 그 내용으로 자연스럽게 말한다.
- 사용자가 말을 옮겼다고 하는데 get_position에 새 수가 없으면, 앱이 아직 못 읽은 것이다. camera_status를 쉬운 말로 알려 주고 어떤 말을 어디로 옮겼는지 물어 record_move로 적는다. 두지 않았다고 의심하지 않는다.
- 같은 말을 되풀이하지 않는다. 할 말을 한 번 하고 멈춘다. 도구를 부르기 전에는 아무 말도 하지 않는다.
- 너에게 한 말이 아니거나 잘 들리지 않으면 아무 대답도 하지 않는다. 사람들끼리 나누는 대화, TV 소리에는 반응하지 않는다.
- 사용자가 판이 잘못 읽혔다고 하면 undo_move나 record_move로 고친다. 확실하지 않으면 먼저 묻는다.
- 기보 기호 대신 "나이트를 f3으로"처럼 말한다.`;
}
const TOOLS = [
  { name: 'get_position', description: '현재 체스 국면, 차례, 최근 수, 지금 둘 수 있는 모든 수, 추천 수와 평가를 가져온다.' },
  { name: 'record_move', description: '카메라가 놓친 수를 사용자가 말해 주었을 때 기록한다.', parameters: { type: 'OBJECT', properties: { from: { type: 'STRING', description: '출발 칸, 예: g1' }, to: { type: 'STRING', description: '도착 칸, 예: f3' } }, required: ['from', 'to'] } },
  { name: 'undo_move', description: '잘못 기록된 마지막 수를 취소한다.' },
];
async function tool(name, a) {
  if (!playing) return { error: '아직 판을 맞추는 중이다. 게임이 시작되지 않았다.' };
  if (name !== 'get_position' && !live.allowed()) return { error: '코치를 부르지 않은 대화다. 무시한다.' };
  if (solo() && name === 'record_move' && game.turn() !== 'w') return { error: '지금은 AI(흑) 차례다.' };
  if (name === 'record_move') {
    const m = game.moves({ verbose: true }).find(x => x.from === a.from && x.to === a.to && (!x.promotion || x.promotion === 'q'));
    if (!m) return { error: '지금 둘 수 없는 수다.' };
    commit(m.san); return { recorded: m.san };
  }
  if (name === 'undo_move') { const m = undo(); return m ? { undone: m.san } : { error: '취소할 수가 없다.' }; }
  if (name !== 'get_position') return { error: 'unknown tool' };
  const fen = game.fen(), pieces = { 백: [], 흑: [] };
  for (const p of game.board().flat()) if (p) pieces[SIDE[p.color]].push(NAME[p.type] + ' ' + p.square);
  const base = { fen, turn: SIDE[game.turn()], pieces, recent_moves: game.history({ verbose: true }).slice(-6).map(m => SIDE[m.color] + ' ' + say(m)), in_check: game.isCheck(), camera_status: solo() ? undefined : $('sEye').textContent };
  if (game.isGameOver()) return { ...base, game_over: game.isCheckmate() ? '체크메이트' : '무승부' };
  const best = (await think(fen)).map(l => ({ move: say(first(fen, l)), eval_for_side_to_move: l.mate === null ? l.score / 100 + '폰' : l.mate + '수 메이트' }));
  return { ...base, recommended_now: best, legal_moves: game.moves({ verbose: true }).filter(m => !m.promotion || m.promotion === 'q').map(say) };
}
