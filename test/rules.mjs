// 규칙 설명과 실수 알림이 실제 국면과 맞는지 확인한다: node test/rules.mjs
import { Chess } from '../docs/vendor/chess.js'; import { whyNot, words, who, danger, mateNow, canGo } from '../docs/rules.js';
let bad = 0; const is = (n, got, want) => { const ok = want instanceof RegExp ? want.test(got) : got === want; if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', n, got); };
const g = new Chess();
is('폰 옆', whyNot(g, 'e2', 'f2'), /우리 편/); is('폰 대각선', whyNot(g, 'e2', 'd3'), /대각선/); is('폰 세 칸', whyNot(g, 'e2', 'e5'), /한 칸씩/); is('폰 두 칸', whyNot(g, 'e2', 'e4'), null);
is('비숍 막힘', whyNot(g, 'c1', 'f4'), /뛰어넘지/); is('룩 대각선', whyNot(g, 'a1', 'c3'), /룩은/); is('차례', whyNot(g, 'e7', 'e5'), /백 차례/);
is('부르기', words(g, g.move('e4') && (g.undo(), g.moves({ verbose: true }).find(m => m.san === 'e4'))), '킹 앞 폰을 앞으로 두 칸 옮기기');
is('나이트', words(g, g.moves({ verbose: true }).find(m => m.san === 'Nf3')), '오른쪽 나이트를 앞으로 두 칸, 왼쪽으로 한 칸 옮기기');
g.move('e4'); is('흑 폰', words(g, g.moves({ verbose: true }).find(m => m.san === 'e5')), '킹 앞 폰을 앞으로 두 칸 옮기기'); is('흑 나이트', who(g, 'g8'), '왼쪽 나이트'); g.move('e5');
is('폰 막힘', whyNot(g, 'e4', 'e5'), /막히면/); is('폰 옆 빈칸', whyNot(g, 'e4', 'd4'), /옆으로 못/); is('폰 뒤', whyNot(g, 'e4', 'e3'), /뒤로/);
const f = new Chess(); for (const m of ['f3', 'e5', 'g4']) f.move(m); is('바로 체크메이트', danger(f)?.kind, 'mate'); is('이길 기회', mateNow(f)?.san, 'Qh4#');
const h = new Chess(); for (const m of ['e4', 'e5', 'Qg4', 'd6', 'Nf3']) h.move(m); is('퀸 공짜', danger(h)?.m.captured, 'q');
const q = new Chess(); q.move('e4'); q.move('e5'); q.move('Nf3'); is('지켜진 폰은 위험 아님', danger(q), null);
const pin = new Chess('4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1'); is('핀', whyNot(pin, 'e2', 'c3'), /킹이 바로/); const ch = new Chess('4r1k1/8/8/8/8/8/8/N3K3 w - - 0 1'); is('체크 중', whyNot(ch, 'a1', 'b3'), /체크예요/); is('킹 위험', whyNot(ch, 'e1', 'e2'), /공격받는/);
is('갈 곳', canGo(g, 'f1').length, 5);
console.log(bad ? 'SOME FAILED' : 'ALL PASS'); process.exit(bad ? 1 : 0);
