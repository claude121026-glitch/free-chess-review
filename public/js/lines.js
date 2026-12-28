// Opening lines for the trainer. Every move for the trained side is checked with Stockfish by scripts/check-lines.mjs.
// notes: shown after that move. slips: shown when the player tries a common wrong move there. Keys are move number + side.
export const OPENINGS = {
  'black-scotch': { name: 'Against the Scotch', side: 'b', idea: 'Develop with 4...Nf6 instead of trading knights.' },
  'white-scandi': { name: 'Against the Scandinavian', side: 'w', idea: 'Leave the queen at home. Play d4 and Nf3, then castle.' },
  'black-italian': { name: 'Italian with 3...f5', side: 'b', idea: 'A sharp gambit. Know what to do against each fourth move.' },
  'white-sicilian': { name: 'Against the Sicilian', side: 'w', idea: 'Play 3.c3, then d4, for a strong centre.' },
  'white-scotch': { name: 'Scotch Game', side: 'w', idea: 'Open the centre early and develop fast.' },
  'white-french': { name: 'Against the French', side: 'w', idea: 'Start with 2.Nc3, then d4.' },
  'white-caro': { name: 'Against the Caro-Kann', side: 'w', idea: 'Start with 2.Nc3, then d4.' },
  'black-ruy': { name: 'Against the Ruy Lopez', side: 'b', idea: 'Hold e5 with 3...d6, then play ...Bd7 and ...Nf6.' },
  'black-d4': { name: 'Against 1.d4', side: 'b', idea: 'Solid: ...d5, ...e6 and ...Nf6, then castle.' },
  'black-early': { name: 'Early attacks after 1.e4 e5', side: 'b', idea: "The King's Gambit, the early queen and the slow 2.d3." },
};

const nxd4 = 'Trading knights brings the white queen to a strong square in the centre. Develop with 4...Nf6 instead.';
const qf6 = 'The queen gets chased here. Develop a knight instead: 4...Nf6.';
const qe2 = 'The queen on e2 blocks the bishop on f1 and slows down castling.';

export const LINES = [
  // Black against the Scotch
  { id: 'bs-nc3', opening: 'black-scotch', name: '5.Nc3', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nc3 Bb4 Nxc6 bxc6 Bd3 d5 exd5 cxd5 O-O O-O Bg5 c6',
    slips: { '4b': { Nxd4: nxd4, Qf6: qf6 }, '6b': { dxc6: 'That lets White trade queens. Take towards the centre with the b-pawn.' } },
    notes: { '4b': 'The knight attacks e4 at once.', '5b': 'The pin puts e4 under pressure again.', '6b': 'Take towards the centre.', '7b': 'Strike in the centre.', '10b': 'Your d5 pawn is solid and you have castled. A comfortable game.' } },
  { id: 'bs-nxc6', opening: 'black-scotch', name: '5.Nxc6 and 6.e5', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7 Qe2 Nd5 c4 Nb6 Nc3 Qe6 Qe4 g6',
    slips: { '4b': { Nxd4: nxd4, Qf6: qf6 }, '6b': { Nd5: 'Playable, but 6...Qe7 first makes White block in the bishop on f1.', Ne4: 'The knight can get into trouble there. Hit the e5 pawn with 6...Qe7.' } },
    notes: { '6b': 'The pawn on e5 is pinned to its king, so your knight is safe for now.', '7b': "Now move the knight. White's queen blocks the bishop on f1.", '8b': 'Step out of the attack.', '10b': 'The bishop goes to g7, where it attacks e5.' } },
  { id: 'bs-bd3', opening: 'black-scotch', name: '5.Nxc6 and 6.Bd3', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 Bd3 d5 exd5 cxd5 O-O Be7 Nc3 O-O',
    slips: { '4b': { Nxd4: nxd4, Qf6: qf6 } },
    notes: { '6b': 'White was slow, so take the centre.', '9b': 'Equal, with easy development. Next come ...c6 and ...Bg4.' } },
  { id: 'bs-bc4-e5', opening: 'black-scotch', name: 'Scotch Gambit, 5.e5', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Bc4 Nf6 e5 d5 Bb5 Ne4 Nxd4 Bd7 Bxc6 bxc6 O-O Bc5',
    slips: { '4b': { h6: 'That spends a move on a pawn while White castles. Develop with 4...Nf6.' }, '5b': { Ng8: "Don't go back. Hit the bishop with 5...d5." } },
    notes: { '4b': 'Develop and attack e4.', '5b': 'The key move: your pawn attacks the bishop, so your knight has time.', '6b': 'A strong square for the knight.', '9b': 'You have active pieces and a pair of bishops.' } },
  { id: 'bs-bc4-oo', opening: 'black-scotch', name: 'Scotch Gambit, 5.O-O', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Bc4 Nf6 O-O Nxe4 Re1 d5 Bxd5 Qxd5 Nc3 Qa5 Nxe4 Be6',
    slips: { '4b': { h6: 'That spends a move on a pawn while White castles. Develop with 4...Nf6.' } },
    notes: { '5b': 'Take it. You can give the piece back safely.', '6b': 'Protect the knight.', '7b': 'White wins the piece back next, because the queen has to move.', '8b': 'The queen is safe here.', '9b': 'Block the e-file, then castle long. You are a pawn up.' } },

  // White against the Scandinavian
  { id: 'sc-qa5', opening: 'white-scandi', name: '3...Qa5', moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 Bf5 Bc4 e6 Bd2 c6 O-O',
    slips: { '4w': { Qe2: qe2 }, '5w': { Qe2: qe2 }, '6w': { Qe2: qe2 } },
    notes: { '3w': 'You develop with an attack on the queen.', '4w': 'Take the centre and open the c1 bishop.', '7w': 'The knight on c3 can now jump and uncover an attack on the queen.', '8w': 'Safe king, more space, and your pieces are out.' } },
  { id: 'sc-qd8', opening: 'white-scandi', name: '3...Qd8', moves: 'e4 d5 exd5 Qxd5 Nc3 Qd8 d4 Nf6 Nf3 Bg4 h3 Bxf3 Qxf3 c6 Be3 e6 Bd3',
    slips: { '4w': { Qe2: qe2 }, '5w': { Qe2: qe2 } },
    notes: { '4w': 'Black has spent three moves on the queen. Take the centre.', '6w': 'Ask the bishop what it wants to do.', '7w': 'You have the pair of bishops and a lead in development.', '9w': 'You can castle on either side.' } },
  { id: 'sc-qe6', opening: 'white-scandi', name: '3...Qe6+', moves: 'e4 d5 exd5 Qxd5 Nc3 Qe6+ Be2 Nf6 d4 c6 Nf3 g6 O-O Bg7 Re1 O-O Bf4',
    slips: { '4w': { Qe2: 'Trading queens throws away your lead in development. Block with the bishop.', Nge2: 'That blocks your own bishop. Use Be2.' } },
    notes: { '4w': 'Block with the bishop. Now you can castle.', '7w': 'Your king is safe and the rook is ready for e1.', '8w': 'The rook faces the queen. Moving the e2 bishop will uncover an attack on it.' } },
  { id: 'sc-qe5', opening: 'white-scandi', name: '3...Qe5+', moves: 'e4 d5 exd5 Qxd5 Nc3 Qe5+ Be2 c6 Nf3 Qc7 d4 Nf6 O-O Bf5 Ne5',
    slips: { '4w': { Qe2: 'Trading queens throws away your lead in development. Block with the bishop.' } },
    notes: { '4w': 'Block with the bishop.', '5w': 'Another free move by hitting the queen.', '8w': 'The knight stands well here, and Bf4 comes next.' } },
  { id: 'sc-nf6', opening: 'white-scandi', name: '2...Nf6', moves: 'e4 d5 exd5 Nf6 d4 Nxd5 Nf3 g6 c4 Nb6 Nc3 Bg7 h3 O-O Be3',
    notes: { '3w': "Don't hold on to the pawn. Take the centre.", '5w': 'Push the knight back and gain space.', '7w': 'Stops ...Bg4, which would put pressure on d4.', '8w': 'A big centre and easy moves.' } },

  // Black, Italian with 3...f5
  { id: 'it-d3-ng5', opening: 'black-italian', name: '4.d3 Nf6 5.Ng5', moves: 'e4 e5 Nf3 Nc6 Bc4 f5 d3 Nf6 Ng5 d5 exd5 Na5 Bb5+ c6 dxc6 bxc6 Ba4 Bd6',
    slips: { '4b': { fxe4: 'That opens the position for White, who gets easy development. Keep the pawn on f5 and play 4...Nf6.' }, '6b': { Nxd5: 'White can sacrifice on f7 and drag your king out. Move the c6 knight and hit the bishop.' } },
    notes: { '4b': 'Keep the pawn on f5 and develop.', '5b': 'Block the attack on f7.', '6b': 'Hit the bishop.', '7b': 'A pawn for quick development.', '9b': 'You are a pawn down, with a strong centre and active pieces. Castle next.' } },
  { id: 'it-d3-oo', opening: 'black-italian', name: '4.d3 Nf6 5.O-O', moves: 'e4 e5 Nf3 Nc6 Bc4 f5 d3 Nf6 O-O Bc5 Nc3 d6 Bg5 Na5',
    slips: { '4b': { fxe4: 'That opens the position for White, who gets easy development. Keep the pawn on f5 and play 4...Nf6.' } },
    notes: { '4b': 'Keep the pawn on f5 and develop.', '5b': 'An active square, aiming at f2.', '7b': "Go after White's best attacking piece. White is a little better, but you have real play." } },
  { id: 'it-exf5-qe2', opening: 'black-italian', name: '4.exf5 e4 5.Qe2', moves: 'e4 e5 Nf3 Nc6 Bc4 f5 exf5 e4 Qe2 Qe7 Ng1 Nf6 Nc3 Nd4 Qd1 d5',
    slips: { '5b': { d5: 'White answers 6.d3 and breaks up your centre. Protect the pawn with 5...Qe7.' } },
    notes: { '4b': 'Push, and the knight has to move.', '5b': 'Protect e4. The knight on f3 still has to go.', '7b': 'Hits the queen and c2.', '8b': 'You own the centre and White has not started developing.' } },
  { id: 'it-exf5-ng1', opening: 'black-italian', name: '4.exf5 e4 5.Ng1', moves: 'e4 e5 Nf3 Nc6 Bc4 f5 exf5 e4 Ng1 d5 Bb3 Bxf5 Ne2 Bd6 d4 exd3 cxd3 Qh4',
    notes: { '5b': 'Take the centre with an attack on the bishop.', '6b': 'You have your pawn back and a big lead.', '7b': 'Points at the white king.', '8b': 'Take en passant and open lines while White is behind.', '9b': 'Queen and bishop both aim at h2. If White castles, ...Qxh2 is mate.' } },
  { id: 'it-exf5-nd4', opening: 'black-italian', name: '4.exf5 e4 5.Nd4', moves: 'e4 e5 Nf3 Nc6 Bc4 f5 exf5 e4 Nd4 Nf6 Nxc6 bxc6 O-O d5 Be2 Bxf5',
    notes: { '5b': 'Protect e4 and develop.', '6b': 'Take towards the centre.', '8b': 'You have the pawn back and a strong centre.' } },
  { id: 'it-nc3', opening: 'black-italian', name: '4.Nc3', moves: 'e4 e5 Nf3 Nc6 Bc4 f5 Nc3 fxe4 Nxe4 d5 Bxd5 Qxd5 Nc3 Qd6 O-O Bg4',
    slips: { '5b': { Nf6: 'Good enough, but there is a stronger move: a pawn can attack two pieces.' } },
    notes: { '4b': 'Here taking is right.', '5b': 'A fork. The pawn attacks the bishop and the knight.', '6b': 'You have won a piece for a pawn.', '8b': 'Pin the knight, then castle long and use your extra piece.' } },
  { id: 'it-d4', opening: 'black-italian', name: '4.d4', moves: 'e4 e5 Nf3 Nc6 Bc4 f5 d4 exd4 e5 d6 exd6 Qxd6 O-O Be7 Re1 Bd7',
    slips: { '4b': { fxe4: 'White takes on e5 with the knight and gets a strong attack. Take the d4 pawn instead.' } },
    notes: { '4b': "This is White's best try. Take on d4, not e4.", '5b': "Break up White's centre.", '8b': 'White is better here, so be quick: castle long and hold on to the extra pawn.' } },

  // White against the Sicilian
  { id: 'si-d5', opening: 'white-sicilian', name: '2...Nc6 3.c3 d5', moves: 'e4 c5 Nf3 Nc6 c3 d5 exd5 Qxd5 d4 Nf6 Be2 e6 O-O cxd4 cxd4 Be7 Nc3',
    notes: { '3w': 'Prepares d4, so you can take back with a pawn.', '5w': 'Your centre. The knight cannot come to c3 yet, so develop the other pieces first.', '9w': 'Now it can, with an attack on the queen.' } },
  { id: 'si-nf6', opening: 'white-sicilian', name: '2...Nc6 3.c3 Nf6', moves: 'e4 c5 Nf3 Nc6 c3 Nf6 e5 Nd5 d4 cxd4 cxd4 d6 Bc4 Nb6 Bb5 dxe5 Nxe5',
    notes: { '4w': 'Chase the knight.', '5w': 'Build the centre.', '8w': 'The pin makes it harder for Black to attack d4.', '9w': 'The knight joins the pressure on c6.' } },
  { id: 'si-d6', opening: 'white-sicilian', name: '2...Nc6 3.c3 d6', moves: 'e4 c5 Nf3 Nc6 c3 d6 d4 cxd4 cxd4 Nf6 Nc3 g6 h3 Bg7 Be3 O-O Bd3',
    notes: { '5w': 'You have the full centre.', '7w': 'Stops ...Bg4.', '9w': 'Castle next. You have more space and easy moves.' } },
  { id: 'si-trap', opening: 'white-sicilian', name: 'Trap: 5...Bg4 6.d5 Ne5', moves: 'e4 c5 Nf3 Nc6 c3 d6 d4 cxd4 cxd4 Bg4 d5 Ne5 Nxe5 Bxd1 Bb5+ Qd7 Bxd7+ Kd8 Nxf7+ Kxd7 Kxd1',
    notes: { '6w': 'Push and hit the knight.', '7w': 'Yes, give up the queen!', '8w': 'Check, and Black has to give the queen back.', '11w': 'You come out far ahead in material.' } },
  { id: 'si-2d6', opening: 'white-sicilian', name: '2...d6 3.c3', moves: 'e4 c5 Nf3 d6 c3 Nf6 Be2 g6 O-O Bg7 Re1 O-O Bf1',
    slips: { '4w': { e5: 'Too early. Black takes and your centre is gone.' } },
    notes: { '4w': 'e4 is safe: 4...Nxe4 loses the knight to 5.Qa4+.', '7w': 'The bishop makes room for the rook. Play d4 next.' } },
  { id: 'si-2d6-trap', opening: 'white-sicilian', name: 'Trap: 4...Nxe4', moves: 'e4 c5 Nf3 d6 c3 Nf6 Be2 Nxe4 Qa4+ Nc6 Qxe4',
    notes: { '4w': 'Offers the e4 pawn.', '5w': 'Check, and the queen also attacks e4.', '6w': 'You have won a knight for a pawn.' } },
  { id: 'si-e6', opening: 'white-sicilian', name: '2...e6 3.c3', moves: 'e4 c5 Nf3 e6 c3 Nc6 d4 cxd4 cxd4 d5 e5 Nge7 Nc3 Nf5 Bb5 Bb4 O-O',
    notes: { '4w': 'Take the centre.', '6w': 'Gain space.', '8w': 'Pin the knight that attacks d4.', '9w': 'Your king is safe and you keep more space.' } },

  // White, Scotch
  { id: 'wc-nf6', opening: 'white-scotch', name: '4...Nxd4 5.Qxd4 Nf6', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nxd4 Qxd4 Nf6 e5 c5 Qe3 Nd5 Qe4 Nb6 Nc3',
    slips: { '6w': { Nc3: 'Good, but 6.e5 is stronger because it chases the knight at once.' }, '7w': { Qd3: 'Keep protecting e5. Use e3.', Qc3: 'Black hits the queen with ...Nd5. Use e3.' } },
    notes: { '5w': 'Your queen is strong here because no knight can chase it.', '6w': 'Chase the knight.', '7w': 'Pins nothing yet, but e5 is protected.', '9w': 'You have space and a lead in development.' } },
  { id: 'wc-d6', opening: 'white-scotch', name: '4...Nxd4 5.Qxd4 d6', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nxd4 Qxd4 d6 Be3 Nf6 Nc3 Be7 O-O-O O-O f3',
    notes: { '6w': 'Develop and get ready to castle long.', '8w': 'Kings on opposite sides: attack with your g- and h-pawns.', '9w': 'Supports e4 and prepares g4.' } },
  { id: 'wc-bc5', opening: 'white-scotch', name: '4...Bc5', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 Nb3 Bb6 Nc3 Nf6 Qe2 O-O Bg5 h6 Bh4 d6 O-O-O',
    notes: { '5w': 'Step out of the attack and hit the bishop.', '7w': 'Protects e4 and clears the way to castle long.', '10w': 'Black finds it hard to get out of the pin.' } },
  { id: 'wc-4nf6', opening: 'white-scotch', name: '4...Nf6', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7 Qe2 Nd5 c4 Nb6 Nc3 Qe6 Qe4',
    notes: { '5w': 'Trade first, then push.', '6w': 'Chase the knight.', '7w': 'The only good way to keep e5.', '8w': 'Chase it again.', '10w': 'Frees your bishop and holds the centre.' } },
  { id: 'wc-2d6', opening: 'white-scotch', name: '2...d6', moves: 'e4 e5 Nf3 d6 d4 exd4 Nxd4 Nf6 Nc3 Be7 Be2 O-O O-O Re8 Re1',
    notes: { '3w': 'The same plan works here.', '7w': 'More space and an easy game.' } },

  // White against the French
  { id: 'fr-nf6', opening: 'white-french', name: '3...Nf6', moves: 'e4 e6 Nc3 d5 d4 Nf6 e5 Nfd7 f4 c5 Nf3 Nc6 Be3 a6 Qd2',
    notes: { '3w': 'Two pawns in the centre.', '4w': 'Gain space and push the knight away.', '5w': 'Support e5.', '7w': 'Protect d4.', '8w': 'You can castle on either side and attack.' } },
  { id: 'fr-bb4', opening: 'white-french', name: '3...Bb4', moves: 'e4 e6 Nc3 d5 d4 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7 Nf3 Nbc6 a4',
    notes: { '4w': 'Gain space.', '5w': 'Make the bishop decide.', '6w': "Your pawns are doubled, but Black's dark squares are weak.", '8w': 'Stops ...Qa5-a4 and lets your bishop come to a3.' } },
  { id: 'fr-dxe4', opening: 'white-french', name: '3...dxe4', moves: 'e4 e6 Nc3 d5 d4 dxe4 Nxe4 Nd7 Nf3 Ngf6 Nxf6+ Nxf6 Bd3 c5 dxc5 Bxc5 Qe2',
    notes: { '4w': 'Your knight is strong in the centre.', '7w': 'Aims at the kingside.', '9w': 'You can castle on either side.' } },

  // White against the Caro-Kann
  { id: 'ca-bf5', opening: 'white-caro', name: '4...Bf5', moves: 'e4 c6 Nc3 d5 d4 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7 Bd3 Bxd3 Qxd3',
    notes: { '5w': 'Hit the bishop.', '6w': 'Threatens to trap the bishop with h5.', '8w': 'Gain space and keep the bishop shut in.', '10w': 'You are ahead in development and can castle long.' } },
  { id: 'ca-nf6', opening: 'white-caro', name: '4...Nf6', moves: 'e4 c6 Nc3 d5 d4 dxe4 Nxe4 Nf6 Nxf6+ exf6 c3 Bd6 Bd3 O-O Qc2 Re8+ Ne2',
    notes: { '5w': "Damage Black's pawns.", '6w': 'Hold the centre.', '8w': 'Attack h7 and get ready to castle long.', '9w': 'A solid block. You can castle on either side.' } },
  { id: 'ca-exchange', opening: 'white-caro', name: '4...Nd7', moves: 'e4 c6 Nc3 d5 d4 dxe4 Nxe4 Nd7 Nf3 Ngf6 Nxf6+ Nxf6 Bc4 Bf5 O-O e6 c3',
    notes: { '6w': 'Trade before Black gets comfortable.', '7w': 'Aim at f7.', '9w': 'Your centre is solid and your king is safe.' } },

  // Black against the Ruy Lopez
  { id: 'ru-oo', opening: 'black-ruy', name: '4.O-O', moves: 'e4 e5 Nf3 Nc6 Bb5 d6 O-O Bd7 d4 Nf6 Nc3 exd4 Nxd4 Be7 Re1 O-O',
    slips: { '3b': { Bd6: 'The bishop blocks your own d-pawn. Hold e5 with 3...d6.' } },
    notes: { '3b': 'Hold e5 with a pawn.', '4b': 'Break the pin.', '8b': 'Solid, with your king safe.' } },
  { id: 'ru-d4', opening: 'black-ruy', name: '4.d4', moves: 'e4 e5 Nf3 Nc6 Bb5 d6 d4 Bd7 Nc3 Nf6 O-O exd4 Nxd4 Be7 Bg5 O-O',
    slips: { '3b': { Bd6: 'The bishop blocks your own d-pawn. Hold e5 with 3...d6.' } },
    notes: { '4b': 'Break the pin so your knight can take part.', '6b': 'Release the tension at the right moment.', '8b': 'A little less space, but no weaknesses.' } },
  { id: 'ru-bxc6', opening: 'black-ruy', name: '4.Bxc6+', moves: 'e4 e5 Nf3 Nc6 Bb5 d6 Bxc6+ bxc6 O-O Nf6 d3 Be7 Nc3 O-O',
    slips: { '3b': { Bd6: 'The bishop blocks your own d-pawn. Hold e5 with 3...d6.' } },
    notes: { '4b': 'You have the pair of bishops and a strong centre.', '7b': 'Equal. Look for ...c5 or ...d5 later.' } },

  // Black against 1.d4
  { id: 'd4-london', opening: 'black-d4', name: 'London, 2.Bf4', moves: 'd4 d5 Bf4 e6 e3 Bd6 Bg3 Nf6 Nf3 O-O Bd3 c5 c3 Nc6 Nbd2 b6',
    notes: { '3b': "Offer to trade White's best bishop.", '6b': 'Hit the centre. This is what makes your position active.', '8b': 'Next, ...Bb7. You are fully equal.' } },
  { id: 'd4-nc3', opening: 'black-d4', name: '2.Nc3 and 3.Bf4', moves: 'd4 d5 Nc3 Nf6 Bf4 e6 e3 Bb4 Bd3 c5 Nf3 c4 Be2 Ne4',
    notes: { '4b': 'Pin the knight on c3.', '5b': "White's knight blocks the c-pawn, so this break is strong.", '6b': 'Gain space by hitting the bishop.', '7b': 'Pile up on the pinned knight. You are better.' } },
  { id: 'd4-nb5', opening: 'black-d4', name: '2.Nc3 and 4.Nb5', moves: 'd4 d5 Nc3 Nf6 Bf4 e6 Nb5 Na6 e3 Be7 Nf3 O-O',
    slips: { '4b': { Bd6: 'White takes on d6 with a good game. Guard c7 with the knight instead.' } },
    notes: { '4b': 'Guards c7. The knight on b5 is soon pushed back by ...c6.', '6b': 'You are safe, and ...c6 comes next.' } },
  { id: 'd4-qgd', opening: 'black-d4', name: "Queen's Gambit, 4.Bg5", moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6',
    slips: { '2b': { dxc4: "Taking gives White the centre. Hold it with 2...e6." } },
    notes: { '2b': 'Hold the centre.', '4b': 'Break the pin.', '7b': 'The bishop goes to b7, where it works on the long diagonal.' } },
  { id: 'd4-exchange', opening: 'black-d4', name: "Queen's Gambit, 4.cxd5", moves: 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 Be7 e3 O-O Bd3 c6 Nf3 Nbd7',
    slips: { '2b': { dxc4: "Taking gives White the centre. Hold it with 2...e6." } },
    notes: { '4b': 'Your other bishop is now free.', '7b': 'Hold d5.', '8b': 'Solid. Next, ...Re8 and ...Nf8.' } },
  { id: 'd4-nf3', opening: 'black-d4', name: '2.Nf3 and 3.e3', moves: 'd4 d5 Nf3 e6 e3 Nf6 Bd3 c5 c3 Nc6 Nbd2 Bd6 O-O O-O',
    notes: { '4b': 'Hit the centre before White plays e4.', '7b': 'Equal. If White takes on c5, take back with the bishop.' } },

  // Early attacks after 1.e4 e5
  { id: 'ea-kg', opening: 'black-early', name: "King's Gambit, 4.Bc4", moves: 'e4 e5 f4 exf4 Nf3 g5 Bc4 Bg7 O-O d6 d4 h6 c3 Nc6',
    notes: { '2b': 'Take the pawn.', '3b': 'Protect it, and get ready to chase the knight.', '4b': 'The bishop guards the kingside.', '6b': 'Now g5 is solid.', '7b': 'You are a pawn up with a sound position.' } },
  { id: 'ea-kg-h4', opening: 'black-early', name: "King's Gambit, 4.h4", moves: 'e4 e5 f4 exf4 Nf3 g5 h4 g4 Ne5 Nf6 d4 d6 Nd3 Nxe4 Bxf4 Bg7',
    notes: { '4b': 'Push on. The knight has to move.', '5b': 'Develop and attack e4.', '6b': 'Send the knight back.', '7b': 'Win a second pawn.', '8b': 'White gets one pawn back, and your bishop hits d4.' } },
  { id: 'ea-kg-win', opening: 'black-early', name: "King's Gambit: the free win", moves: 'e4 e5 f4 Nc6 fxe5 Qh4+ g3 Qxe4+ Qe2 Qxh1 Nf3 d5',
    slips: { '3b': { Nxe5: 'There is much more here. Look for a check.' } },
    notes: { '2b': '2...exf4 is the main move, but if you play this, know the trap.', '3b': 'Check! White has no good answer.', '4b': 'Check again, and the rook on h1 is attacked too.', '5b': 'You have won a rook.', '6b': 'Gets your pieces out before White can trap the queen.' } },
  { id: 'ea-qh5', opening: 'black-early', name: 'Early queen, 2.Qh5', moves: 'e4 e5 Qh5 Nc6 Bc4 g6 Qf3 Nf6 Ne2 Bg7 d3 d6 O-O O-O',
    slips: { '3b': { Qf6: 'It stops mate, but your queen gets in the way. Attack the white queen with 3...g6.', Nf6: 'That allows 4.Qxf7 mate!' } },
    notes: { '2b': 'Protect e5.', '3b': 'Stops mate and attacks the queen.', '4b': 'Blocks the second mate threat.', '7b': 'You are developed and White has wasted time.' } },
  { id: 'ea-d3', opening: 'black-early', name: 'Slow 2.d3', moves: 'e4 e5 d3 Nc6 Nf3 Nf6 Be2 d5 exd5 Nxd5 O-O Be7 Re1 O-O',
    notes: { '4b': 'White was slow, so take the centre.', '7b': 'You have more space and an easy game.' } },
];

/** 0 -> '1w', 1 -> '1b', 2 -> '2w'... */
export const keyOf = ply => (ply >> 1) + 1 + (ply % 2 ? 'b' : 'w');
