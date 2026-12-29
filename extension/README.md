# Browser extension

Adds an **Analyse free** button to finished games on Chess.com. It opens the game on
[Free Chess Review](https://free-chess-review.pages.dev/) in a new tab. The toolbar icon does the same.

- The button appears only once the result is written under the moves, never during a game.
- It passes on only the game's number, taken from the page's address. The site then loads the game from Chess.com's public API, which lists finished games only.
- It collects nothing, and has no engine in it.
- Free. [Privacy](https://free-chess-review.pages.dev/privacy). Not affiliated with or endorsed by Chess.com.

**Try it (Chrome, Brave, Edge):** open `chrome://extensions`, switch on *Developer mode*, press *Load unpacked* and pick this folder.

`button.js` is the button, `toolbar.js` the toolbar icon, and `link.js` turns a game's address into a link (`npm test` checks it).
On the site, `followLink` in `public/js/home.js` opens the game.
