// Turns the address of a Chess.com game into a link that opens it on the site. Only the game's number is passed on:
// the site gets the moves from Chess.com's public API, which lists finished games only.
const SITE = 'https://free-chess-review.pages.dev/';

function gameLink(address) {
  const url = new URL(address);
  if (url.hostname !== 'www.chess.com') return null;
  // Chess.com writes these as /game/live/5, /live/game/5 and /game/5 (a live game), some with /analysis or a language in front.
  const [, before, after, id] = url.pathname.match(/^(?:\/[a-z]{2}(?:-[A-Za-z]+)?)?(?:\/analysis)?(?:\/(live|daily))?\/game(?:\/(live|daily))?\/(\d+)\/?$/) ?? [];
  const kind = before ?? after ?? 'live';
  return id ? `${SITE}#game=${kind}/${id}` : null;
}
