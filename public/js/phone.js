// The site as an app on the phone's home screen: the hint that offers it, and games that arrive through the Share button.
import { button, el, store } from './dom.js';

/** Opened from the home screen, without the browser around it? */
export const inApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** What was sent with the Share button: {kind, id} for a Chess.com game, {lichess}, {pgn}, or null if there is no game in it. */
export function sharedGame(text) {
  // Chess.com writes these as /game/live/5, /live/game/5 and /game/5 (a live game), some with /analysis or a language in front.
  const [, before, after, id] = text.match(/\bchess\.com(?:\/[a-z]{2}(?:-[A-Za-z]+)?)?(?:\/analysis)?(?:\/(live|daily))?\/game(?:\/(live|daily))?\/(\d+)(?!\w)/) ?? [];
  if (id) return { kind: before ?? after ?? 'live', id: +id };
  // A game on Lichess has 8 characters, or 12 in the player's own link.
  const lichess = text.match(/\blichess\.org\/(?=\w*[\dA-Z])(\w{8})(?:\w{4})?(?![\w-])/)?.[1];
  if (lichess) return { lichess };
  return /(^|\s)1\.\s*[a-hNKO]/.test(text) ? { pgn: text.slice(Math.max(0, text.search(/\[\w+ "|(?:^|\s)1\.\s*[a-hNKO]/))).trim() } : null;
}

/* ---------- The hint ---------- */

let ask = null; // Android's own install question, kept until the player presses the button
const phone = () => matchMedia('(pointer: coarse)').matches, apple = () => 'standalone' in navigator;

/** Offers the app where it can be installed: on phones, once a game of a connected account has been analysed, until it is turned down. */
export function offerApp() {
  const show = phone() && !inApp() && (ask || apple()) && !store.get('app-hint-off', false) && store.get('accounts', []).length && store.get('reviews', []).length;
  for (const box of document.querySelectorAll('.get-app')) {
    box.hidden = !show;
    if (!show) continue;
    const off = () => { store.set('app-hint-off', true); offerApp(); };
    const add = async () => {
      const question = ask;
      ask = null; // it can be asked only once
      question.prompt();
      if ((await question.userChoice).outcome === 'accepted') store.set('app-hint-off', true);
      offerApp();
    };
    box.replaceChildren(
      el('p', {}, el('b', { textContent: 'Put this on your home screen.' }), ' It opens on your newest game and analyses it straight away.'),
      ask ? '' : el('p', { textContent: "Tap your browser's Share button, then “Add to Home Screen”. Connect your username once more in the app." }),
      el('div', { className: 'row' }, ask && button('Add to home screen', add, 'primary'), button(ask ? 'Not now' : 'Hide this', off)));
  }
}

export function initPhone() {
  window.addEventListener('beforeinstallprompt', e => {
    if (!phone()) return; // on a computer the browser's own button is enough
    e.preventDefault();
    ask = e;
    offerApp();
  });
  window.addEventListener('appinstalled', () => { store.set('app-hint-off', true); ask = null; offerApp(); });
  offerApp();
}
