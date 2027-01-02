// Stockfish 워커를 한 번에 한 국면씩 돌린다.
export class Engine {
  constructor() {
    this.w = new Worker('vendor/stockfish-19-lite-single.js');
    this.chain = this.ask('uci', 'uciok').then(() => { this.w.postMessage('setoption name MultiPV value 3'); });
    this.w.onerror = e => { this.error = e.message || 'engine'; };
  }
  ask(cmd, until, onLine) {
    return new Promise((ok, no) => {
      const t = setTimeout(() => { this.w.removeEventListener('message', f); no(new Error('엔진 응답 없음')); }, 20000);
      const f = e => {
        const l = String(e.data); onLine?.(l);
        if (l.startsWith(until)) { clearTimeout(t); this.w.removeEventListener('message', f); ok(); }
      };
      this.w.addEventListener('message', f); this.w.postMessage(cmd);
    });
  }
  // 상대 역할로 한 수를 고른다. 실력을 낮췄다가 분석용으로 되돌린다.
  play(fen, { skill, depth }) {
    const run = this.chain.then(async () => {
      let best = ''; this.w.postMessage('setoption name Skill Level value ' + skill); this.w.postMessage('position fen ' + fen);
      try { await this.ask('go depth ' + depth, 'bestmove', l => { if (l.startsWith('bestmove')) best = l.split(' ')[1]; }); }
      finally { this.w.postMessage('setoption name Skill Level value 20'); }
      return best;
    });
    this.chain = run.catch(() => {});
    return run;
  }
  // [{score, mate, pv:[uci]}] 점수는 둘 차례인 쪽 기준 센티폰
  analyse(fen, ms = 400) {
    const run = this.chain.then(async () => {
      const lines = [];
      this.w.postMessage('position fen ' + fen);
      await this.ask('go movetime ' + ms, 'bestmove', l => {
        const m = l.match(/ multipv (\d+) score (cp|mate) (-?\d+)(.*?) pv (.+)/);
        if (!m || /bound/.test(m[4])) return;
        const v = +m[3], mate = m[2] === 'mate' ? v : null;
        lines[m[1] - 1] = { score: mate === null ? v : Math.sign(v) * (10000 - Math.abs(v)), mate, pv: m[5].trim().split(' ') };
      });
      return lines.filter(Boolean);
    });
    this.chain = run.catch(() => {});
    return run;
  }
}
