// 옆에서 비스듬히 찍은 판에서도 둔 수를 찾는다.
// 네 모서리로 카메라 자세를 구하고, 말을 세워진 원기둥으로 그려 "이 수를 두면 화면의 어디가 바뀌는지"를 예측해 실제 변화와 견준다.
// 말이 뒤쪽 칸을 가리는 것까지 예측에 들어가므로 낮은 각도에서도 통한다. DOM 없이 동작한다.
import { homography } from './vision.js';

const TALL = { p: .9, n: 1.15, b: 1.25, r: 1.05, q: 1.5, k: 1.65 }, RB = .31, RT = .2;
export const sqName = i => 'abcdefgh'[i % 8] + (8 - (i >> 3));
export const sqIndex = s => (8 - +s[1]) * 8 + 'abcdefgh'.indexOf(s[0]);

// corners: a8, h8, h1, a1 (작은 화면 좌표). 판 위의 점 (X: a->h, Y: 8->1, Z: 위로, 칸 단위)을 화면으로 보낸다.
export function pose(corners, w, h) {
  const H = homography(corners), o = H(0, 0), cx = w / 2, cy = h / 2;
  // 단위 정사각형 사영변환의 계수를 점 네 개로 되찾는다.
  const A = H(1, 0), B = H(0, 1), C = H(1, 1);
  const dx1 = A.x - C.x, dx2 = B.x - C.x, sx = o.x - A.x + C.x - B.x, dy1 = A.y - C.y, dy2 = B.y - C.y, sy = o.y - A.y + C.y - B.y, den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
  const h1 = [A.x - o.x + g * A.x - cx * g, A.y - o.y + g * A.y - cy * g, g], h2 = [B.x - o.x + k * B.x - cx * k, B.y - o.y + k * B.y - cy * k, k], h3 = [o.x - cx, o.y - cy, 1];
  // 두 축이 직각이고 길이가 같다는 조건에서 초점거리를 구한다. 조건이 약하면 폰 카메라의 흔한 값으로 끌어당긴다.
  const a1 = g * k, b1 = -(h1[0] * h2[0] + h1[1] * h2[1]), a2 = g * g - k * k, b2 = -(h1[0] ** 2 + h1[1] ** 2 - h2[0] ** 2 - h2[1] ** 2);
  const usual = (Math.max(w, h) * .8) ** 2, pull = .02 * (g * g + k * k) ** 2 + 1e-9;
  let f2 = (a1 * b1 + a2 * b2 / 4 + pull * usual) / (a1 * a1 + a2 * a2 / 4 + pull);
  const f = Math.sqrt(Math.max(usual * .4, Math.min(usual * 3, f2)));
  const n1 = [h1[0] / f, h1[1] / f, h1[2]], n2 = [h2[0] / f, h2[1] / f, h2[2]], n3 = [h3[0] / f, h3[1] / f, h3[2]];
  const len = Math.sqrt(Math.hypot(...n1) * Math.hypot(...n2)), r1 = n1.map(v => v / len * 1), r2 = n2.map(v => v / len), t = n3.map(v => v / len * 8);
  let r3 = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
  // 카메라는 판 위에 있다. 위로 갈수록 카메라에 가까워지는 쪽이 위다.
  const eye = -(r3[0] * t[0] + r3[1] * t[1] + r3[2] * t[2]); if (eye < 0) r3 = r3.map(v => -v);
  const cam = [-(r1[0] * t[0] + r1[1] * t[1] + r1[2] * t[2]), -(r2[0] * t[0] + r2[1] * t[1] + r2[2] * t[2]), Math.abs(eye)];
  const P = (X, Y, Z) => { const q = [0, 1, 2].map(i => r1[i] * X + r2[i] * Y + r3[i] * Z + t[i]); return { x: f * q[0] / q[2] + cx, y: f * q[1] / q[2] + cy }; };
  return { P, cam, f, tilt: Math.atan2(cam[2], Math.hypot(cam[0] - 4, cam[1] - 4)) * 180 / Math.PI };
}

function fill(poly, w, h, put) {
  let y0 = Infinity, y1 = -Infinity; for (const p of poly) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  for (let y = Math.max(0, Math.ceil(y0 - .5)); y <= Math.min(h - 1, Math.floor(y1 - .5)); y++) {
    let a = Infinity, b = -Infinity;
    for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], yy = y + .5; if ((p.y <= yy) !== (q.y <= yy)) { const x = p.x + (yy - p.y) / (q.y - p.y) * (q.x - p.x); a = Math.min(a, x); b = Math.max(b, x); } }
    for (let x = Math.max(0, Math.ceil(a - .5)); x <= Math.min(w - 1, Math.floor(b - .5)); x++) put(y * w + x);
  }
}
function hull(pts) {
  pts.sort((a, b) => a.x - b.x || a.y - b.y); const cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x), half = ps => { const s = []; for (const p of ps) { while (s.length > 1 && cr(s[s.length - 2], s[s.length - 1], p) <= 0) s.pop(); s.push(p); } s.pop(); return s; };
  return [...half(pts), ...half([...pts].reverse())];
}
// 이 시점에서 각 칸에 각 말이 차지하는 화면 영역. 처음 쓸 때 만들어 둔다.
export class Scene {
  constructor(corners, w, h, light = false, tall = 1) {
    Object.assign(this, { corners, w, h, tall }, pose(corners, w, h)); this.cache = new Map();
    this.order = Array.from({ length: 64 }, (_, i) => i).sort((a, b) => this.far(b) - this.far(a));
    this.rank = new Uint8Array(64); this.order.forEach((s, i) => { this.rank[s] = i; });
    this.floor = new Uint8Array(w * h); this.cell = new Uint8Array(w * h);
    for (let i = 0; i < 64; i++) { const X = i % 8, Y = i >> 3; fill([[X, Y], [X + 1, Y], [X + 1, Y + 1], [X, Y + 1]].map(([a, b]) => this.P(a, b, 0)), w, h, p => { this.floor[p] = (X + Y) % 2 ? 2 : 1; this.cell[p] = i + 1; }); }
    // 살펴볼 영역: 판과, 그 위로 가장 큰 말이 솟는 곳까지
    const on = new Uint8Array(w * h); for (let p = 0; p < on.length; p++) on[p] = this.floor[p] ? 1 : 0;
    if (!light) for (let i = 0; i < 64; i++) for (const p of this.mask(i, 'k')) on[p] = 1;
    this.roi = []; for (let p = 0; p < on.length; p++) if (on[p]) this.roi.push(p);
    const e = [0, 7, 56, 63].map(i => this.mask(i, 'p').length); this.unit = e.reduce((a, b) => a + b) / 4;
  }
  cellAt(p) { return this.cell[p] - 1; }
  far(i) { return Math.hypot(i % 8 + .5 - this.cam[0], (i >> 3) + .5 - this.cam[1]); }
  mask(i, type) {
    const key = i * 8 + 'pnbrqk'.indexOf(type); let m = this.cache.get(key); if (m) return m;
    const X = i % 8 + .5, Y = (i >> 3) + .5, pts = [];
    for (let k = 0; k < 12; k++) { const c = Math.cos(k * Math.PI / 6), s = Math.sin(k * Math.PI / 6); pts.push(this.P(X + RB * c, Y + RB * s, 0), this.P(X + RT * c, Y + RT * s, TALL[type] * this.tall)); }
    m = []; fill(hull(pts), this.w, this.h, p => m.push(p)); this.cache.set(key, m = Int32Array.from(m)); return m;
  }
  // pos: 64칸 배열, 빈칸 null 또는 {type, color}. 화소마다 1 밝은 칸 2 어두운 칸 3 흰말 4 검은말, id는 어느 칸의 말인지
  label(pos) {
    const c = this.floor.slice(), id = new Uint8Array(this.w * this.h);
    for (const i of this.order) { const p = pos[i]; if (p) { const v = p.color === 'w' ? 3 : 4; for (const q of this.mask(i, p.type)) { c[q] = v; id[q] = i + 1; } } }
    return { c, id };
  }
}
export const position = game => game.board().flat().map(p => p && { type: p.type, color: p.color });

const med = a => { a.sort((x, y) => x - y); return a[a.length >> 1] ?? 0; };
// 기준 화면과 지금 화면의 화소별 변화 0..1. 전체 밝기 변화는 없앤다. now가 다른 시점이면 warpTo로 먼저 기준 시점에 맞춘다.
export function change(sc, ref, now) {
  const o = new Float32Array(sc.w * sc.h), adj = [0, 1, 2].map(k => {
    const q = [], s = []; for (let i = 0; i < sc.roi.length; i += 7) { const p = sc.roi[i] * 4 + k; if (ref[p] > 30) q.push(now[p] / ref[p]); }
    const gain = q.length > 100 ? Math.max(.5, Math.min(2, med(q))) : 1; for (let i = 0; i < sc.roi.length; i += 7) { const p = sc.roi[i] * 4 + k; s.push(now[p] - gain * ref[p]); } return [gain, med(s)];
  });
  let sum = 0;
  // 한 화소쯤 밀린 것은 변화가 아니다: 기준 화면의 둘레 화소 중 가장 비슷한 것과 비교한다.
  const near = [0, 1, -1, sc.w, -sc.w, sc.w + 1, sc.w - 1, 1 - sc.w, -1 - sc.w], [[g0, s0], [g1, s1], [g2, s2]] = adj, tone = Math.max(1, (g0 + g1 + g2) / 3);
  for (const p of sc.roi) {
    const q = p * 4, r = now[q] - s0, g = now[q + 1] - s1, b = now[q + 2] - s2; let m = 999;
    for (const k of near) { const t = (p + k) * 4; if (t < 0 || t >= ref.length) continue; const d = Math.abs(r - g0 * ref[t]) + Math.abs(g - g1 * ref[t + 1]) + Math.abs(b - g2 * ref[t + 2]); if (d < m) { m = d; if (d < 30) break; } }
    o[p] = Math.max(0, Math.min(1, (m / 3 / tone - 7) / 15));
  }
  // 얇은 윤곽선만 바뀐 것(작은 흔들림)은 주변 평균을 내면 사라진다.
  const b = new Float32Array(o.length); for (const p of sc.roi) { const x = p % sc.w, y = (p / sc.w) | 0; if (x < 1 || y < 1 || x > sc.w - 2 || y > sc.h - 2) continue; let t = 0; for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) t += o[p + a * sc.w + c]; b[p] = Math.max(0, Math.min(1, (t / 9 - .25) / .5)); sum += b[p]; }
  return { o: b, sum, area: sum / sc.unit };
}
export function warpTo(now, w, h, from, to) {
  // to(기준 시점)의 화소를 from(지금 시점)에서 가져온다. 판 평면 기준이라 작은 움직임에만 쓴다.
  const F = homography(from), out = new Uint8ClampedArray(now.length), inv = inverse(to);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const u = inv(x + .5, y + .5), p = F(u.x, u.y), X = p.x | 0, Y = p.y | 0, q = (y * w + x) * 4; if (X >= 0 && Y >= 0 && X < w && Y < h) { const s = (Y * w + X) * 4; out[q] = now[s]; out[q + 1] = now[s + 1]; out[q + 2] = now[s + 2]; } out[q + 3] = 255; }
  return out;
}
function inverse(c) {
  const H = homography(c), o = H(0, 0), A = H(1, 0), B = H(0, 1), C = H(1, 1), dx1 = A.x - C.x, dx2 = B.x - C.x, sx = o.x - A.x + C.x - B.x, dy1 = A.y - C.y, dy2 = B.y - C.y, sy = o.y - A.y + C.y - B.y, den = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
  const m = [A.x - o.x + g * A.x, B.x - o.x + k * B.x, o.x, A.y - o.y + g * A.y, B.y - o.y + k * B.y, o.y, g, k, 1];
  const [a, b, c2, d, e, f, g2, h, i] = m, r = [e * i - f * h, c2 * h - b * i, b * f - c2 * e, f * g2 - d * i, a * i - c2 * g2, c2 * d - a * f, d * h - e * g2, b * g2 - a * h, a * e - b * d];
  return (x, y) => { const z = r[6] * x + r[7] * y + r[8]; return { x: (r[0] * x + r[1] * y + r[2]) / z, y: (r[3] * x + r[4] * y + r[5]) / z }; };
}
// 지금 국면의 그림에서 밝은 칸, 어두운 칸, 흰말, 검은말의 색을 배운다.
export function palette(sc, img, L) {
  const s = [0, 1, 2, 3, 4].map(() => [[], [], []]);
  for (let i = 0; i < sc.roi.length; i += 2) { const p = sc.roi[i], v = L.c[p]; if (v) for (let k = 0; k < 3; k++) s[v][k].push(img[p * 4 + k]); }
  return s.map(a => a.map(med));
}
const gap = (img, p, c) => Math.min(70, (Math.abs(img[p * 4] - c[0]) + Math.abs(img[p * 4 + 1] - c[1]) + Math.abs(img[p * 4 + 2] - c[2])) / 3);

// 예측한 변화와 실제 변화가 얼마나 겹치는지(0..1), 그리고 색이 새 국면과 더 맞는지를 합친다.
function compare(sc, L0, pos, ch, now, pal) {
  const L1 = sc.label(pos); let want = 0, hit = 0, maybe = 0, llr = 0, n = 0;
  for (const p of sc.roi) {
    const a = L0.c[p], b = L1.c[p]; if (a === b) { if (L0.id[p] !== L1.id[p]) maybe += ch.o[p]; continue; }
    want++; hit += ch.o[p]; if (a && b) { llr += gap(now, p, pal[a]) - gap(now, p, pal[b]); n++; }
  }
  if (want < sc.unit * .2) return 0;
  const recall = hit / want, precision = hit / Math.max(1e-6, ch.sum - maybe), F = 2 * recall * precision / (recall + precision + 1e-6);
  return F + Math.max(-.25, Math.min(.25, (n ? llr / n : 0) / 80));
}
// 옮겨 간 칸에 말이 실제로 나타난 것이 보이는지. 앞의 말에 가려 안 보이는 칸은 근거가 없다.
function shown(sc, L0, pos, t, ch) {
  let all = 0, seen = 0, hit = 0; const L1 = sc.label(pos); for (const p of sc.mask(t, pos[t].type)) { all++; if (L1.id[p] === t + 1 && L0.c[p] !== L1.c[p]) { seen++; hit += ch.o[p]; } }
  return seen > all * .25 && hit > seen * .5;
}
const put = (pos, from, to, piece) => { const q = pos.slice(); q[from] = null; if (to !== null) q[to] = piece ?? pos[from]; return q; };

// 결과 kind: same 그대로, move 합법수, illegal 둘 수 없는 수(from, to), lift 말이 들린 상태(from), blocked 가려짐, unsure 애매함
export function read(sc, game, ch, now, pal, banned = new Set()) {
  if (ch.area < .22) return { kind: 'same' };
  if (ch.area > 9) return { kind: 'blocked' };
  const pos = position(game), L0 = sc.label(pos), legal = game.moves({ verbose: true }).filter(m => !m.promotion || m.promotion === 'q'), test = q => compare(sc, L0, q, ch, now, pal);
  const after = m => { game.move(m.san); const q = position(game); game.undo(); return q; };
  const one = legal.filter(m => !banned.has(m.san)).map(m => ({ kind: 'move', moves: [m.san], s: test(after(m)) })).sort((a, b) => b.s - a.s);
  const best = one[0], next = one[1]?.s ?? 0, sure = best && (best.s > .5 && best.s - next > .07 || best.s > .36 && best.s - next > .12);
  if (sure && best.s > .75 && best.s - next > .15) return best;
  // 말이 사라진 것처럼 보이는 칸부터 추려서, 규칙에 어긋난 이동과 들린 말을 찾는다.
  const gone = pos.map((p, i) => p && { i, s: test(put(pos, i, null)) }).filter(Boolean).sort((a, b) => b.s - a.s), ok = new Set(legal.map(m => m.from + m.to));
  let bad = null;
  for (const g of gone.slice(0, 6)) for (let t = 0; t < 64; t++) { if (t === g.i || ok.has(sqName(g.i) + sqName(t))) continue; if (pos[t]?.color === pos[g.i].color || !shown(sc, L0, put(pos, g.i, t), t, ch)) continue; const s = test(put(pos, g.i, t)); if (!bad || s > bad.s) bad = { kind: 'illegal', from: sqName(g.i), to: sqName(t), s }; }
  const lift = gone[0] && { kind: 'lift', from: sqName(gone[0].i), s: gone[0].s }, top = Math.max(best?.s ?? 0, bad?.s ?? 0);
  // 많이 바뀌었으면 말 하나의 일이 아니다.
  if (ch.area > 3.5) bad = null;
  if (ch.area < 2.5 && lift && lift.s > .5 && lift.s > (best?.s ?? 0) + (pos[gone[0].i].color === game.turn() ? .03 : .2) && lift.s > (bad?.s ?? 0) - .05) return lift;
  if (bad && bad.s > .6 && bad.s > (best?.s ?? 0) + .1) return bad;
  if (sure && best.s > (bad?.s ?? 0) - .05) return best;
  // 읽기 전에 상대까지 둔 경우
  const two = [];
  if (ch.area > 1) for (const { moves: [san] } of one.slice(0, 14)) { game.move(san); for (const m of game.moves({ verbose: true })) if (!m.promotion || m.promotion === 'q') two.push({ kind: 'move', moves: [san, m.san], s: test(after(m)) }); game.undo(); }
  two.sort((a, b) => b.s - a.s);
  if (two[0]?.s > .62 && two[0].s > top + .1 && two[0].s - (two[1]?.s ?? 0) > .07) return two[0];
  return { kind: ch.area > 5 ? 'blocked' : 'unsure', candidates: one.slice(0, 10).map(x => x.moves[0]), s: top, next };
}
// 시점이 바뀌어 기준 화면을 쓸 수 없을 때, 지금 그림이 이 국면과 맞는 정도(0..1: 배운 색으로 설명되는 화소의 비율)
export function agree(sc, img, pos) {
  const L = sc.label(pos), pal = palette(sc, img, L); let good = 0, n = 0;
  for (const p of sc.roi) { const v = L.c[p]; if (!v) continue; n++; const g = [1, 2, 3, 4].map(k => gap(img, p, pal[k])), m = Math.min(...g); if (g[v - 1] <= m + 6) good++; }
  // 흰말이 검은말보다 밝지 않으면 방향이 거꾸로다.
  const sum = c => c[0] + c[1] + c[2];
  return { score: good / n, upright: sum(pal[3]) - sum(pal[4]), pal, L };
}

// 폰이 조금 밀린 만큼(화소) 되돌릴 값. 변화가 가장 적어지는 평행이동을 찾는다.
export function nudge(sc, ref, now, from = [0, 0], reach = 8) {
  const { w, h } = sc, pts = sc.roi.filter((_, i) => i % 23 === 0), cost = (dx, dy) => {
    let t = 0, n = 0; for (const p of pts) { const x = p % w + dx, y = ((p / w) | 0) + dy; if (x < 0 || y < 0 || x >= w || y >= h) continue; const q = (y * w + x) * 4, r = p * 4; t += Math.min(40, Math.abs(now[q] + now[q + 1] + now[q + 2] - ref[r] - ref[r + 1] - ref[r + 2]) / 3); n++; } return n > pts.length * .8 ? t / n : 99;
  };
  let best = from, b = cost(...from); const zero = b, [fx, fy] = from;
  for (let y = -reach; y <= reach; y += 2) for (let x = -reach; x <= reach; x += 2) { const c = cost(fx + x, fy + y); if (c < b) { b = c; best = [fx + x, fy + y]; } }
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].map(([a, c]) => [best[0] + a, best[1] + c])) { const c = cost(x, y); if (c < b) { b = c; best = [x, y]; } }
  return b < zero * .85 ? best : from;
}
// 두 화면 사이에 눈에 띄게 달라진 화소의 비율. 움직이는 손을 알아채는 데 쓴다.
export function motion(sc, a, b) { let n = 0, k = 0; for (let i = 0; i < sc.roi.length; i += 5) { const p = sc.roi[i] * 4; n++; if (Math.abs(a[p] + a[p + 1] + a[p + 2] - b[p] - b[p + 1] - b[p + 2]) > 75) k++; } return k / n; }
export function slide(now, w, h, [dx, dy]) {
  if (!dx && !dy) return now; const o = new Uint8ClampedArray(now.length);
  for (let y = 0; y < h; y++) { const Y = Math.max(0, Math.min(h - 1, y + dy)); for (let x = 0; x < w; x++) { const q = (Y * w + Math.max(0, Math.min(w - 1, x + dx))) * 4, p = (y * w + x) * 4; o[p] = now[q]; o[p + 1] = now[q + 1]; o[p + 2] = now[q + 2]; o[p + 3] = 255; } }
  return o;
}
// 새 시점에서 판을 찾은 뒤, 네 방향 가운데 이 국면과 가장 잘 맞는 것을 고른다. corners는 시계방향.
export function orient(corners, img, pos, tall = 1) {
  const look = c => { const sc = new Scene(c, img.width, img.height, true, tall), a = agree(sc, img.data, pos); return { corners: c, sc, ...a, v: a.score + Math.max(-.3, Math.min(.3, a.upright / 600)) }; };
  const turned = c => [0, 1, 2, 3].map(n => look([0, 1, 2, 3].map(i => c[(i + n) % 4])));
  let all = turned(corners).sort((a, b) => b.v - a.v); const lead = all[0].v - all[1].v;
  // 가장자리 줄이 말에 가려지면 한 칸 밀려 찾기도 한다. 잘 안 맞으면 한 칸씩 옮겨 본다.
  if (all[0].score < .8) {
    const H = homography(corners);
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const c = [[0, 0], [8, 0], [8, 8], [0, 8]].map(([u, v]) => H((u + a) / 8, (v + b) / 8)); if (c.every(p => p.x > -img.width * .1 && p.y > -img.height * .1 && p.x < img.width * 1.1 && p.y < img.height * 1.1)) all.push(...turned(c).map(o => ({ ...o, v: o.v - .04 }))); }
    all.sort((a, b) => b.v - a.v);
  }
  return { ...all[0], lead, sc: new Scene(all[0].corners, img.width, img.height, false, tall) };
}
// 체스 세트마다 말의 키가 다르다. 아는 국면의 화면에 가장 잘 맞는 키를 고른다.
export function measure(corners, img, pos) {
  const all = [.4, .55, .7, .85, 1, 1.15, 1.3].map(tall => ({ tall, s: agree(new Scene(corners, img.width, img.height, true, tall), img.data, pos).score + (tall === 1 ? .003 : 0) })).sort((a, b) => b.s - a.s);
  return all[0].tall;
}
// 국면과 달라 보이는 칸들. 말이 있어야 할 자리가 빈칸이나 다른 색으로 보이거나, 빈칸이어야 할 자리에 말이 보인다.
export function wrong(sc, img, pos, a = agree(sc, img, pos)) {
  const n = new Float32Array(64), ok = new Float32Array(64), whole = new Float32Array(64), { L, pal } = a;
  for (let i = 0; i < 64; i++) if (pos[i]) whole[i] = sc.mask(i, pos[i].type).length;
  for (const p of sc.roi) {
    let i = L.id[p] - 1; const v = L.c[p]; if (!v) continue;
    if (i < 0) { const q = sc.cellAt(p); if (q < 0) continue; i = q; if (pos[i]) continue; }
    const mine = gap(img, p, pal[v]), rest = Math.min(...(v > 2 ? [sc.floor[p] || 7 - v, 7 - v] : [3, 4]).map(k => gap(img, p, pal[k]))); n[i]++; if (mine <= rest + 4) ok[i]++;
  }
  const out = []; for (let i = 0; i < 64; i++) if (n[i] >= (whole[i] || sc.unit) * .3 && ok[i] < n[i] * (pos[i] ? .4 : .5)) out.push(sqName(i));
  return out;
}
