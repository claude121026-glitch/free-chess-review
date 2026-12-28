// Stockfish in Web Workers. `EnginePool` reviews many positions in parallel;
// `LiveEngine` keeps thinking about whichever position is on the board.
const URL_ = new URL('../vendor/stockfish-19-lite-single.js', import.meta.url);

export class Engine {
  constructor() {
    this.worker = new Worker(URL_);
    this.waiters = [];
    this.worker.onmessage = e => {
      for (const line of String(e.data).split('\n')) this.onLine(line.trim());
    };
    this.failed = new Promise((_, rej) => {
      this.fail = rej;
      this.worker.onerror = e => rej(new Error('Stockfish could not start: ' + (e.message || 'the engine file did not load')));
    });
    this.failed.catch(() => {});
    this.ready = this.boot();
    this.ready.catch(() => {});
  }
  async boot() {
    this.send('uci');
    await this.until('uciok');
    this.send('setoption name Hash value 32');
    this.send('isready');
    await this.until('readyok');
  }
  send(cmd) { this.worker.postMessage(cmd); }
  until(word) {
    return Promise.race([this.failed, new Promise(res => this.waiters.push({ word, res }))]);
  }
  onLine(line) {
    if (line.startsWith('info ') && line.includes(' pv ')) this.onInfo?.(line);
    this.waiters = this.waiters.filter(w => line.startsWith(w.word) ? (w.res(line), false) : true);
  }
  /** Runs one search. Resolves with {depth, lines} in White's point of view. */
  async search(fen, { go, multipv = 2, onUpdate }) {
    await this.ready;
    const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
    const lines = [];
    let depth = 0;
    this.onInfo = text => {
      if (/ (lower|upper)bound /.test(text)) return;
      const n = +(text.match(/ multipv (\d+)/)?.[1] ?? 1);
      const [, kind, val] = text.match(/ score (cp|mate) (-?\d+)/) ?? [];
      if (!kind) return;
      depth = +text.match(/ depth (\d+)/)[1];
      lines[n - 1] = { [kind]: sign * +val, pv: text.split(' pv ')[1].split(' ').slice(0, 12), depth };
      onUpdate?.({ depth, lines: lines.filter(Boolean) });
    };
    this.send(`setoption name MultiPV value ${multipv}`);
    this.send(`position fen ${fen}`);
    this.send(`go ${go}`);
    await this.until('bestmove');
    this.onInfo = null;
    return { depth, lines: lines.filter(Boolean) };
  }
  /** Searches under way fail, so nobody waits for an engine that is gone. */
  quit() {
    this.worker.terminate();
    this.fail(new Error('Stockfish was stopped.'));
  }
}

export class EnginePool {
  constructor(size) {
    this.engines = Array.from({ length: size }, () => new Engine());
  }
  /** Searches groups of jobs ({fen, go}), each group on one engine; onDone(job, result) per job. */
  async run(groups, onDone) {
    const queue = [...groups];
    await Promise.all(this.engines.map(async eng => {
      while (queue.length && !this.closed) {
        for (const job of queue.shift()) {
          const result = await eng.search(job.fen, { go: job.go, multipv: 1 });
          if (this.closed) return;
          onDone(job, result);
        }
      }
    }));
  }
  quit() {
    this.closed = true;
    this.engines.forEach(e => e.quit());
  }
}

export class LiveEngine {
  async analyze(fen, onUpdate, { maxDepth = 22, multipv = 3 } = {}) {
    const token = this.token = {};
    this.engine ??= new Engine();
    if (this.busy) { this.engine.send('stop'); await this.busy; }
    if (this.token !== token) return;
    this.busy = this.engine.search(fen, {
      go: `depth ${maxDepth}`, multipv,
      onUpdate: r => { if (this.token === token) onUpdate(r); },
    });
    await this.busy;
    if (this.token === token) this.busy = null;
  }
  stop() {
    this.token = null;
    if (this.busy) this.engine.send('stop');
  }
}
