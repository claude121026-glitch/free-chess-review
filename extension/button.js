// A small button on game pages. It shows only once Chess.com has written the result under the moves,
// so there is nothing to press while a game is being played.
const box = document.createElement('div');
const root = box.attachShadow({ mode: 'closed' }); // keeps the page's styles out, and these in
root.innerHTML = `
  <style>
    /* !important, so that no rule of the page can move or hide it */
    :host { all: initial !important; position: fixed !important; left: var(--left, 50%) !important; transform: translateX(-50%) !important; bottom: 14px !important; z-index: 900 !important; }
    div { display: flex; align-items: center; background: #1f2a44; color: #fff; border: 1px solid #5b7fd1; border-radius: 8px;
      font: 600 14px/1 system-ui, sans-serif; box-shadow: 0 2px 10px #0006; }
    a, button { color: inherit; padding: 11px 12px; border-radius: 8px; }
    a { text-decoration: none; }
    button { background: none; border: 0; font: inherit; opacity: .75; cursor: pointer; padding-left: 6px; }
    a:hover, button:hover { background: #ffffff1f; opacity: 1; }
    a:focus-visible, button:focus-visible { outline: 2px solid #fff; outline-offset: -3px; }
  </style>
  <div><a target="_blank" rel="noopener" title="Opens Free Chess Review in a new tab. Not affiliated with Chess.com.">Analyse free</a><button type="button" aria-label="Hide this button for this game" title="Hide">✕</button></div>`;
const link = root.querySelector('a');
let hiddenFor = null; // the game the button was closed on

root.querySelector('button').onclick = () => { hiddenFor = location.pathname; update(); };

function update() {
  const href = hiddenFor !== location.pathname && document.querySelector('.game-result') && gameLink(location.href);
  if (!href) return box.remove();
  if (link.href !== href) link.href = href;
  // Under the board, in the empty strip between the player's name and clock.
  const board = document.querySelector('wc-chess-board, .board')?.getBoundingClientRect();
  box.style.setProperty('--left', board?.width ? `${board.left + board.width * 0.6}px` : '50%');
  if (!box.isConnected) document.documentElement.append(box);
}

// Chess.com changes pages without loading them again, so look once a second.
setInterval(() => { if (!document.hidden) update(); }, 1000);
update();
