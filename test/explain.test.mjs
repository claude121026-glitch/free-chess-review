import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from '../public/vendor/chess.js';
import { explain, judge } from '../public/js/explain.js';
import { reviewGame } from '../public/js/review.js';

/** A position's evaluation: "572 e4e5 h8d8", scores from White's side in centipawns, "#2" for mate in two. */
const ev = (...lines) => ({ depth: 15, lines: lines.map(text => { const [score, ...pv] = text.split(' '); return { [score[0] === '#' ? 'mate' : 'cp']: +score.replace('#', ''), pv }; }) });
const move = (fen, san) => new Chess(fen).move(san);
/** The site's texts for a move that wasn't the best one. */
function why(fen, san, before, after, { owed = null, reader, idle } = {}) {
  const e = judge(move(fen, san), { ...ev(before), ...(idle && { idle: idle.split(' ') }) }, ev(after), owed);
  return e && { cls: e.cls, ...explain(e, reader) };
}
/** The comment on a move, with its label. */
function said(fen, san, before, after, { reader, book } = {}) {
  const m = move(fen, san), r = reviewGame([m], [ev(...[before].flat()), typeof after === 'string' ? ev(after) : after], book).moves[0];
  return [r.cls, r.comment(reader)];
}

// A player who read the site's own example saw this without an engine: the knight is pinned, and a pawn wins it.
const PIN = ['r1b4r/ppp1kppp/2p2n2/2b3B1/4P3/2N5/PPP2PPP/R3KB1R w KQ - 0 9', 'Bxf6+', '572 e4e5 h8d8 e5f6 g7f6 g5f4 c8f5 f1d3 f5d3 c2d3 e7f8 e1c1 c5f2', '-8 g7f6 e1c1 c8e6 f1c4 h8d8 c4e6 e7e6'];

test('a piece the best move wins is named, with the reason it can be won', () => {
  assert.deepEqual(why(...PIN), {
    cls: 'miss',
    wrong: 'It only trades your bishop for a knight. Your winning chance drops from 98% to 49%: from winning to about equal.',
    right: "It attacks Black's knight on f6, which is pinned to the king by your bishop on g5 and can't move away. You win a knight for a pawn.",
    how: '',
  });
});

test('"you" is the reader, and nobody when someone else looks at the game', () => {
  const black = why(...PIN, { reader: 'b' }), nobody = why(...PIN, { reader: null });
  assert.equal(black.wrong, "It only trades White's bishop for a knight. White's winning chance drops from 98% to 49%: from winning to about equal.");
  assert.equal(black.right, "It attacks your knight on f6, which is pinned to the king by White's bishop on g5 and can't move away. White wins a knight for a pawn.");
  assert.equal(nobody.right, "It attacks Black's knight on f6, which is pinned to the king by White's bishop on g5 and can't move away. White wins a knight for a pawn.");
  assert.doesNotMatch(nobody.wrong + nobody.right, /\byou/i);
});

test('the text says what the answer does, not just which move it is', () => {
  const FORK = ['r4r1k/2p1q1p1/p1npbn1p/1pb1p3/4P2N/1PBB3P/P1PN1PP1/1R1Q1RK1 b - - 3 16', 'Nd7', '-113 h8h7 b3b4 c5b6 a2a4 b5a4 b1a1 g7g6 a1a4 f6h5 h4f5 e7f6 f5e3', '542 h4g6 h8g8 g6e7 c6e7 d2f3 e7g6 c3e1 c5b6 g1h2 f8f3 d1f3 g6f4'];
  const fork = why(...FORK);
  assert.equal(fork.cls, 'blunder');
  assert.match(fork.wrong, /^White's answer is Ng6\+\. That gives check and attacks your queen on e7 at the same time\. You have to answer the check, and then the queen falls\. You lose a queen for a knight\./);
  assert.equal(fork.right, "It takes the square g6 away from White's knight. Nothing gets lost.");

  const pin = why('2r2r1k/ppB3bp/2n2pp1/3R4/6P1/5N1P/PPP2P2/2K4R w - - 1 19', 'Bg3', '218 c7d6 f8e8 c2c3 g7h6 c1b1 c8d8 h1d1 h8g8 d6g3 d8d5 d1d5 g8f7', '91 c6b4 d5b5 b4c2 c1b1 b7b6 h1d1 f8e8 b5b3 f6f5 g4f5 g6f5 a2a3');
  assert.match(pin.wrong, /^Black's answer is Nb4\. That attacks your pawn on c2, which is pinned to the king by Black's rook on c8\. You lose a pawn\./);

  const later = why('r1b1k2r/ppp1q1p1/2np1n1p/2b1p3/2B1P3/1PB2N1P/P1PN1PP1/R2Q1RK1 b kq - 4 11', 'a6', '-129 g7g5 b3b4 c5b4 c3b4 c6b4 f1e1 b4c6 c4d5 c6d8 d2f1 h6h5 d1d3', '124 f3h4 g7g5 h4g6 e7g7 g6h8 g7h8 g1h2 c5a7 b3b4 g5g4 a2a4 h8g7');
  assert.match(later.wrong, /^After 12\.Nh4 g5 13\.Ng6 Qg7 14\.Nxh8 Qxh8, you have lost a rook for a knight\./);

  const mate = why('r5k1/p3Rppp/1p4b1/8/3P3P/P1r5/P3R1P1/6K1 b - - 1 29', 'Rxa3', '-551 c3c8 e2e5 h7h5 d4d5 g8f8', '#2 e7e8 a8e8 e2e8');
  assert.match(mate.wrong, /^It allows a forced checkmate in 2, starting with Re8\+\./);
  assert.match(mate.right, /It stops the checkmate\.$/);
});

test('a guard that leaves, a line that opens and a shut-in bishop are read off the board', () => {
  const cut = why('r2qkbnr/ppp2ppp/2np4/8/3PPBb1/5N2/PPP3PP/RN1QKB1R w KQkq - 1 6', 'Nbd2', '105 b1c3 g8f6 d1d3 f8e7 a2a3 a7a6 e1c1 d6d5 e4e5 f6h5 f4d2 d8d7', '-30 c6d4 h2h3 g4f3 d2f3 d8f6 f4d2 d6d5 d2c3 d4f3 d1f3 f6h4 g2g3');
  assert.match(cut.wrong, /^It gets in the way of your queen on d1, which was protecting the pawn on d4\. Now Nxd4 takes it\./);
  const open = why('2kr1b1r/pppnqppp/8/8/3P4/3B2B1/PPP3PP/R2Q1RK1 b - - 2 13', 'f6', '155 d7f6 d1f3 d8d4 a1e1 e7d8 g3e5 d4b4 e5c3 b4b6 a2a4 c8b8 a4a5', '348 f1e1 e7f7 d1f3 c8b8 d3e4 f7e6 a2a4 a7a5 b2b4 a5b4 a4a5 e6a6');
  assert.match(open.wrong, /^It lets White's pawn on d4 get away\./);
  assert.equal(open.right, "It opens the way for your rook on d8 to White's pawn on d4. You win a pawn.");
  const shut = why('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd3', '67 e4d5 d8d5 b1c3 d5a5 d2d4 g7g6 f1c4 f8g7 g1f3 g8f6 c1f4', '-4 d5e4 d3e4 d8d1 e1d1 b8c6 c1e3 c8d7 b1d2 e8c8 h2h3 e7e5 f1c4');
  assert.equal(shut.cls, 'inaccuracy');
  assert.match(shut.wrong, /^It shuts in your bishop on f1\./);
});

test('a piece the other side has just taken counts too', () => {
  const RHE1 = ['r3k2r/p1p2ppp/1pn5/4p3/4P1b1/2PB1N2/P1P1KPP1/R6R w kq - 0 14', 'Rhe1', '59 d3b5 g4d7 a1d1 a7a6 d1d7 a6b5 d7c7 c6d8 f3e5 a8a2 e5d7 a2c2', '-291 e8e7 e2e3 g4f3 e3f3 h7h5 g2g3 h8h6 e1h1 a8h8 d3b5 c6d8 a1d1'];
  assert.match(why(...RHE1, { owed: { on: 'g4', gone: ['p'], got: [] } }).wrong, /^It doesn't win back the pawn that Black just took\./);
});

test('a piece given for a pawn is not called a trade: the text says what comes back for it', () => {
  const knights = why('r1bqk1nr/pppp1ppp/2n5/2b1p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 4 4', 'd3', '70 f3e5 c6e5 d2d4 c5d6 d4e5 d6e5 f1d3 d7d6 c1d2 h7h5', '8 g8f6 c1e3 c5b6 h2h3 d7d6');
  assert.equal(knights.right, 'It takes the pawn on e5, and after 4...Nxe5 5.d4 Bd6 6.dxe5 you have won the piece back.');
  assert.match(said('r1bqk2r/ppp2pp1/2n2n1p/3pp3/4P3/2NPPN2/PPP1B1PP/R2Q1RK1 w kq - 0 9', 'Nxd5', '20 c3d5 f6d5 e4d5', '21 f6d5 e4d5 d8d5 d3d4 e8g8 c2c4 d5d6 d4d5 c6e7 a1c1 c8g4 d1e1')[1], /It takes the pawn on d5 and trades knights\./);
  assert.match(said('6rk/p4p1p/1p1p4/1Pp5/P1P1P1Q1/3P4/4N3/R5K1 w - - 1 38', 'Qxg8+', '831 g4g8 h8g8 a1f1', '822 h8g8 a1f1 g8g7 f1f5 f7f6 g1f2 g7g6 f5d5 h7h5 e2f4')[1], /It gives up your queen, which was in danger anyway, for a rook\./);
  assert.match(why('r6r/2q3bk/p3R1pp/2p5/NpB3n1/8/PPPQ2PP/2K4R b - - 0 24', 'h5', '-110 a8d8 d2e2 g4f6 b2b3', '3 e6g6 h7g6 d2d3 g6h6 h2h3 h6g5 h1f1 h5h4 d3e4 c7d8').wrong, /That gives up White's rook for a pawn, but it opens up your king\./);
});

test('a capture that wins nothing in the end is called an even trade, with the moves', () => {
  const rook = why('6k1/2p4p/4p1p1/p2b4/2qP1P2/PrP4R/B7/K1Q5 b - - 4 35', 'Rxa3', '-663 b3c3 c1b1 c4d4 h3c3 d4c3 b1b2 c3b2 a1b2 d5a2 f4f5 a2d5', '-131 c1a3 c4f1 a2b1 f1h3 a3a5 d5c6 a5c5 h3f3 b1a2 g8f7');
  assert.match(rook.wrong, /^It only leads to an even trade: 35\.\.\.Rxa3 36\.Qxa3 Qf1\+ 37\.Bb1 Qxh3 38\.Qxa5\. It also lets White's pawn on c3 get away\./);
});

test('a rook that is won back only much later is not simply given up', () => {
  // 13.Rxh7 Rxh7 14.Qg6+ wins the rook back, but the engine takes its time. A shorter line would never show it.
  const f6 = why('r3k2r/1ppn1ppp/p1bqp3/3pN3/3P4/3QPNP1/PPP2PP1/R3K2R b KQkq - 5 12', 'f6', '-19 d6b4 d3c3 b4c3 b2c3 c6a4 e5d7 e8d7 e1d2', '194 h1h7 h8h7 d3g6 e8e7 g6f7 e7d8 f7g8 d6f8 e5c6 b7c6 g8h7 c6c5 e1c1 c5c4 e3e4');
  assert.doesNotMatch(f6.wrong, /gives up White's rook for a pawn\./);
  assert.match(said('6k1/2R5/5R2/4p2P/Pp2P1P1/1Pn2P2/1KP4N/3r4 w - - 1 41', 'Rxc3', '610 c7c3 b4c3 b2c3 d1g1', '600 b4c3 b2c3 d1g1 g4g5 g1g5 h2g4 g5g4 f3g4')[1], /gives up your rook for a knight and a pawn, but it wins the material back a few moves later\./);
});

test('what is taken back at once threatens nothing', () => {
  assert.deepEqual(said('8/5rpk/5p1p/2p5/8/P2Q4/1Pq2PPP/3R2K1 b - - 1 33', 'Qxd3', '255 c2d3 d1d3 c5c4 d3d2', '251 d1d3 f7b7 d3d2 h6h5'), ['best', 'Qxd3 is the best move. It trades queens.'], 'not "threatens checkmate with Qxd1#"');
  assert.match(said('r3k2r/bpp3pp/p2pB3/4p1q1/1P1n2Q1/P6P/1BPP1PP1/R3K2R b KQkq - 2 15', 'Qxg4', '-520 g5g4 e6g4 d4c2 e1e2 c2a1 f2f4 a1b3', '-513 e6g4 d4c2 e1e2 c2a1 f2f4 a1b3 f4e5 d6e5')[1], /^Qxg4 is the best move\. After 15\.\.\.Qxg4 16\.Bxg4 Nxc2\+/);
});

test('a check that only pauses a threat does not end it', () => {
  // The knight still attacks c2 once the king has moved.
  const [, text] = said('2r1k3/5R1R/5p1p/4p2P/Pp1nP1P1/1P3P2/2P4N/2K5 w - - 1 35', 'Re7+', '881 f7e7 e8d8 e7d7 d8e8 d7c7 c8c7 h7c7 d4e6', '799 e8d8 e7d7 d8e8 d7d4 e5d4 h7h8 e8d7 h8c8');
  assert.equal(text, "Re7+ is the best move. It gives check, and Black's king has to move.");
});

test('a reason has to be a difference between the two moves', () => {
  const back = why('r3r1k1/pbp3pp/5p2/3p4/2B5/8/PPPb2PP/2KRR3 w - - 0 20', 'Rxd2', '-592 c1d2 d5c4 g2g3 b7f3 d1c1 a8b8 d2c3 f3h5', '-960 e8e1 d2d1 e1d1 c1d1 d5c4 g2g3 c4c3 b2c3', { owed: { on: 'd2', gone: ['q'], got: [] } });
  assert.equal(back.right, 'Like Rxd2, it takes back on d2, but it leaves your rook on d1, where it protects the rook on e1. Nothing gets lost.');
  assert.match(said('rnbqkbnr/ppp1pppp/8/8/4P3/8/PPP2PPP/RNBQKBNR b KQkq - 0 3', 'Qxd1+', '-11 d8d1 e1d1 e7e5 c1e3', '-13 e1d1 e7e5 c1e3 g8f6')[1], /It gives check and stops White from castling\. It also trades queens\./);
});

test('"can\'t save it" is only said when nothing saves it', () => {
  assert.match(said('8/p4pkp/8/2p5/2P1K3/6P1/5P1P/8 w - - 2 41', 'Kd5', ['585 e4d5 g7g6 d5c5 g6f6 c5b5', '-27 f2f4 a7a5'], '481 g7f6 d5c5 f6e5 c5c6 a7a5 c6b5 e5d4 c4c5 a5a4 c5c6 a4a3 c6c7')[1], /^Kd5 is a great move\. It attacks Black's pawn on c5\. Black can't save it\. You win a pawn\./);
});

test('what was lost before the move is kept apart from what the move loses', () => {
  const late = { owed: { on: 'e5', gone: ['n'], got: ['p'] } }, back = { owed: { on: 'h6', gone: ['p'], got: [] } }, open = { owed: { on: 'f6', gone: ['b'], got: [] } };
  assert.match(why('r1bqk2r/pppp1ppp/5n2/2b1n3/4P3/2N5/PPPPBPPP/R1BQK2R w KQkq - 0 6', 'b4', '47 d2d4 c5b4 d4e5 f6e4 d1d4 e4c3 b2c3 b4e7 d4g4 g7g6 c1h6 d7d5', '-581 c5d4 a1b1 d7d5 e4d5 a7a6 c3a4 e8g8 e1g1 e5g6 c2c3 d4a7 c3c4', late).wrong,
    /^Black has just won a knight for a pawn, and this doesn't change that\./);
  // Black had taken a bishop, so the pawn that is gone in the end isn't "the pawn that Black just took".
  assert.match(why('r3k2r/pp3pq1/nbpp1n2/1N2P2p/3P2b1/5NP1/PP3PBP/R2Q1RK1 w kq - 0 14', 'exf6', '121 b5d6 e8f8 e5f6 g7f6 d6e4 f6f5 e4d2 a6c7 f1e1 h5h4 e1e5 f5f6', '-57 g7f6 f1e1 e8f8 b5c3 d6d5 e1e3 h5h4 d1b3 h4h3 g2h1 g4f3 b3a3', open).wrong,
    /^After 14\.exf6 Qxf6, Black has won a pawn\./);
  // One pawn taken and one lost is even, whatever went before.
  assert.match(why('4k3/8/2b1n2K/6p1/6P1/5P1P/8/8 b - - 0 61', 'Bxf3', '-991 e8f7 h3h4 g5h4 g4g5 h4h3 g5g6 f7g8 g6g7 h3h2 h6h5 h2h1q h5g6 h1f3', '-326 h6h5 e8f7 h3h4 f7g7 h4g5 e6f4 h5h4 f4g6 h4h5 g7f7 h5h6 f3h1 h6h5 h1d5 h5h6 d5e4', back).wrong,
    /^It takes a pawn, but White gets one back with hxg5\./);
});

test('a pawn that goes again at the very end of the line is weighed with what comes after', () => {
  // The last capture, ...Nxa5, leaves the pawn on f6 to White's knight: White stays a pawn up.
  assert.match(why('4b3/2n1k3/1p3p1p/6p1/PN2P1P1/1B3P1P/3K4/8 b - - 0 45', 'Ne6', '39 h6h5 b4d3 c7e6 g4h5 e6d4 b3d1 e8h5 f3f4 h5d1 d2d1 d4c6', '363 b4d5 e7d6 d5b6 e6d4 b3d1 e8c6 d2e3 d6c5 a4a5 c6b5 b6d5 d4c6 d1e2 b5e2 e3e2 c6a5').wrong,
    /^White's answer is Nd5\+\. That gives check and attacks your pawn on b6 at the same time\. You have to answer the check, and then the pawn falls\. You lose a pawn\./);
});

test('a king heads for a pawn only where one stands', () => {
  // White's rook is on c3; a pawn gets there only after it is taken.
  const [, text] = said('8/2r3p1/5p1p/2p1k3/8/P1R2KP1/1P3P1P/8 b - - 4 38', 'Kd4', '20 e5d4 c3c2 c5c4', '18 c3c2 d4d5 f3e3 c5c4');
  assert.doesNotMatch(text, /pawn on c3/);
  const line = said('8/2r3p1/5p1p/2p1k3/8/P1R2KP1/1P3P1P/8 b - - 4 38', 'Kd4', '20 e5d4', '18 h2h4 c5c4 h4h5 c7e7 c3e3 e7e3 f2e3 d4d3');
  assert.doesNotMatch(line[1], /pawn on c3/);
});

test('"How it started" speaks up only when the board showed it before the move', () => {
  const FORK = ['r4r1k/2p1q1p1/p1npbn1p/1pb1p3/4P2N/1PBB3P/P1PN1PP1/1R1Q1RK1 b - - 3 16', 'Nd7', '-113 h8h7 b3b4 c5b6 a2a4', '542 h4g6 h8g8 g6e7 c6e7 d2f3 e7g6 c3e1 c5b6'];
  assert.equal(why(...FORK, { idle: 'h4g6 h8g8 g6e7 c6e7' }).how, "The threat was there before this move: play starting with Ng6+ would have won your queen on e7. Nd7 didn't solve that.");
  assert.equal(why(...FORK).how, '', 'nobody looked, so it claims nothing');
});

test('a move that is good enough gets no lecture', () => {
  assert.equal(why('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'd4', '23 e2e4 e7e5 g1f3', '20 g8f6 c2c4 e7e6'), null);
});

test('good moves say what they do', () => {
  assert.deepEqual(said('r4r1k/2p1q1p1/p1npbn1p/1pb1p3/4P3/1PBB1N1P/P1PN1PP1/1R1Q1RK1 w - - 2 16', 'Nh4', '-121 f3h4 h8h7 b3b4', '-113 h8h7 b3b4 c5b6 a2a4 b5a4 b1a1 g7g6 a1a4'),
    ['best', 'Nh4 is the best move. It can go to g6 next, where it gives check and attacks the queen on e7.']);
  assert.deepEqual(said(PIN[0], 'e5', ['572 e4e5 h8d8 e5f6', '-8 g5f6 g7f6'], '572 h8d8 e5f6 g7f6 g5f4 c8f5 f1d3 f5d3 c2d3 e7f8 e1c1 c5f2'),
    ['great', "e5 is a great move. It attacks Black's knight on f6, which is pinned to the king by your bishop on g5 and can't move away. You win a knight for a pawn. Every other move is clearly worse."]);
  assert.deepEqual(said('rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2', 'Qh4#', '#-1 d8h4', { over: 'b', lines: [] }), ['best', 'Qh4# is checkmate.']);
  assert.deepEqual(said('7k/8/5K2/8/8/8/8/6Q1 b - - 0 1', 'Kh7', '#3 h8h7 g1g7', '#2 g1g7'), ['forced', 'Kh7 was the only legal move.']);
  const { after } = move('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e4'), book = { [after.split(' ').slice(0, 4).join(' ')]: "B00 King's Pawn Game" };
  assert.deepEqual(said('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e4', '23 e2e4 e7e5', '21 e7e5 g1f3', { book }), ['book', "e4 is a book move. B00 King's Pawn Game."]);
});
