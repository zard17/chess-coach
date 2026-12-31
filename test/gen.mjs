import {Chess} from '../docs/vendor/chess.js'; import fs from 'fs';
// 폰, 나이트, 캡처, 캐슬링, 앙파상, 큰 실수를 모두 지나는 짧은 기보
const g=new Chess(),o=[];for(const m of ['e4','e5','Nf3','Nc6','Bc4','Nf6','O-O','Nxe4','d4','exd4','Nxd4','d5','Bb5','Bd7','Nxc6','bxc6','Bd3','f5','Qh5+','g6','Qe2','d4','c4','dxc3']){try{g.move(m)}catch{console.log('stop',m);break}
o.push([g.fen().split(' ')[0],m])}
fs.writeFileSync(new URL('./chess_lines.py',import.meta.url),'LINE='+JSON.stringify(o));console.log(o.length)
