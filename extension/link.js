// Turns the address of a Chess.com game into a link that opens it on the site. Only the address is used:
// the site gets the moves from Chess.com's public API, which lists finished games only.
const SITE = 'https://free-chess-review.pages.dev/';

function gameLink(address) {
  const url = new URL(address);
  if (url.hostname !== 'www.chess.com') return null;
  const [, kind = 'live', id] = url.pathname.match(/^(?:\/[a-z]{2}(?:-[A-Za-z]+)?)?(?:\/analysis)?\/game\/(?:(live|daily)\/)?(\d+)\/?$/) ?? [];
  if (!id) return null;
  const user = url.searchParams.get('username');
  return `${SITE}#game=${kind}/${id}${user && /^[\w-]+$/.test(user) ? `&user=${user}` : ''}`;
}
