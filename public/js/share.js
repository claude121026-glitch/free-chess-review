// "Share my report": turns the biggest leak into a picture the player can post. It is drawn on their device and holds no names.
import { count } from './count.js';
import { button, el } from './dom.js';

const SITE = 'free-chess-review.pages.dev';
const SIZE = 1080, PER_RANK = 12, PAD = 72;
const INK = { field: '#1c5682', soft: '#cfe1ee', light: '#e8edef', dark: '#6595b8', mark: '#f6cf46', onMark: '#1d1a0c' };

/** How each leak sounds in the player's own words, and the piece that stands for it. */
const SAID = {
  hung: ['I keep leaving pieces to be taken.', 'n'], mate: ['I keep allowing checkmate.', 'k'], tactic: ['I keep walking into tactics.', 'n'],
  missed: ['I keep missing winning moves.', 'q'], opening: ['I keep going wrong in the opening.', 'p'],
  endgame: ['I keep slipping in the endgame.', 'k'], other: ['I keep losing my way in the middlegame.', 'b'],
};
const times = n => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;

/** What the picture says. `phases` is byPhase().all; `newest` is false when some newer games aren't in the report yet. */
export function cardFor(report, phases, { speed = '', newest = true } = {}) {
  const { leak, games } = report, kind = speed ? `${speed} ` : '';
  const scope = newest ? `My last ${games} ${kind}chess games` : `${games} of my recent ${kind}chess games`;
  const accuracy = phases.filter(p => p.me != null).map(p => ({ label: p.id[0].toUpperCase() + p.id.slice(1), value: String(Math.round(p.me)) }));
  if (!leak) {
    return { scope, accuracy, piece: 'k', headline: `No big mistakes in ${games} games.`, rows: [{ label: 'Won', n: report.won }, { label: 'Lost', n: report.lost }],
      text: `No big mistakes in ${newest ? 'my last ' : ''}${games} ${kind}chess games. What would yours show?` };
  }
  const [headline, piece] = SAID[leak.id];
  return { scope, accuracy, piece, headline: leak.me > 2 ? headline : headline.replace('I keep', 'My weak spot:'), rows: [{ label: 'Me', n: leak.me }, { label: 'My opponents', n: leak.them }],
    text: `${leak.me > 2 ? headline : headline.replace('I keep', 'My weak spot:')} ${times(leak.me)[0].toUpperCase()}${times(leak.me).slice(1)} in ${newest ? 'my last ' : ''}${games} ${kind}chess games. My opponents: ${leak.them ? times(leak.them) : 'never'}.\n\nWhat costs you games?` };
}

/** How many times one piece stands for, so the longer row fits on a rank. */
export const stepFor = most => [1, 2, 5, 10, 20, 25, 50, 100].find(s => most / s <= PER_RANK) ?? Math.ceil(most / PER_RANK);

/* ---------- The picture ---------- */

let sprite;
async function pieceImage(id) {
  sprite ??= fetch(new URL('../vendor/pieces.svg', import.meta.url)).then(r => r.text()).then(t => new DOMParser().parseFromString(t, 'image/svg+xml'));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 40 40">${new XMLSerializer().serializeToString((await sprite).getElementById(id))}</svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  await img.decode();
  return img;
}

function wrap(c, text, width) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (c.measureText(next).width <= width || !lines.at(-1)) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  return lines;
}

export async function drawCard(card) {
  const [mine, theirs] = await Promise.all([pieceImage('w' + card.piece), pieceImage('b' + card.piece), document.fonts.load('750 90px "Hanken Grotesk"')]);
  const canvas = el('canvas', { width: SIZE, height: SIZE }), c = canvas.getContext('2d');
  const font = (weight, px) => { c.font = `${weight} ${px}px "Hanken Grotesk", "Segoe UI", sans-serif`; };
  const text = (t, x, y, color, align = 'left') => { c.fillStyle = color; c.textAlign = align; c.fillText(t, x, y); };
  c.fillStyle = INK.field;
  c.fillRect(0, 0, SIZE, SIZE);

  font(550, 36);
  text(card.scope, PAD, 108, INK.soft);
  let px = 112, lines;
  do { font(750, px -= 4); c.letterSpacing = `${-px / 40}px`; lines = wrap(c, card.headline, SIZE - 2 * PAD); } while (lines.length > 2);
  lines.forEach((l, i) => text(l, PAD, 118 + px * 1.04 * (i + 1), '#fff'));
  c.letterSpacing = '0px';

  // Two ranks of a board: a piece for every time it happened.
  const sq = SIZE / PER_RANK, top = 482, step = stepFor(Math.max(...card.rows.map(r => r.n)));
  card.rows.forEach((r, rank) => {
    for (let f = 0; f < PER_RANK; f++) {
      c.fillStyle = (rank + f) % 2 ? INK.dark : INK.light;
      c.fillRect(f * sq, top + rank * sq, sq, sq);
    }
    for (let f = 0; f < Math.max(r.n ? 1 : 0, Math.round(r.n / step)); f++) c.drawImage(rank ? theirs : mine, f * sq + 4, top + rank * sq + 4, sq - 8, sq - 8);
    const y = rank ? top + 2 * sq + 62 : top - 26;
    font(650, 42);
    text(r.label, PAD, y, '#fff');
    const at = PAD + c.measureText(r.label).width + 18;
    font(750, 58);
    text(String(r.n), at, y + 4, rank ? '#fff' : INK.mark);
  });
  if (step > 1) { font(450, 28); text(`One piece is ${step} times`, SIZE - PAD, top + 2 * sq + 58, INK.soft, 'right'); }

  let x = PAD;
  for (const a of card.accuracy) {
    font(750, 68);
    text(a.value, x, 850, '#fff');
    x += c.measureText(a.value).width + 14;
    font(450, 30);
    text(a.label, x, 850, INK.soft);
    x += c.measureText(a.label).width + 56;
  }
  if (card.accuracy.length) { font(450, 26); text('Accuracy out of 100, by part of the game', PAD, 896, INK.soft); }
  font(450, 18);
  text('Pieces: Cburnett, CC BY-SA', SIZE - PAD, 896, INK.soft, 'right');

  c.fillStyle = INK.mark;
  c.fillRect(0, 940, SIZE, SIZE - 940);
  font(750, 46);
  text('Rook and Regret', PAD, 998, INK.onMark);
  font(700, 32);
  text(SITE, SIZE - PAD, 998, INK.onMark, 'right');
  font(550, 30);
  text('Find out what costs you games. Free, no sign-up.', PAD, 1044, INK.onMark);
  return new Promise((done, fail) => canvas.toBlob(b => b ? done(b) : fail(new Error('no picture')), 'image/png'));
}

/* ---------- The dialog ---------- */

export async function shareReport(card) {
  const status = el('p', { role: 'status', textContent: 'Drawing your picture…' });
  const box = el('dialog', { className: 'share' });
  const heading = el('h2', { id: 'share-title', textContent: 'Share my report' });
  box.setAttribute('aria-labelledby', heading.id);
  const body = el('div', { className: 'share-body' }), close = () => box.close();
  box.append(el('div', { className: 'row title-row' }, heading, button('Close', close, 'link')), body, status);
  box.onclick = e => { if (e.target === box) close(); }; // outside the box
  document.body.append(box);
  addEventListener('popstate', close);
  let url;
  box.onclose = () => { removeEventListener('popstate', close); if (url) URL.revokeObjectURL(url); box.remove(); };
  box.showModal();

  let blob;
  try { blob = await drawCard(card); } catch { return status.textContent = "The picture couldn't be drawn. Reload the page and try again."; }
  if (!box.open) return;
  url = URL.createObjectURL(blob);
  const file = new File([blob], 'my-chess-report.png', { type: 'image/png' }), full = `${card.text} https://${SITE}`;
  let counted = false;
  const shared = message => { status.textContent = message; if (!counted) count('share'); counted = true; };

  // A phone's share sheet has the apps people post from. On a computer, copying is the quicker way.
  const touch = matchMedia('(pointer: coarse)').matches;
  const send = navigator.canShare?.({ files: [file] }) && button('Share', async () => {
    try { await navigator.share({ files: [file], text: full }); shared(''); }
    catch (e) { if (e.name !== 'AbortError') status.textContent = "Sharing didn't work here. Save the picture instead."; }
  }, touch ? 'primary' : '');
  const copy = window.ClipboardItem && navigator.clipboard?.write && button('Copy picture', async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); shared('Picture copied. Paste it into your post.'); }
    catch { status.textContent = "Copying didn't work here. Save the picture instead."; }
  }, send && touch ? '' : 'primary');
  const save = button('Save picture', () => { el('a', { href: url, download: file.name }).click(); shared('Picture saved.'); }, copy || send && touch ? '' : 'primary');
  const post = el('a', { className: 'button', target: '_blank', rel: 'noopener', textContent: 'Write a post on X',
    href: `https://x.com/intent/post?text=${encodeURIComponent(card.text)}&url=${encodeURIComponent(`https://${SITE}`)}` });
  body.append(el('img', { src: url, width: SIZE, height: SIZE, alt: `${card.scope}. ${card.text.split('\n')[0]}` }),
    el('div', { className: 'row' }, ...(touch ? [send, copy, save, post] : [copy, save, post, send]).filter(Boolean)),
    el('p', { className: 'hint', textContent: "X can't take the picture from here, so copy or save it first and add it to your post. No names are in the picture." }));
  status.textContent = '';
}
