// 옆 시점 시험에 쓸 화면들을 만든다: node test/side.mjs 폴더
import fs from 'fs'; import { execFileSync } from 'child_process'; import { Chess } from '../docs/vendor/chess.js'; import { render, VIEWS } from './board3d.mjs';
const dir = process.argv[2], jit = Array.from({ length: 64 }, () => [(Math.random() - .5) * .15, (Math.random() - .5) * .15]), shots = {};
const save = (n, fen, view, o = {}) => { const r = render(fen, VIEWS[view], { jit, ...o }); execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${r.width}x${r.height}`, '-i', '-', `${dir}/${n}.png`], { input: Buffer.from(r.data) }); };
const S = new Chess().fen(); save('front', S, '정면'); save('side', S, '옆'); save('bad', 'rnbqkbnr/pppppppp/8/8/8/3P4/PPPP1PPP/RNBQKBNR w', '옆');
const g = new Chess(); for (const m of ['f3', 'e5', 'g4']) { g.move(m); save(m, g.fen(), '옆'); }
g.undo(); save('back', g.fen(), '옆'); for (const m of ['Nc3', 'Nf6']) { g.move(m); save(m, g.fen(), '옆'); } save('other', g.fen(), '옆반대'); g.move('e4'); save('e4', g.fen(), '옆반대');
