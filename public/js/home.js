// Home screen: connected accounts, their games, and pasted positions.
import { checkAlerts, drawAlerts } from './alerts.js';
import { Board } from './board.js';
import { count } from './count.js';
import { $, button, el, store } from './dom.js';
import { SITES, lichessGame, parsePgn, parseText } from './import.js';
import { inApp, sharedGame } from './phone.js';
import { canShareName, shareName, takeBack } from './people.js';

const SAMPLE = `[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const BATCH = 30;

let accounts = store.get('accounts', []); // [{site, user, avatar, ratings, token}]; a token means the username is shared
let feeds = [];   // one per account: {account, queue, more}
let games = [];   // merged, newest first
let loadId = 0, loadedAt = 0;
let open = () => {};

const same = (a, b) => a.site === b.site && a.user.toLowerCase() === b.user.toLowerCase();

function say(id, text, bad = false) {
  $(id).textContent = text;
  $(id).classList.toggle('bad', bad);
}

/* ---------- Accounts ---------- */

function drawAccounts() {
  $('account-list').replaceChildren(...accounts.map(a => {
    const initial = el('span', { className: 'avatar', textContent: a.user[0].toUpperCase() });
    const face = a.avatar ? el('img', { className: 'avatar', src: a.avatar, alt: '', onerror() { this.replaceWith(initial); } }) : initial;
    const ratings = Object.entries(a.ratings ?? {}).map(([k, v]) => el('span', {}, `${k} `, el('b', { textContent: v })));
    const off = button('Disconnect', () => disconnect(a), 'link');
    off.setAttribute('aria-label', `Disconnect ${a.user} on ${SITES[a.site].name}`);
    return el('li', {}, face,
      el('div', { className: 'account' }, el('p', {}, el('b', { textContent: a.user }), ` ${SITES[a.site].name}`),
        el('p', { className: 'ratings' }, ...(ratings.length ? ratings : ['No rated games yet'])),
        a.token && el('p', { className: 'sharing' }, `The site's maker can see this username${a.features ? ' and how much you use each feature' : ''}. `, button('Stop sharing', () => stopSharing(a), 'link'))), off);
  }));
  drawAlerts();
  $('games-section').hidden = !accounts.length;
  const picked = $('filter-account').value;
  $('filter-account').replaceChildren(el('option', { value: '', textContent: 'All accounts' }),
    ...accounts.map((a, i) => el('option', { value: i, textContent: `${a.user} (${SITES[a.site].name})` })));
  $('filter-account').value = accounts[picked] ? picked : '';
  $('filter-account').hidden = accounts.length < 2;
}

function showForm(show) {
  $('connect-form').hidden = !show;
  $('add-account').hidden = show;
}

function stopSharing(a) {
  takeBack(a.token);
  delete a.token;
  delete a.features;
  store.set('accounts', accounts);
  drawAccounts();
}

function disconnect(a) {
  if (a.token) takeBack(a.token);
  accounts = accounts.filter(x => x !== a);
  store.set('accounts', accounts);
  $('filter-account').value = '';
  games = games.filter(g => g.account !== a);
  saveGames();
  drawAccounts();
  if (!accounts.length) showForm(true);
  checkAlerts();
  refresh();
}

/** The box starts ticked, so this question is where the player decides. Only "Yes, share it" shares anything; closing it means no. */
function askToShare({ user }) {
  const box = $('ask-share');
  if (!box) return false; // an older copy of the page, without the question
  $('ask-share-name').textContent = user;
  box.returnValue = '';
  box.showModal();
  box.focus(); // on neither answer, so a second Enter doesn't choose one
  return new Promise(done => box.addEventListener('close', () => {
    const yes = box.returnValue === 'yes';
    store.set('share-name', yes); // the box for the next account starts with this answer
    $('share-name').checked = yes;
    done(yes);
  }, { once: true }));
}

async function connect(site, user) {
  const connected = accounts.find(a => same(a, { site, user }));
  if (connected) return say('connect-status', `${connected.user} is already connected.`, true);
  say('connect-status', 'Connecting…');
  $('connect').disabled = true;
  const first = SITES[site].games(user); // runs alongside the profile request
  first.catch(() => {});
  try {
    const profile = await SITES[site].profile(user);
    const account = { site, ...profile };
    accounts.push(account);
    count('connect');
    store.set('accounts', accounts);
    $('username').value = '';
    say('connect-status', '');
    showForm(false);
    drawAccounts();
    checkAlerts();
    refresh(new Map([[account, first]]));
    if (canShareName() && $('share-name').checked && await askToShare(account)) shareName(account).then(token => {
      if (!token) return say('connect-status', `${account.user} is connected, but the username couldn't be shared.`);
      if (!accounts.includes(account)) return takeBack(token); // disconnected meanwhile
      account.token = token;
      account.features = true;
      store.set('accounts', accounts);
      drawAccounts();
    });
  } catch (e) { say('connect-status', e.message, true); }
  $('connect').disabled = false;
}

/** Ratings change between visits, so refresh them quietly. */
async function refreshProfiles() {
  await Promise.all(accounts.map(async a => {
    try { Object.assign(a, await SITES[a.site].profile(a.user)); } catch { /* keep the last known ratings */ }
  }));
  store.set('accounts', accounts);
  drawAccounts();
}

/* ---------- Games ---------- */

/** The newest games from the last visit, so the list is there before the sites answer. */
function savedGames() {
  return store.get('recent', []).flatMap(({ by, ...g }) => {
    const account = accounts.find(a => same(a, by));
    return account ? [{ ...g, date: new Date(g.date), account }] : [];
  });
}
const saveGames = () => store.set('recent', games.slice(0, BATCH).map(({ account, ...g }) => ({ ...g, by: { site: account.site, user: account.user } })));

/** Reloads the newest games of every account; the list on screen stays until they arrive. */
async function refresh(started = new Map()) {
  loadedAt = Date.now();
  drawGames();
  if (!accounts.length) { loadId++; return; }
  feeds = accounts.map(account => ({ account, queue: [], more: () => started.get(account) ?? SITES[account.site].games(account.user) }));
  await loadBatch(true);
}

/** Refreshes and says what came of it, so a quick check with nothing new doesn't look like nothing happened. */
async function check() {
  const before = new Set(games.map(g => g.id));
  peeks = 0;
  await refresh();
  if (inApp()) openNewest();
  if ($('games-status').textContent) return; // a problem, or a newer check still running
  const added = before.size && games.filter(g => !before.has(g.id)).length;
  tell(added ? `${added} new ${added === 1 ? 'game' : 'games'}.` : ageOf(Math.min(...feeds.map(f => f.updated ?? Infinity))));
}

/** Chess.com can take minutes to list a finished game, so say how old its list is. */
const ageOf = updated => Date.now() - updated < 120000 || updated === Infinity ? 'Up to date.'
  : `Chess.com last updated your games at ${new Date(updated).toLocaleString(undefined, { ...(Date.now() - updated > 72e6 && { day: 'numeric', month: 'short' }), hour: 'numeric', minute: '2-digit' })}. Newer ones show up here by themselves once it lists them.`;
let note = '';
function tell(text) {
  note = text;
  say('games-status', text);
}

/** Looks for new games each minute while the list is on screen, without disturbing it. Gives up after a while to save data. */
let peeks = 0;
async function peek() {
  if (document.hidden || $('home').hidden || !accounts.length || games.length > BATCH || peeks >= 20) return;
  peeks++;
  const id = loadId, { batch: [newest], problems, updated } = await newestGames(1);
  if (id !== loadId || problems.length) return;
  if (newest && !games.some(g => g.id === newest.id)) check();
  else if ($('games-status').textContent === note) tell(ageOf(updated));
}


/** Takes games from all feeds, newest first, until there are `count`: {batch, problems}. */
async function takeNewest(from, count, { wanted = () => true, stale = () => false, enough = () => false, most = Infinity, onCount, onLook } = {}) {
  const problems = [], batch = [];
  const fill = async f => {
    while (!f.queue.length && f.more) {
      const next = f.more;
      try {
        const r = await next();
        f.queue = r.games.map(g => ({ ...g, account: f.account }));
        f.more = r.more;
        f.updated ??= r.updated;
      } catch (e) { problems.push(e.message); f.more = null; }
    }
  };
  for (let looked = 0; batch.length < count && looked < most && !enough(); looked++) {
    if (looked && looked % 100 === 0) onLook?.(looked, batch.length);
    await Promise.all(from.map(fill));
    if (stale()) return null;
    const newest = from.filter(f => f.queue.length).sort((a, b) => b.queue[0].date - a.queue[0].date)[0];
    if (!newest) break;
    const g = newest.queue.shift();
    if (wanted(g) && batch.push(g) % 10 === 0) onCount?.(batch.length);
  }
  return { batch, problems, updated: Math.min(...from.map(f => f.updated ?? Infinity)) };
}

/** The latest games of every account for the report, optionally of one speed. */
export const newestGames = (count, speed, onCount) => takeNewest(accounts.map(account => ({ account, queue: [], more: () => SITES[account.site].games(account.user, count > 30 ? 100 : 30) })),
  count, { wanted: g => g.result !== '*' && (!speed || speedOf(g) === speed), most: Math.max(1000, count * 4), onCount });

/** The latest games against one player, looking back as far as needed. `met` counts everyone else who comes by: name -> games. */
export const gamesAgainst = (foe, count, speed, { onLook, enough, met }) => takeNewest(
  accounts.map(account => ({ account, queue: [], more: () => SITES[account.site].games(account.user, 100, foe) })), count, {
    onLook, enough, wanted: g => {
      const name = foeOf(g);
      met?.set(name, (met.get(name) ?? 0) + 1);
      return g.result !== '*' && name.toLowerCase() === foe.toLowerCase() && (!speed || speedOf(g) === speed);
    } });

/** Takes the next 30 games across all accounts, newest first. */
async function loadBatch(fresh = false) {
  const id = ++loadId;
  say('games-status', fresh && games.length ? 'Checking for new games…' : 'Loading games…');
  $('more').hidden = true;
  const taken = await takeNewest(feeds, BATCH, { stale: () => id !== loadId });
  if (!taken) return;
  const { batch, problems } = taken;
  loadedAt = Date.now();
  if (!fresh) games.push(...batch);
  else if (batch.length || !problems.length) {
    games = batch;
    if (!problems.length) saveGames();
  }
  $('more').hidden = !feeds.some(f => f.queue.length || f.more);
  drawGames();
  if (problems.length) say('games-status', problems.join(' '), true);
  if (fresh && wanted) seekWanted(problems);
}

const speedOf = g => ({ ultraBullet: 'bullet', classical: 'rapid', correspondence: 'daily' })[g.speed] ?? g.speed;
export const isBlack = g => !!g.account && g.black.name.toLowerCase() === g.account.user.toLowerCase();
export const foeOf = g => (isBlack(g) ? g.white : g.black).name;
export const outcome = g => !g.account || g.result === '*' ? '' : g.result === '½-½' ? 'drew' : g.result === (isBlack(g) ? '0-1' : '1-0') ? 'won' : 'lost';

const TILE = { won: 'W', lost: 'L', drew: 'D' }, SAID = { won: 'Won', lost: 'Lost', drew: 'Drawn' };
function row(g, accuracy) {
  const how = outcome(g), points = g.result === '*' ? [] : g.result.split('-');
  const who = (side, i) => el('span', { className: 'who' }, el('span', { className: `swatch ${side[0]}` }), el('b', { textContent: g[side].name }),
    g[side].rating ? el('span', { className: 'rating', textContent: g[side].rating }) : '',
    accuracy && el('span', { className: 'acc', title: 'Accuracy', textContent: accuracy[i].toFixed(1) }),
    el('span', { className: 'points', textContent: points[i] ?? '' }));
  const date = g.date?.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(g.date.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
  const tile = how ? el('span', { className: `result ${how}`, textContent: TILE[how], role: 'img', ariaLabel: SAID[how] }) : '';
  return el('li', {}, el('button', { type: 'button', onclick: () => openGame(g), className: how ? '' : 'plain' }, tile,
    el('span', { className: 'names' }, who('white', 0), who('black', 1)),
    el('span', { className: 'meta' }, g.speed && el('span', { className: 'speed', textContent: g.speed }), date,
      accuracy && el('span', { className: 'reviewed', textContent: 'Analysed' }))));
}

/* ---------- The board at the top: the latest game, or a famous one ---------- */

let spot = null, spotOf; // the board, and the game on it
function drawSpot() {
  const g = games[0] ?? null;
  $('home').classList.toggle('connected', !!accounts.length);
  if (g === spotOf) return;
  spotOf = g;
  spot ??= Object.assign(new Board($('spot-board'), () => {}), { locked: true });
  let game = null;
  try { game = g && toGame(g); } catch { /* unreadable notation: show the famous game */ }
  const show = (game, ply, flipped, title, note, action, run) => {
    const last = game.moves[ply - 1];
    spot.set({ fen: last?.after ?? game.startFen, flipped, last: last ? [last.from, last.to] : null });
    $('spot-title').textContent = title;
    $('spot-note').textContent = note;
    $('spot-open').textContent = action;
    $('spot-open').onclick = run;
    return last;
  };
  if (game) {
    const them = isBlack(g) ? g.white : g.black;
    show(game, game.moves.length, isBlack(g), 'Your latest game', `${SAID[outcome(g)]} against ${them.name} in ${Math.ceil(game.moves.length / 2)} moves.`, 'Analyse it', () => openGame(g));
    return spot.setBadge(null);
  }
  const famous = parsePgn(SAMPLE), last = show(famous, 31, false, 'Qb8+ is brilliant', 'Paul Morphy gives up his queen, and mates on the next move. Paris, 1858.', 'See this game analysed', () => open(famous, false, 31));
  spot.setBadge({ square: last.to, cls: 'brilliant', glyph: '!!' });
}

export function drawGames() {
  const reviewed = store.get('accuracy2', {});
  const account = $('filter-account').value, speed = $('filter-speed').value, result = $('filter-result').value;
  const shown = games.filter(g => (!account || g.account === accounts[account]) && (!speed || speedOf(g) === speed) && (!result || outcome(g) === result));
  $('games').replaceChildren(...shown.map(g => row(g, reviewed[g.id])));
  drawSpot();
  openWanted();
  say('games-status', shown.length ? '' : games.length ? 'None of the loaded games match. Load older games or change the filters.' : accounts.length ? 'No standard chess games found.' : '');
}

/** A listed game with its moves read. */
export const toGame = g => g.moves ? g : { ...parsePgn(g.pgn), id: g.id, mine: g.account && (isBlack(g) ? 'b' : 'w'), white: g.white, black: g.black, result: g.result };

function openGame(g) {
  try {
    open(toGame(g), isBlack(g));
  } catch (e) { say(g.account ? 'games-status' : 'paste-status', e.message, true); }
}

/* ---------- The app on the home screen ---------- */

/** Opens the newest game by itself, once, if it hasn't been analysed and the player isn't busy with something else. */
function openNewest() {
  const [g] = games, busy = $('home').hidden || !$('wanted').hidden || document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || scrollY > innerHeight / 2;
  if (!g || busy || store.get('accuracy2', {})[g.id] || store.get('app-opened', '') === g.id) return;
  store.set('app-opened', g.id);
  openGame(g);
}

/* ---------- A game picked with the browser extension (#game=live/123) or sent with a phone's Share button ---------- */

let wanted = null; // {kind, id, searched}
let fetching = false; // a shared Lichess game is on its way
const DEEP = 1000; // how many games back to look
const numberOf = (g, kind) => g.account?.site === 'chesscom' ? +(g.id.match(`/${kind}/(\\d+)$`)?.[1] ?? 0) : 0;
const isWanted = g => numberOf(g, wanted.kind) === wanted.id;

function sayWanted(text) {
  $('wanted').hidden = !text;
  $('wanted').textContent = text;
}

/** Reads the link the page was opened with. Called once the other screens are ready. */
export function followLink() {
  const sent = new URLSearchParams(location.search), text = ['title', 'text', 'url'].map(k => sent.get(k) ?? '').join('\n').trim();
  if (text) history.replaceState(history.state, '', location.pathname); // what was shared doesn't stay in the address
  const shared = text ? sharedGame(text) : null, [, kind, id] = shared?.id ? [, shared.kind, shared.id] : location.hash.match(/^#game=(live|daily)\/(\d+)$/) ?? [];
  if (text && !id) return openShared(shared);
  if (!id) return;
  wanted = { kind, id: +id };
  if (accounts.some(a => a.site === 'chesscom')) {
    sayWanted('Looking for your game…');
    return openWanted();
  }
  sayWanted('Connect your Chess.com username below to open your game. You only do this once.');
  showForm(true);
  $('site').value = 'chesscom';
  $('username').focus();
}

/** Something else than a Chess.com game came through the Share button. */
async function openShared(shared) {
  if (shared?.pgn) return pasteIt(shared.pgn);
  if (!shared) return sayWanted("There was no game in what you shared. Share the game's link or its PGN.");
  sayWanted('Loading your game…');
  fetching = true;
  try {
    const pgn = await lichessGame(shared.lichess);
    sayWanted('');
    if (!$('home').hidden) pasteIt(pgn);
  } catch (e) { sayWanted(e.message); }
  fetching = false;
}
function pasteIt(text) {
  $('paste').open = true;
  $('pgn').value = text;
  openText(text);
}

/** Opens the game as soon as it is in the list, unless the visitor is busy on another screen. */
function openWanted(found = wanted && games.find(isWanted)) {
  if (!found || $('home').hidden) return;
  wanted = null;
  sayWanted('');
  history.replaceState(history.state, '', location.pathname + location.search); // a reload shouldn't open it again
  openGame(found);
}

/** The newest games don't have it: it is either older, or so new that Chess.com hasn't listed it. */
async function seekWanted(problems) {
  if (!accounts.some(a => a.site === 'chesscom')) return;
  if (problems.length) return sayWanted("Your game couldn't be loaded. Press Refresh to try again.");
  const { kind, id, searched } = wanted, target = wanted;
  // Live games are numbered in the order they start; daily games last for days, so their numbers say little.
  const newest = Math.max(0, ...games.map(g => numberOf(g, kind)));
  const old = kind === 'daily' || !newest || id < newest;
  if (old && !searched) {
    sayWanted('Looking through your older games…');
    const feeds = accounts.filter(a => a.site === 'chesscom').map(account => ({ account, queue: [], more: () => SITES.chesscom.games(account.user, 100) }));
    const { batch } = await takeNewest(feeds, 1, { wanted: g => numberOf(g, kind) === id, most: DEEP });
    if (wanted !== target) return;
    if (batch.length) return openWanted(batch[0]);
    wanted.searched = true;
  }
  sayWanted(`${old ? `That game isn't in the last ${DEEP.toLocaleString()} games of your connected accounts.`
    : "Chess.com hasn't listed this game yet. That can take a few minutes after it ends. Keep this page open and the game opens by itself."} If someone else played it, paste its PGN below.`);
  $('paste').open = true;
}

/* ---------- Pasted games ---------- */

function openText(text) {
  $('pasted').replaceChildren();
  try {
    const found = parseText(text);
    say('paste-status', found.length > 1 ? `${found.length} games found.` : '');
    if (found.length === 1) openGame(found[0]); else $('pasted').append(...found.map(g => row(g)));
  } catch (e) { say('paste-status', e.message, true); }
}

export function initHome(onOpen) {
  open = onOpen;
  $('connect-form').onsubmit = e => {
    e.preventDefault();
    const user = $('username').value.trim().replace(/^@/, '');
    if (user) connect($('site').value, user);
  };
  $('add-account').onclick = () => { showForm(true); $('username').focus(); };
  $('refresh').onclick = () => { check(); refreshProfiles(); };
  $('more').onclick = () => loadBatch();
  // Coming back from a game on another tab: pick it up without pressing Refresh.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !accounts.length || games.length > BATCH || Date.now() - loadedAt <= 10000) return;
    if (!wanted && !fetching) sayWanted(''); // read by now
    check();
  });
  setInterval(peek, 60000);
  for (const id of ['filter-account', 'filter-speed', 'filter-result']) $(id).onchange = drawGames;

  $('paste-form').onsubmit = e => { e.preventDefault(); openText($('pgn').value); };
  $('pick-file').onclick = () => $('file').click();
  $('file').onchange = async e => {
    const file = e.target.files[0];
    if (file) openText(await file.text());
    $('file').value = '';
  };
  $('analysis').onclick = () => open(parseText(START_FEN)[0], false);
  $('sample').onclick = () => open(parsePgn(SAMPLE), false);
  $('depth').value = store.get('depth', '15');
  $('depth').onchange = e => store.set('depth', e.target.value);

  $('share-name-row').hidden = !canShareName();
  // Ticked here and not in the page: a browser that still has an older home.js would share without asking.
  $('share-name').checked = store.get('share-name', true);
  takeBack();
  games = savedGames();
  drawAccounts();
  showForm(!accounts.length);
  $('paste').open = !accounts.length;
  drawSpot();
  if (accounts.length) { check(); refreshProfiles(); }
}
