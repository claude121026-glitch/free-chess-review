# Rook and Regret

**Find out why you lose at chess.** Free game analysis, puzzles and opening practice for Chess.com and Lichess players.

### [Try it: free-chess-review.pages.dev](https://free-chess-review.pages.dev)

No sign-up and no password. Enter a public username, or paste a game. Stockfish runs in your own browser.

![My report, showing accuracy by phase and the biggest leak](docs/report.png)

## What it does

- **Game analysis:** accuracy for both players, move labels, an evaluation graph, up to five engine lines, and a plain explanation of each mistake and the better move.
- **My report:** looks across your recent games for your weakest phase, the mistake you repeat most compared with your opponents, how losing material starts, time trouble, and winning positions you let slip. Share it as a picture, without names.
- **Which move?:** your own blunders as a quiz, with the move you played against the better one.
- **Puzzles:** 16,811 rated puzzles from the Lichess open database, plus themes, a daily puzzle, Puzzle Sprint, and puzzles from your own mistakes.
- **Openings:** 49 lines to learn with arrows, then from memory, then against Stockfish.
- **Play and analyse:** five Stockfish levels, and a board for any PGN or FEN.
- **On your phone:** add it to your home screen and it opens on your newest game. On Android you can also send a game to it with the Share button.
- **Alerts:** if you turn them on, you get one alert when you finish playing on Chess.com, and it opens the game here.
- **Browser extension:** a button on your finished Chess.com games that opens them here. For now you load it yourself from [`extension/`](extension/README.md).

![A missed chance explained, with the better move shown on the board](docs/review.png)

## Run it yourself

You need [Node.js](https://nodejs.org). There is nothing to install and no build step.

```sh
npm start
```

Then open http://localhost:4173. On Windows you can double-click `Start Rook and Regret.bat` instead.

Run the tests with `npm test`.

The app is the `public/` folder. It is static, so any static host can serve it. Only the use counter needs Cloudflare Pages; the site works without it.

## How it works

- Games come straight from the public Chess.com and Lichess APIs to your browser.
- Your games, reviews and progress are kept in your browser. The live site counts visits with Cloudflare Web Analytics, and counts how many games are reviewed, reports made or shared and puzzles solved, and how many people solved one. Those are plain totals per day, with no usernames, games or visitor ids (`public/js/count.js`, `functions/api/count.js`).
- A report adds what it found to totals for everyone at that level: how often each kind of mistake happens, accuracy in each part of the game, mistakes when short of time, and results by opening. Only numbers, the chess site, a rating group of 200 points and opening names are sent, never a username, a game or a visitor id, and no date is kept. Untick the box under the report to leave yours out (`public/js/totals.js`, `functions/api/totals.js`).
- You can choose to let the site's maker see your username. It asks when you connect an account, and nothing is shared unless you say yes. It then saves your username, the site, the day you shared it, the last day you used a feature, and how many games you analyse, puzzles you solve, opening lines you finish, and reports you make and share, never which ones. **Stop sharing** on the home page, or disconnecting the account, deletes it (`public/js/people.js`, `functions/api/people.js`).
- `public/js/review.js` holds the accuracy formula and move labels. Both are our own. They were checked against 70 games reviewed on Chess.com, by players rated 300 to 2750: accuracy is about 3 points away on average. It can't match exactly, because the engines differ and Chess.com's formula is private.
- `public/js/material.js` counts what a line of moves wins or loses.
- `public/js/report-core.js` finds the causes of big mistakes and adds games up.
- `public/js/explain.js` writes the explanations. Every reason is read off the board or the engine's line. `test/claims.mjs` reads the finished sentences back and tests each claim on its own.

Found a mistake explained badly? Please [open an issue](../../issues) with the game's PGN and the move.

## Credits and licences

This project is licensed under [GPL-3.0](LICENSE).

- [Stockfish.js 19](https://github.com/nmrugg/stockfish.js), GPL-3.0, based on [Stockfish](https://github.com/official-stockfish/Stockfish). Its source is at those links.
- [chess.js](https://github.com/jhlywa/chess.js), BSD-2-Clause.
- Chess pieces by Cburnett and Rfc1394, adapted by shaack, CC BY-SA 3.0.
- [Hanken Grotesk](https://github.com/marcologous/hanken-grotesk) typeface, SIL Open Font License.
- Puzzles from the [Lichess open database](https://database.lichess.org/#puzzles) and opening names from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings), both CC0.

Not affiliated with Chess.com or Lichess.
