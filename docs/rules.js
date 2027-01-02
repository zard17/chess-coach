// 초보자용 말: 규칙 설명, 왜 못 두는지, 수를 좌표 없이 부르는 법, 방금 둔 수의 위험. DOM 없이 동작한다.
import { Chess } from './vendor/chess.js';
export const NAME = { p: '폰', n: '나이트', b: '비숍', r: '룩', q: '퀸', k: '킹' }, SIDE = { w: '백', b: '흑' };
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
// 받침에 맞는 조사. 예: josa('폰', '을', '를')
export const josa = (w, a, b) => { const c = w.charCodeAt(w.length - 1); return w + (c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? a : b); };
export const RULE = {
  p: '폰은 앞으로 한 칸 가요. 처음 움직일 때만 두 칸도 돼요. 잡을 때만 앞쪽 대각선으로 한 칸 가고, 옆이나 뒤로는 못 가요.',
  n: '나이트는 ㄱ자로 뛰어요. 한 방향으로 두 칸, 옆으로 한 칸. 다른 말을 뛰어넘을 수 있어요.',
  b: '비숍은 대각선으로 몇 칸이든 가요. 다른 말을 뛰어넘지는 못해요.',
  r: '룩은 앞뒤나 옆으로 똑바로 몇 칸이든 가요. 다른 말을 뛰어넘지는 못해요.',
  q: '퀸은 앞뒤, 옆, 대각선 어디로든 몇 칸이든 가요. 다른 말을 뛰어넘지는 못해요.',
  k: '킹은 어느 방향이든 한 칸만 가요. 잡히는 자리로는 못 가요.',
};
const X = s => 'abcdefgh'.indexOf(s[0]), Y = s => +s[1];
const count = n => ['', '한', '두', '세', '네', '다섯', '여섯', '일곱'][n] + ' 칸';
// 둔 사람 쪽에서 본 방향
export function way(color, from, to) {
  const f = color === 'w' ? 1 : -1, dx = (X(to) - X(from)) * f, dy = (Y(to) - Y(from)) * f, a = Math.abs(dx), b = Math.abs(dy), lr = dx > 0 ? '오른쪽' : '왼쪽', fb = dy > 0 ? '앞' : '뒤';
  if (!a) return `${fb}으로 ${count(b)}`.replace('뒤으로', '뒤로');
  if (!b) return `${lr}으로 ${count(a)}`;
  if (a === b) return `${lr} ${fb} 대각선으로 ${count(a)}`;
  return `${fb}으로 ${count(b)}, ${lr}으로 ${count(a)}`.replace('뒤으로', '뒤로');
}
// 말을 좌표 없이 가리킨다: "킹 앞의 폰", "왼쪽 나이트"
const FRONT = { a: '왼쪽 끝', b: '왼쪽 나이트 앞', c: '왼쪽 비숍 앞', d: '퀸 앞', e: '킹 앞', f: '오른쪽 비숍 앞', g: '오른쪽 나이트 앞', h: '오른쪽 끝' };
const FLIP = { a: 'h', b: 'g', c: 'f', d: 'd', e: 'e', f: 'c', g: 'b', h: 'a' };
export function who(game, sq) {
  const p = game.get(sq); if (!p) return '빈칸';
  const mates = game.board().flat().filter(q => q && q.type === p.type && q.color === p.color);
  if (mates.length === 1) return NAME[p.type];
  if (p.type === 'p') { if (sq[1] === (p.color === 'w' ? '2' : '7')) return FRONT[p.color === 'w' ? sq[0] : FLIP[sq[0]]] + ' 폰'; return `앞에 나가 있는 폰(${sq})`; }
  const xs = mates.map(q => X(q.square)); if (mates.length === 2 && xs[0] !== xs[1]) return ((X(sq) === Math.min(...xs)) === (p.color === 'w') ? '왼쪽 ' : '오른쪽 ') + NAME[p.type];
  return `${NAME[p.type]}(${sq})`;
}
// game은 이 수를 두기 전 국면이어야 한다.
export function words(game, m) {
  if (m.flags.includes('k') || m.flags.includes('q')) return `캐슬링(킹을 ${m.flags.includes('k') === (m.color === 'w') ? '오른쪽' : '왼쪽'}으로 두 칸 옮기고 그쪽 룩이 킹을 넘어 옆에 서기)`;
  return `${josa(who(game, m.from), '을', '를')} ${way(m.color, m.from, m.to)}` + (m.captured ? ` 옮겨 상대 ${josa(NAME[m.captured], '을', '를')} 잡기` : ' 옮기기') + (m.promotion ? '. 끝까지 간 폰은 퀸으로 바뀜' : '');
}
const clearPath = (game, from, to) => { const dx = Math.sign(X(to) - X(from)), dy = Math.sign(Y(to) - Y(from)); let x = X(from) + dx, y = Y(from) + dy; while (x !== X(to) || y !== Y(to)) { if (game.get('abcdefgh'[x] + y)) return false; x += dx; y += dy; } return true; };
// 둘 수 없는 까닭을 한 문장으로. 둘 수 있으면 null
export function whyNot(game, from, to) {
  const p = game.get(from), t = game.get(to); if (!p) return '그 칸에는 말이 없어요.';
  if (game.moves({ verbose: true, square: from }).some(m => m.to === to)) return null;
  if (p.color !== game.turn()) return `지금은 ${SIDE[game.turn()]} 차례예요.`;
  if (from === to) return '제자리예요.';
  const n = NAME[p.type], dx = X(to) - X(from), dy = (Y(to) - Y(from)) * (p.color === 'w' ? 1 : -1), a = Math.abs(dx), b = Math.abs(dy);
  if (t?.color === p.color) return '그 자리에는 우리 편 말이 있어서 갈 수 없어요.';
  if (p.type === 'p') {
    if (dy < 0) return '폰은 뒤로 못 가요. 앞으로만 가요.';
    if (!dy) return '폰은 옆으로 못 가요. 앞으로만 가고, 잡을 때만 대각선이에요.';
    if (a === 1 && dy === 1) { if (!t) return '폰은 잡을 말이 있을 때만 대각선으로 가요. 지금은 앞으로 가야 해요.'; }
    else if (a) return RULE.p;
    else if (dy === 1 || dy === 2) { if (t || !clearPath(game, from, to)) return '폰은 앞이 막히면 못 가요. 앞에 있는 말은 잡을 수도 없어요.'; if (dy === 2 && from[1] !== (p.color === 'w' ? '2' : '7')) return '폰이 두 칸 가는 건 처음 움직일 때만 돼요.'; }
    else return '폰은 한 번에 한 칸씩 가요. 처음에만 두 칸이 돼요.';
  } else {
    const line = !a || !b, diag = a === b;
    const fits = { n: a * b === 2, b: diag, r: line, q: line || diag, k: a <= 1 && b <= 1 }[p.type];
    if (!fits) return p.type === 'k' && a === 2 && !b ? '지금은 캐슬링을 할 수 없어요.' : RULE[p.type];
    if (p.type !== 'n' && !clearPath(game, from, to)) return `사이에 다른 말이 있어요. ${josa(n, '은', '는')} 뛰어넘지 못해요.`;
  }
  if (p.type === 'k') return '그 자리로 가면 킹이 잡혀요. 킹은 공격받는 칸으로 못 가요.';
  return game.isCheck() ? '지금 체크예요. 킹부터 지켜야 해요.' : `${josa(n, '이', '가')} 비키면 킹이 바로 공격받아요. 그래서 못 움직여요.`;
}
// 이 말이 지금 갈 수 있는 곳
export function canGo(game, sq) {
  const p = game.get(sq); if (!p) return [];
  return game.moves({ verbose: true, square: sq }).filter(m => !m.promotion || m.promotion === 'q').map(m => way(p.color, sq, m.to) + (m.captured ? ` (${NAME[m.captured]} 잡기)` : ''));
}
// 방금 둔 수(after: 둔 다음 국면)로 상대가 바로 할 수 있는 일. 몇 수 앞이 아니라 바로 다음 수만 본다.
export function danger(after) {
  const g = new Chess(after.fen()), all = g.moves({ verbose: true }); let loss = null;
  for (const m of all) if (m.san.endsWith('#')) return { kind: 'mate', m };
  for (const m of all) {
    if (!m.captured || m.promotion && m.promotion !== 'q') continue;
    // 잡은 뒤 되잡을 수 있으면 잡은 말의 값을 뺀다.
    g.move(m.san); const back = g.moves({ verbose: true }).some(r => r.to === m.to && r.captured); g.undo();
    const net = VALUE[m.captured] - (back ? VALUE[m.piece] : 0);
    if (net >= 2 && (!loss || net > loss.net)) loss = { kind: 'hang', m, net, free: !back };
  }
  return loss;
}
export const mateNow = game => game.moves({ verbose: true }).find(m => m.san.endsWith('#'));
