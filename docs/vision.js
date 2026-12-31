// 카메라 영상에서 체스판을 펴고, 어떤 합법수가 두어졌는지 찾는다. DOM 없이 동작한다.
export const CELL = 24, SIZE = CELL * 8;

// 네 점(a8, h8, h1, a1 순서의 영상 좌표)으로 단위 정사각형 -> 영상 사영변환을 만든다.
export function homography([p0, p1, p2, p3]) {
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, sx = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, sy = p0.y - p1.y + p2.y - p3.y;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + h * p3.x;
  const d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + h * p3.y;
  return (u, v) => { const w = g * u + h * v + 1; return { x: (a * u + b * v + p0.x) / w, y: (d * u + e * v + p0.y) / w }; };
}

// 누른 순서와 상관없이 화면에서 시계방향으로 정렬한다.
export function sortCorners(pts) {
  const cx = pts.reduce((s, p) => s + p.x, 0) / 4, cy = pts.reduce((s, p) => s + p.y, 0) / 4;
  return [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
}
export const rotate = (pts, n) => pts.map((_, i) => pts[(i + n) % 4]);
export function isConvex(p) {
  return [0, 1, 2, 3].every(i => {
    const a = p[i], b = p[(i + 1) % 4], c = p[(i + 2) % 4];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 200;
  });
}

// 판을 위에서 본 size x size RGB로 편다. 화소마다 네 곳을 평균해 잡음을 줄인다.
export function warp(img, corners, size = SIZE) {
  const H = homography(corners), out = new Float32Array(size * size * 3), { data, width, height } = img;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = (y * size + x) * 3;
    for (const [ox, oy] of [[.25, .25], [.75, .25], [.25, .75], [.75, .75]]) {
      const p = H((x + ox) / size, (y + oy) / size);
      const px = Math.max(0, Math.min(width - 1, p.x | 0)), py = Math.max(0, Math.min(height - 1, p.y | 0));
      const i = (py * width + px) * 4;
      out[o] += data[i] / 4; out[o + 1] += data[i + 1] / 4; out[o + 2] += data[i + 2] / 4;
    }
  }
  return out;
}

const median = a => { a.sort((x, y) => x - y); return a[a.length >> 1]; };

// 칸별 평균 색 차이(0-255). 노출 변화는 전체 중앙값을 빼서 없앤다. 순서는 a8..h8, a7.. h1.
export function cellDiff(a, b) {
  const off = [0, 1, 2].map(c => {
    const s = []; for (let i = c; i < a.length; i += 3 * 17) s.push(b[i] - a[i]); return median(s);
  });
  const r = new Array(64).fill(0), m = Math.round(CELL * .15), n = (CELL - 2 * m) ** 2;
  for (let k = 0; k < 64; k++) {
    const x0 = (k % 8) * CELL, y0 = (k >> 3) * CELL;
    for (let y = m; y < CELL - m; y++) for (let x = m; x < CELL - m; x++) {
      const o = ((y0 + y) * SIZE + x0 + x) * 3;
      r[k] += (Math.abs(b[o] - a[o] - off[0]) + Math.abs(b[o + 1] - a[o + 1] - off[1]) + Math.abs(b[o + 2] - a[o + 2] - off[2])) / 3 / n;
    }
  }
  return r;
}
export const normalize = raw => raw.map(v => Math.max(0, Math.min(1, (v - 6) / 24)));

// 시작 배치에서 어느 쪽이 백인지 추정한다. 시계방향으로 몇 번 돌릴지와 확신도를 준다.
export function guessRotation(img, sorted) {
  const scores = [0, 1, 2, 3].map(n => {
    const w = warp(img, rotate(sorted, n)), tex = [], lum = [];
    for (let k = 0; k < 64; k++) {
      let s = 0, s2 = 0, c = 0;
      for (let y = 4; y < CELL - 4; y++) for (let x = 4; x < CELL - 4; x++) {
        const o = (((k >> 3) * CELL + y) * SIZE + (k % 8) * CELL + x) * 3, v = (w[o] + w[o + 1] + w[o + 2]) / 3;
        s += v; s2 += v * v; c++;
      }
      lum.push(s / c); tex.push(Math.sqrt(Math.max(0, s2 / c - (s / c) ** 2)));
    }
    const avg = (arr, rows) => rows.flatMap(r => arr.slice(r * 8, r * 8 + 8)).reduce((x, y) => x + y, 0) / rows.length / 8;
    return avg(tex, [0, 1, 6, 7]) - avg(tex, [2, 3, 4, 5]) + (avg(lum, [6, 7]) - avg(lum, [0, 1])) / 2;
  });
  const order = [0, 1, 2, 3].sort((a, b) => scores[b] - scores[a]);
  return { turns: order[0], sure: scores[order[0]] - scores[order[1]] > 6 };
}

const idx = sq => (8 - +sq[1]) * 8 + 'abcdefgh'.indexOf(sq[0]);
export function moveCells(m) {
  const c = [idx(m.from), idx(m.to)], r = m.from[1];
  if (m.flags.includes('k')) c.push(idx('h' + r), idx('f' + r));
  if (m.flags.includes('q')) c.push(idx('a' + r), idx('d' + r));
  if (m.flags.includes('e')) c.push(idx(m.to[0] + r));
  return c;
}
const near = (a, b) => Math.abs((a >> 3) - (b >> 3)) <= 1 && Math.abs(a % 8 - b % 8) <= 1;
function score(d, cells) {
  const e = cells.map(i => d[i]);
  let s = (e.reduce((a, b) => a + b, 0) / e.length + Math.min(...e)) / 2;
  // 말은 키가 있어 옆 칸까지 바뀌어 보인다. 옆 칸 변화는 약하게 감점한다.
  for (let i = 0; i < 64; i++) if (!cells.includes(i)) s -= d[i] * (cells.some(c => near(c, i)) ? .12 : .5);
  return s;
}
const legal = g => g.moves({ verbose: true }).filter(m => !m.promotion || m.promotion === 'q');

// d: normalize(cellDiff). banned: 사용자가 취소한 수.
export function matchMove(game, d, banned = new Set()) {
  const changed = d.filter(v => v > .4).length;
  if (Math.max(...d) < .3) return { kind: 'same' };
  if (changed > 12) return { kind: 'blocked' };
  const one = legal(game).filter(m => !banned.has(m.san))
    .map(m => ({ moves: [m.san], s: score(d, moveCells(m)) })).sort((a, b) => b.s - a.s);
  if (one[0] && one[0].s > .35 && one[0].s - (one[1]?.s ?? -1) > .1) return { kind: 'move', moves: one[0].moves, s: one[0].s };
  if (changed >= 3) {
    const two = [];
    for (const m of legal(game)) {
      if (banned.has(m.san)) continue;
      game.move(m.san);
      for (const n of legal(game)) two.push({ moves: [m.san, n.san], s: score(d, [...new Set([...moveCells(m), ...moveCells(n)])]) });
      game.undo();
    }
    two.sort((a, b) => b.s - a.s);
    if (two[0]?.s > .5 && two[0].s - (two[1]?.s ?? -1) > .1) return { kind: 'move', moves: two[0].moves, s: two[0].s };
  }
  return { kind: 'unsure', candidates: one.slice(0, 10).map(c => c.moves[0]) };
}

// 시작 배치에서 흰말, 검은말, 빈칸의 모습을 익혀 두고, 기록된 국면과 실제 판이 어긋났는지 살핀다.
function looks(img, corners, base) {
  const H = homography(corners), gx = H(.6, .5).y - H(.4, .5).y, gy = H(.5, .6).y - H(.5, .4).y;
  // 말의 밑동이 있는 카메라 쪽 부분만 본다. 뒤쪽은 앞줄 말의 머리에 가려진다.
  const ox = Math.abs(gx) > Math.abs(gy) ? Math.sign(gx) * 3 : 0, oy = ox ? 0 : Math.sign(gy) * 3;
  const off = [0, 1, 2].map(c => { if (!base) return 0; const s = []; for (let i = c; i < img.length; i += 51) s.push(img[i] - base[i]); return median(s); });
  return Array.from({ length: 64 }, (_, k) => {
    const f = [0, 0, 0]; let l = 0, l2 = 0, n = 0;
    for (let y = 7 + oy; y < 17 + oy; y++) for (let x = 7 + ox; x < 17 + ox; x++) {
      const o = (((k >> 3) * CELL + y) * SIZE + (k % 8) * CELL + x) * 3; let v = 0;
      for (let c = 0; c < 3; c++) { const q = img[o + c] - off[c]; f[c] += q; v += q / 3; }
      l += v; l2 += v * v; n++;
    }
    return [...f.map(v => v / n), 2 * Math.sqrt(Math.max(0, l2 / n - (l / n) ** 2))];
  });
}
const kinds = game => game.board().flat().map(p => p ? p.color : '.');
export const learn = (img, corners, game) => ({ base: img, f: looks(img, corners), k: kinds(game) });
export function mismatches(know, img, corners, game) {
  const now = looks(img, corners, know.base), want = kinds(game), out = [];
  for (let i = 0; i < 64; i++) {
    const shade = ((i >> 3) + i) % 2, d = { w: 1e9, b: 1e9, '.': 1e9 };
    for (let j = 0; j < 64; j++) if (((j >> 3) + j) % 2 === shade) d[know.k[j]] = Math.min(d[know.k[j]], Math.hypot(...now[i].map((v, c) => v - know.f[j][c])));
    const best = Math.min(d.w, d.b, d['.']);
    if (d[want[i]] > 20 && d[want[i]] > 2 * best) out.push('abcdefgh'[i % 8] + (8 - (i >> 3)));
  }
  return out;
}
