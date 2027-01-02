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

// a를 b의 밝기로 바꾸는 색별 [배율, 차이]. 중앙값이라 말이 옮겨진 몇 칸은 영향을 주지 못한다.
const tone = (a, b) => [0, 1, 2].map(c => {
  const q = [], s = []; for (let i = c; i < a.length; i += 3 * 17) if (a[i] > 30) q.push(b[i] / a[i]);
  const gain = q.length > 200 ? Math.max(.5, Math.min(2, median(q))) : 1;
  for (let i = c; i < a.length; i += 3 * 17) s.push(b[i] - gain * a[i]);
  return [gain, median(s)];
});

// 칸별 평균 색 차이(0-255). 노출 변화는 없앤다. 순서는 a8..h8, a7.. h1.
export function cellDiff(a, b) {
  const adj = tone(a, b);
  const r = new Array(64).fill(0), m = Math.round(CELL * .15), n = (CELL - 2 * m) ** 2;
  for (let k = 0; k < 64; k++) {
    const x0 = (k % 8) * CELL, y0 = (k >> 3) * CELL;
    for (let y = m; y < CELL - m; y++) for (let x = m; x < CELL - m; x++) {
      const o = ((y0 + y) * SIZE + x0 + x) * 3;
      let t = 0; for (let c = 0; c < 3; c++) t += Math.abs(b[o + c] - adj[c][1] - adj[c][0] * a[o + c]) / Math.max(1, adj[c][0]);
      r[k] += t / 3 / n;
    }
  }
  return r;
}
export const normalize = raw => raw.map(v => Math.max(0, Math.min(1, (v - 6) / 24)));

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

// 격자 교차점 49곳의 명암 무늬로 판 위치를 정확히 맞춘다. 손으로 찍은 오차와 폰이 밀린 것을 바로잡는다.
// 교차점 둘레 네 칸은 대각선끼리 밝기가 같다. a1이 어두운 칸이므로 부호가 정해져 한 칸 밀린 답은 음수가 된다.
const RINGS = [.07, .16, .3];
function gridScore(gray, w, h, c) {
  const H = homography(c); let sum = 0;
  const at = (u, v) => { const p = H(u / 8, v / 8), x = p.x | 0, y = p.y | 0; return x < 0 || y < 0 || x >= w || y >= h ? -1 : gray[y * w + x]; };
  for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) for (const r of RINGS) {
    const a = at(i - r, j - r), b = at(i + r, j + r), p = at(i + r, j - r), q = at(i - r, j + r);
    if (a < 0 || b < 0 || p < 0 || q < 0) { sum--; continue; }
    // 두 대각선이 확실히 갈릴 때만 점수를 준다. 말에 가려진 곳은 0에 가깝다.
    const gap = Math.min(a, b) - Math.max(p, q), anti = Math.min(p, q) - Math.max(a, b), s = (i + j) % 2 ? -1 : 1;
    sum += s * (Math.max(0, Math.min(1, gap / 25)) - Math.max(0, Math.min(1, anti / 25)));
  }
  return sum / (49 * RINGS.length);
}
function grayOf(img) {
  const { data, width: w, height: h } = img, g = new Float32Array(w * h), o = new Float32Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; o[i] = (g[i] * 2 + g[i - 1] + g[i + 1] + g[i - w] + g[i + w]) / 6; }
  return o;
}
// 판 안의 좌표(칸 단위)로 네 모서리를 옮긴 새 모서리
const shifted = (c, f) => { const H = homography(c); return [[0, 0], [8, 0], [8, 8], [0, 8]].map(([u, v]) => { const [x, y] = f(u, v); return H(x / 8, y / 8); }); };
function climb(gray, w, h, c, cell) {
  let best = gridScore(gray, w, h, c);
  for (let step = cell * .2; step > .6; step /= 2) for (let round = 0, moved = true; moved && round < 6; round++) {
    moved = false;
    for (const set of [[0, 1, 2, 3], [0, 1], [1, 2], [2, 3], [3, 0], [0], [1], [2], [3]]) for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const n = c.map((p, i) => set.includes(i) ? { x: p.x + dx, y: p.y + dy } : p), s = gridScore(gray, w, h, n);
      if (s > best + 1e-4) { best = s; c = n; moved = true; }
    }
  }
  // 마지막으로 교차점 바로 옆의 밝기 차이를 키워 한 화소 안쪽까지 다듬는다.
  const fine = q => {
    const H = homography(q); let t = 0;
    for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) for (const r of [.05, .1]) {
      const v = (a, b) => { const p = H((i + a) / 8, (j + b) / 8), x = p.x - .5, y = p.y - .5, x0 = Math.floor(x), y0 = Math.floor(y); if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) return 0; const fx = x - x0, fy = y - y0, k = y0 * w + x0; return (gray[k] * (1 - fx) + gray[k + 1] * fx) * (1 - fy) + (gray[k + w] * (1 - fx) + gray[k + w + 1] * fx) * fy; };
      t += Math.max(-20, Math.min(90, ((i + j) % 2 ? -1 : 1) * (v(-r, -r) + v(r, r) - v(r, -r) - v(-r, r)) / 2));
    }
    return t;
  };
  let f = fine(c);
  for (let step = cell * .06; step > .2; step /= 2) for (let round = 0, moved = true; moved && round < 8; round++) {
    moved = false;
    for (const set of [[0, 1, 2, 3], [0, 1], [1, 2], [2, 3], [3, 0], [0], [1], [2], [3]]) for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
      const n = c.map((p, i) => set.includes(i) ? { x: p.x + dx, y: p.y + dy } : p), v = fine(n);
      if (v > f + .01) { f = v; c = n; moved = true; }
    }
  }
  return { corners: c, score: gridScore(gray, w, h, c) };
}
// wide: 처음 맞출 때. 나무 테두리의 바깥 모서리를 찍었을 수도 있어 크기도 바꿔 본다. 좋은 답부터 준다.
export function snap(img, corners, wide = false) {
  const { width: w, height: h } = img, gray = grayOf(img), cell = Math.hypot(corners[2].x - corners[3].x, corners[2].y - corners[3].y) / 8, starts = [];
  for (const k of wide ? [1, .96, .92, .88, .84, .8] : [1, .97, 1.03]) for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
    const c = shifted(corners, (u, v) => [4 + (u - 4) * k + a * .2, 4 + (v - 4) * k + b * .2]);
    starts.push({ c, s: gridScore(gray, w, h, c) });
  }
  starts.sort((x, y) => y.s - x.s);
  const out = [];
  for (const { c } of starts.slice(0, 14)) {
    const r = climb(gray, w, h, c, cell);
    if (!out.some(o => o.corners.every((p, i) => Math.hypot(p.x - r.corners[i].x, p.y - r.corners[i].y) < cell / 3))) out.push(r);
  }
  return out.sort((x, y) => y.score - x.score);
}
// ---------- 모서리를 찍지 않고 판 찾기 ----------
// 1) 네 칸이 만나는 점을 찾고 2) 점들을 격자로 이어 3) 7x7 교차점이 가장 잘 맞는 자리에 판을 놓는다.
function crossings(g, w, h) {
  const R = 5, ring = Array.from({ length: 16 }, (_, k) => Math.round(R * Math.sin(k * Math.PI / 8)) * w + Math.round(R * Math.cos(k * Math.PI / 8)));
  const s = new Float32Array(w * h), I = new Float32Array(16);
  for (let y = R + 1; y < h - R - 1; y++) for (let x = R + 1; x < w - R - 1; x++) {
    const o = y * w + x; for (let k = 0; k < 16; k++) I[k] = g[o + ring[k]];
    let sr = 0, dr = 0, m = 0;
    for (let k = 0; k < 4; k++) sr += Math.abs(I[k] + I[k + 8] - I[k + 4] - I[k + 12]);
    for (let k = 0; k < 8; k++) dr += Math.abs(I[k] - I[k + 8]);
    for (let k = 0; k < 16; k++) m += I[k] / 16;
    s[o] = sr - dr - 4 * Math.abs(m - (g[o] + g[o - 1] + g[o + 1] + g[o - w] + g[o + w]) / 5);
  }
  const out = [];
  for (let y = R + 1; y < h - R - 1; y++) for (let x = R + 1; x < w - R - 1; x++) {
    const o = y * w + x, v = s[o]; if (v < 25) continue;
    let top = true; for (let a = -4; a <= 4 && top; a++) for (let b = -4; b <= 4; b++) if (s[o + a * w + b] > v) { top = false; break; }
    if (top) out.push({ x: x + .5, y: y + .5, v });
  }
  return out.sort((a, b) => b.v - a.v).slice(0, 220);
}
// 점 쌍 (i,j) -> (x,y) 를 가장 잘 잇는 사영변환 (최소제곱)
function fitH(ps) {
  const A = Array.from({ length: 8 }, () => new Float64Array(9));
  const add = (r, y) => { for (let a = 0; a < 8; a++) { for (let b = 0; b < 8; b++) A[a][b] += r[a] * r[b]; A[a][8] += r[a] * y; } };
  for (const { i, j, x, y } of ps) { const X = x / 100, Y = y / 100; add([i, j, 1, 0, 0, 0, -i * X, -j * X], X); add([0, 0, 0, i, j, 1, -i * Y, -j * Y], Y); }
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; if (Math.abs(A[c][c]) < 1e-9) return null;
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k]; }
  }
  const z = A.map((r, k) => r[8] / r[k]);
  return (i, j) => { const d = z[6] * i + z[7] * j + 1; return { x: 100 * (z[0] * i + z[1] * j + z[2]) / d, y: 100 * (z[3] * i + z[4] * j + z[5]) / d }; };
}
function grow(pts, p, a, b) {
  const got = new Map([['0,0', { i: 0, j: 0, ...p }]]), todo = [[0, 0]], used = new Set([p]);
  const at = (i, j) => got.get(i + ',' + j), dirs = [[1, 0, a], [0, 1, b]];
  while (todo.length) {
    const [i, j] = todo.shift(), q = at(i, j);
    for (const [di, dj, base] of dirs) for (const s of [1, -1]) {
      const ni = i + s * di, nj = j + s * dj; if (at(ni, nj) || Math.abs(ni) > 8 || Math.abs(nj) > 8) continue;
      // 반대쪽 이웃이나 옆줄의 간격으로 다음 점을 짐작한다.
      const back = at(i - s * di, j - s * dj), o1 = at(i + dj, j + di), o2 = at(ni + dj, nj + di), o3 = at(i - dj, j - di), o4 = at(ni - dj, nj - di);
      const v = back ? [q.x - back.x, q.y - back.y] : o1 && o2 ? [o2.x - o1.x, o2.y - o1.y] : o3 && o4 ? [o4.x - o3.x, o4.y - o3.y] : [base[0] * s, base[1] * s];
      const len = Math.hypot(...v), tx = q.x + v[0], ty = q.y + v[1]; let best = null, bd = len * .22;
      for (const c of pts) { const d = Math.hypot(c.x - tx, c.y - ty); if (d < bd && !used.has(c)) { bd = d; best = c; } }
      if (best) { got.set(ni + ',' + nj, { i: ni, j: nj, x: best.x, y: best.y }); used.add(best); todo.push([ni, nj]); }
    }
  }
  return [...got.values()];
}
// 찾으면 { corners(시계방향, a1이 어두운 칸), score }, 못 찾으면 null. 백과 흑의 방향은 scene.js의 orient가 정한다.
export function detect(img) {
  const full = grayOf(img), k = Math.max(1, Math.round(Math.max(img.width, img.height) / 640)), w = Math.floor(img.width / k), h = Math.floor(img.height / k), g = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let t = 0; for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) t += full[(y * k + a) * img.width + x * k + b]; g[y * w + x] = t / k / k; }
  const pts = crossings(g, w, h); let sets = [];
  for (const p of pts.slice(0, 60)) {
    const near = pts.filter(q => q !== p).map(q => ({ q, d: Math.hypot(q.x - p.x, q.y - p.y) })).filter(o => o.d > 9).sort((a, b) => a.d - b.d).slice(0, 6);
    for (let m = 0; m < near.length; m++) for (let n = m + 1; n < near.length; n++) {
      const a = [near[m].q.x - p.x, near[m].q.y - p.y], b = [near[n].q.x - p.x, near[n].q.y - p.y], cr = a[0] * b[1] - a[1] * b[0], sin = Math.abs(cr) / near[m].d / near[n].d;
      if (sin < .6 || near[n].d > 2.2 * near[m].d) continue;
      const set = cr > 0 ? grow(pts, p, a, b) : grow(pts, p, b, a); if (set.length >= 12) sets.push(set);
    }
    if (sets.some(s => s.length >= 40)) break;
  }
  sets = sets.sort((a, b) => b.length - a.length).slice(0, 6); let best = null;
  for (let set of sets) {
    // 판 밖이나 말에서 잘못 이어진 점은 어긋난 정도를 보고 덜어 낸다.
    let H = null;
    for (const tol of [.5, .25, .15, 0]) {
      H = fitH(set); if (!H || !tol) break;
      const keep = set.filter(q => { const e = H(q.i, q.j), n = H(q.i + 1, q.j); return Math.hypot(e.x - q.x, e.y - q.y) < tol * Math.hypot(n.x - e.x, n.y - e.y); });
      if (keep.length < 10) { H = null; break; } set = keep;
    }
    if (!H) continue;
    const range = f => { const a = set.map(f).sort((x, y) => x - y), lo = a[0], hi = a[a.length - 1]; return [Math.min(lo - 2, hi - 8), Math.max(lo + 1, hi - 6)]; };
    const [ia, ib] = range(q => q.i), [ja, jb] = range(q => q.j);
    for (let i0 = ia; i0 <= ib; i0++) for (let j0 = ja; j0 <= jb; j0++) for (let turn = 0; turn < 2; turn++) {
      let c = [[0, 0], [8, 0], [8, 8], [0, 8]].map(([u, v]) => { const p = H(i0 + u, j0 + v); return { x: p.x * k, y: p.y * k }; });
      if (turn) c = rotate(c, 1);
      if (!isConvex(c) || c.some(p => p.x < -20 || p.y < -20 || p.x > img.width + 20 || p.y > img.height + 20)) continue;
      const s = gridScore(full, img.width, img.height, c); if (s < .3) continue;
      const v = s + pieceRows(img, c) * .5; if (!best || v > best.v) best = { v, c, s };
    }
  }
  if (!best) return null;
  const cell = Math.hypot(best.c[2].x - best.c[3].x, best.c[2].y - best.c[3].y) / 8, r = climb(full, img.width, img.height, best.c, cell);
  return r.score > .5 ? r : null;
}
// 시작 배치라면 양쪽 두 줄에는 무늬(말)가 있고 가운데 네 줄은 비어 있다. -1..1
export function pieceRows(img, corners) {
  const w = warp(img, corners), tex = [];
  for (let k = 0; k < 64; k++) { let s = 0, s2 = 0, n = 0; for (let y = 5; y < 19; y += 2) for (let x = 5; x < 19; x += 2) { const o = (((k >> 3) * CELL + y) * SIZE + (k % 8) * CELL + x) * 3, v = (w[o] + w[o + 1] + w[o + 2]) / 3; s += v; s2 += v * v; n++; } tex.push(Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)) > 12 ? 1 : 0); }
  const rate = (f) => { const c = tex.filter((_, k) => f(k)); return c.reduce((a, b) => a + b, 0) / c.length; };
  const mid = k => (k >> 3) > 1 && (k >> 3) < 6, side = k => k % 8 > 1 && k % 8 < 6;
  return Math.max(rate(k => !mid(k)) - rate(mid), rate(k => !side(k)) - rate(side));
}

