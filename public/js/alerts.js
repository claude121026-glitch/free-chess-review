// Alerts after the player's games: turning them on and off here, and what is shown about them. The site's server sends them (alerts/worker.js).
import { counted } from './count.js';
import { button, el, store } from './dom.js';

const KEY = 'BKE0qzjkezoYYs9AI58ls3Gcpt3pg9ioNSvH_N6jyAah8jSG677kg3H79O7zL1RcjvM1kFGTHeY9mYARWxJILx8'; // the public half of the key that signs the alerts
const DAY = 864e5;
/** Only Chess.com's list can be read from our server; Lichess turns it away. */
const users = () => store.get('accounts', []).filter(a => a.site === 'chesscom').map(a => a.user).slice(0, 5);
const possible = () => 'PushManager' in window && 'Notification' in window && !!navigator.serviceWorker;
export const alertsOn = () => possible() && !!store.get('alerts', null) && Notification.permission === 'granted';
/** Worth offering: this browser can show alerts, hasn't refused them, and there is a player to watch. */
export const canAlert = () => possible() && Notification.permission !== 'denied' && !alertsOn() && users().length > 0;

const send = (method, body) => fetch(new URL('../api/alerts', import.meta.url), { method, body: JSON.stringify(body), keepalive: true });
const registration = async () => {
  const kept = await navigator.serviceWorker.getRegistration();
  return kept && (kept.active ? kept : navigator.serviceWorker.ready);
};
const bytes = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
let problem = '', busy = false;
/** Browsers can wait until the page has loaded completely, which never happens on a broken connection. */
const inTime = work => Promise.race([work, new Promise((_, no) => setTimeout(() => no(new Error('This is taking too long. Reload the page and try again.')), 20000))]);

/** Tells the server which players this browser wants alerts for. */
async function tell(sub) {
  const { endpoint, keys } = sub.toJSON(), names = users();
  const res = await send('POST', { endpoint, p256dh: keys.p256dh, auth: keys.auth, users: names });
  if (!res.ok) throw new Error(res.status === 429 ? 'Too many people have alerts on right now. Try again tomorrow.' : "Alerts couldn't be turned on. Try again in a minute.");
  store.set('alerts', { endpoint, users: names.join(' '), at: Date.now() });
}

/** From a button: browsers only ask the player about alerts after a click. */
export async function turnOn() {
  problem = '';
  busy = true;
  drawAlerts();
  try {
    if (await Notification.requestPermission() !== 'granted') throw new Error(Notification.permission === 'denied' ? "Your browser is set to block alerts from this site. You can change that in the browser's site settings." : '');
    // On a slow connection the page may not have set this up yet (see the end of app.js).
    if (location.hostname !== 'localhost') await navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {});
    const reg = await inTime(registration());
    if (!reg) throw new Error('Reload the page once and try again.');
    const sub = await reg.pushManager.getSubscription() ?? await inTime(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(KEY) })
      .catch(() => { throw new Error("This browser couldn't sign up for alerts."); }));
    await tell(sub);
  } catch (e) { problem = e instanceof TypeError ? "Alerts couldn't be turned on. Check your connection." : e.message; }
  busy = false;
  drawAlerts();
}

/** Off at once for the player; the address is also given up, so nothing could arrive even if the server missed this. */
export async function turnOff() {
  const kept = store.get('alerts', null);
  store.set('alerts', null);
  problem = '';
  drawAlerts();
  if (kept) send('DELETE', { endpoint: kept.endpoint }).catch(() => {});
  try { await (await (await registration())?.pushManager.getSubscription())?.unsubscribe(); } catch { /* nothing left to turn off */ }
}

/** After an account was added or removed, and at each start: browsers change their address now and then. */
export async function checkAlerts() {
  const kept = store.get('alerts', null);
  if (!kept) return;
  if (!users().length || !alertsOn()) return turnOff();
  try {
    const sub = await (await registration())?.pushManager.getSubscription();
    if (!sub) return turnOff();
    if (sub.endpoint === kept.endpoint && users().join(' ') === kept.users && Date.now() - kept.at < 7 * DAY) return;
    await tell(sub);
    if (sub.endpoint !== kept.endpoint) send('DELETE', { endpoint: kept.endpoint }).catch(() => {});
  } catch { /* the next start tries again */ }
}

/** The line under the connected accounts. */
export function drawAlerts() {
  const box = document.getElementById('alerts');
  if (!box) return; // an older copy of the page
  const on = alertsOn();
  box.hidden = !on && !canAlert() && !problem && !busy;
  if (box.hidden) return;
  box.replaceChildren(...on ? [el('p', {}, 'You get an alert when you finish playing on Chess.com. ', button('Turn off alerts', turnOff, 'link'))]
    : busy ? [el('p', { role: 'status', textContent: 'Turning on alerts…' })]
    : [canAlert() && el('p', {}, button('Alert me when I finish playing', turnOn, 'link')),
      el('p', { className: problem ? 'hint bad' : 'hint', role: 'status', textContent: problem || WHY })].filter(Boolean));
}
export const WHY = 'For this the site keeps your Chess.com username and your browser\'s alert address, until you turn alerts off.';

/** Opened from an alert? The mark is taken out of the address; the game is in the part after the #. */
export function fromAlert() {
  if (!new URLSearchParams(location.search).has('alert')) return;
  history.replaceState(history.state, '', location.pathname + location.hash);
  if (counted()) fetch(new URL('../api/count', import.meta.url), { method: 'POST', body: 'alert', keepalive: true }).catch(() => {});
}
