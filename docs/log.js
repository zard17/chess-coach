// 문제를 나중에 살펴볼 수 있게 이 브라우저(IndexedDB)에만 기록한다. 최근 5번의 사용만 남긴다.
// 소리는 기록하지 않고, API 키는 어떤 줄에서도 지운다.
const session = window.coachLog.session, MAX = 4000;
let db = null, count = 0, secret = '';
const done = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const store = mode => db.transaction('lines', mode).objectStore('lines');
const opening = (async () => {
  const r = indexedDB.open('coach-log', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('lines', { autoIncrement: true }).createIndex('s', 's');
  db = await done(r);
  const seen = [], cur = store('readonly').index('s').openKeyCursor(null, 'prevunique');
  await new Promise(ok => { cur.onsuccess = () => { const c = cur.result; if (!c) return ok(); seen.push(c.key); c.continue(); }; cur.onerror = ok; });
  for (const s of seen.slice(4)) {
    const os = store('readwrite'); for (const k of await done(os.index('s').getAllKeys(s))) os.delete(k);
  }
})().catch(e => console.warn('기록 불가', e));

// 자동 전송: 3초마다 모아서 보낸다. 문제 표시가 아니면 사진은 뺀다. 실패하면 다음번에 다시 보낸다.
let waiting = [], sending = false;
function queue(o) {
  if (!window.coachLog.code()) return;
  const { before, after, frame, d, ...rest } = o;
  let t = JSON.stringify(o.type === 'FLAG' ? o : rest); if (secret) t = t.replaceAll(secret, '[KEY]');
  waiting.push(t); if (waiting.length > 500) waiting.shift();
}
async function flush() {
  if (sending || !waiting.length) return;
  sending = true; const batch = []; let size = 0;
  while (waiting.length && (!batch.length || size + waiting[0].length < 300000)) { size += waiting[0].length; batch.push(waiting.shift()); }
  if (!await window.coachLog.post(batch.join('\n'))) waiting = [...batch, ...waiting].slice(-500);
  sending = false;
}
setInterval(flush, 3000);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

export const hide = key => { secret = key; };
export async function log(type, data = {}) {
  if (count++ > MAX) return;
  const o = { t: new Date().toISOString(), type, ...data }; queue(o); if (type === 'error' || type === 'FLAG') flush();
  let t = JSON.stringify(o);
  if (secret) t = t.replaceAll(secret, '[KEY]');
  await opening; if (!db) return;
  try { store('readwrite').add({ s: session, t }); } catch (e) { console.warn(e); }
}
addEventListener('error', e => log('error', { text: e.message, at: `${e.filename}:${e.lineno}` }));
addEventListener('unhandledrejection', e => log('error', { text: String(e.reason?.stack ?? e.reason) }));

export async function text() {
  await opening; if (!db) return '';
  return (await done(store('readonly').getAll())).map(l => l.t).join('\n');
}
// 안드로이드에서는 공유 창을 열고, 안 되면 파일로 내려받는다. 공유는 .json을 받지 않아 .txt로 만든다.
export async function send() {
  const f = new File([await text()], `chess-coach-log-${session.slice(0, 16).replace(/\D/g, '')}.txt`, { type: 'text/plain' });
  if (navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f] }); return '로그를 공유했어요.'; } catch (e) { if (e.name === 'AbortError') return '공유를 취소했어요.'; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000); return '로그 파일을 내려받았어요.';
}
export async function clear() { await opening; if (db) await done(store('readwrite').clear()); }
