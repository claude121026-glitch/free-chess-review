// A small drag-or-click chessboard.
import { Chess } from '../vendor/chess.js';

const SPRITE = new URL('../vendor/pieces.svg', import.meta.url).href;
const SVG = 'http://www.w3.org/2000/svg';
const FILES = 'abcdefgh';

export function pieceSvg(code) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 40 40');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG, 'use');
  use.setAttribute('href', `${SPRITE}#${code}`);
  svg.append(use);
  return svg;
}

export class Board {
  constructor(root, onMove) {
    this.root = root;
    this.onMove = onMove;
    this.flipped = false;
    this.locked = false; // true: show positions but take no moves
    this.pieces = new Map(); // square -> {el, code}
    this.squares = new Map();
    root.classList.add('board');
    this.grid = root.appendChild(document.createElement('div'));
    this.grid.className = 'squares';
    for (let i = 0; i < 64; i++) this.grid.append(document.createElement('div'));
    this.layer = root.appendChild(document.createElement('div'));
    this.layer.className = 'pieces';
    this.arrows = root.appendChild(document.createElementNS(SVG, 'svg'));
    this.arrows.setAttribute('viewBox', '0 0 8 8');
    this.arrows.classList.add('arrows');
    this.badge = root.appendChild(document.createElement('div'));
    this.badge.className = 'badge on-board';
    this.badge.hidden = true;
    this.paintSquares();
    root.addEventListener('pointerdown', e => this.down(e));
    root.addEventListener('pointermove', e => this.drag(e));
    root.addEventListener('pointerup', e => this.up(e));
    root.addEventListener('pointercancel', () => this.cancelDrag());
  }

  xy(square) {
    const x = FILES.indexOf(square[0]), y = 8 - square[1];
    return this.flipped ? [7 - x, 7 - y] : [x, y];
  }

  paintSquares() {
    [...this.grid.children].forEach((el, i) => {
      const col = i % 8, row = i >> 3;
      const sq = this.flipped ? FILES[7 - col] + (row + 1) : FILES[col] + (8 - row);
      this.squares.set(sq, el);
      el.className = (col + row) % 2 ? 'dark' : 'light';
      el.dataset.rank = col === 0 ? sq[1] : '';
      el.dataset.file = row === 7 ? sq[0] : '';
    });
  }

  place(piece, square) {
    const [x, y] = this.xy(square);
    piece.el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  }

  set({ fen, flipped = false, last = null }) {
    if (flipped !== this.flipped) { this.flipped = flipped; this.paintSquares(); }
    this.closePromotion();
    this.cancelDrag();
    this.select(null);
    if (fen !== this.fen) { this.fen = fen; this.chess = new Chess(fen); }
    this.syncPieces();

    for (const el of this.squares.values()) el.classList.remove('last', 'check');
    last?.forEach(s => this.squares.get(s).classList.add('last'));
    if (this.chess.inCheck()) {
      const king = this.chess.board().flat().find(p => p?.type === 'k' && p.color === this.chess.turn());
      this.squares.get(king.square).classList.add('check');
    }

  }

  /** Shows a move label on a square, or clears it: {square, cls, glyph} | null. */
  setBadge(badge) {
    this.badge.hidden = !badge;
    if (!badge) return;
    const [x, y] = this.xy(badge.square);
    this.badge.dataset.cls = badge.cls;
    this.badge.textContent = badge.glyph;
    this.badge.style.left = `${(x + 1) * 12.5}%`;
    this.badge.style.top = `${y * 12.5}%`;
    this.badge.classList.toggle('edge-right', x === 7);
    this.badge.classList.toggle('edge-top', y === 0);
  }

  /** Draws an arrow, {uci, kind: 'best' | 'next'}, or several of one kind; null clears them. */
  setArrow(arrow) {
    const list = [arrow ?? []].flat();
    this.arrows.replaceChildren(...list.map(a => { const p = this.arrow(a.uci); p.dataset.kind = a.kind; return p; }));
    if (list.length) this.arrows.dataset.kind = list[0].kind;
  }

  arrow(uci) {
    const [x1, y1] = this.xy(uci.slice(0, 2)).map(v => v + 0.5);
    const [x2, y2] = this.xy(uci.slice(2, 4)).map(v => v + 0.5);
    const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const p = (along, side) => `${x1 + ux * along - uy * side},${y1 + uy * along + ux * side}`;
    const neck = len - 0.42, poly = document.createElementNS(SVG, 'polygon');
    poly.setAttribute('points', [p(0.25, 0.09), p(neck, 0.09), p(neck, 0.25), p(len - 0.05, 0), p(neck, -0.25), p(neck, -0.09), p(0.25, -0.09)].join(' '));
    return poly;
  }

  syncPieces() {
    const want = new Map(this.chess.board().flat().filter(Boolean).map(p => [p.square, p.color + p.type]));
    const next = new Map(), spare = [];
    for (const [sq, p] of this.pieces) want.get(sq) === p.code ? next.set(sq, p) : spare.push([sq, p]);
    const dist = (a, b) => Math.hypot(a.charCodeAt(0) - b.charCodeAt(0), a[1] - b[1]);
    for (const [sq, code] of want) {
      if (next.has(sq)) continue;
      const options = spare.filter(([, p]) => p.code === code).sort((a, b) => dist(a[0], sq) - dist(b[0], sq));
      let piece;
      if (options.length) {
        piece = options[0][1];
        spare.splice(spare.indexOf(options[0]), 1);
      } else {
        piece = { code, el: document.createElement('div') };
        piece.el.append(pieceSvg(code));
        this.layer.append(piece.el);
      }
      next.set(sq, piece);
    }
    spare.forEach(([, p]) => p.el.remove());
    this.pieces = next;
    for (const [sq, p] of next) this.place(p, sq);
  }

  squareAt(e) {
    const r = this.root.getBoundingClientRect();
    let x = Math.floor((e.clientX - r.left) / r.width * 8), y = Math.floor((e.clientY - r.top) / r.height * 8);
    if (x < 0 || y < 0 || x > 7 || y > 7) return null;
    if (this.flipped) { x = 7 - x; y = 7 - y; }
    return FILES[x] + (8 - y);
  }

  /** Highlights a piece, with its legal moves unless `targets` is false. */
  select(square, targets = true) {
    for (const el of this.squares.values()) el.classList.remove('selected', 'target', 'capture');
    this.selected = square;
    this.targets = square ? this.chess.moves({ square, verbose: true }) : [];
    if (!square) return;
    this.squares.get(square).classList.add('selected');
    if (targets) for (const m of this.targets) this.squares.get(m.to).classList.add('target', ...(m.captured ? ['capture'] : []));
  }

  down(e) {
    if (e.button || this.locked || !this.chess || e.target.closest('.promotion')) return;
    const sq = this.squareAt(e);
    if (!sq) return;
    if (this.selected && this.targets.some(m => m.to === sq)) return this.tryMove(this.selected, sq);
    const piece = this.pieces.get(sq);
    if (piece?.code[0] !== this.chess.turn()) return this.select(null);
    this.select(sq);
    this.root.setPointerCapture(e.pointerId);
    this.dragging = { piece, from: sq, x: e.clientX, y: e.clientY, moved: false };
  }

  drag(e) {
    const d = this.dragging;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.moved = true;
    const r = this.root.getBoundingClientRect(), s = r.width / 8;
    d.piece.el.classList.add('dragging');
    d.piece.el.style.transform = `translate(${e.clientX - r.left - s / 2}px, ${e.clientY - r.top - s / 2}px)`;
  }

  up(e) {
    const d = this.dragging;
    if (!d) return;
    const to = this.squareAt(e);
    this.cancelDrag();
    if (d.moved && to && this.targets.some(m => m.to === to)) this.tryMove(d.from, to);
    else if (d.moved) this.select(null);
  }

  cancelDrag() {
    const d = this.dragging;
    this.dragging = null;
    if (!d) return;
    d.piece.el.classList.remove('dragging');
    this.place(d.piece, d.from);
  }

  tryMove(from, to) {
    const promos = this.targets.filter(m => m.to === to && m.promotion);
    this.select(null);
    if (!promos.length) return this.onMove({ from, to });
    const color = this.chess.turn(), [x, y] = this.xy(to);
    const box = this.promo = document.createElement('div');
    box.className = 'promotion';
    box.style.left = `${x * 12.5}%`;
    box.style[y === 0 ? 'top' : 'bottom'] = '0';
    for (const [p, name] of [['q', 'queen'], ['n', 'knight'], ['r', 'rook'], ['b', 'bishop']]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', `Promote to ${name}`);
      b.append(pieceSvg(color + p));
      b.onclick = () => { this.closePromotion(); this.onMove({ from, to, promotion: p }); };
      box.append(b);
    }
    this.root.append(box);
    box.firstChild.focus();
  }

  closePromotion() { this.promo?.remove(); this.promo = null; }
}
