<p align="center">
  <img src="public/pieces/wn.png" alt="" width="96" />
</p>

<h1 align="center">Chezzay</h1>

<p align="center">
  <em>Chess at an old club table, with arcade sound effects.</em><br />
  Runs entirely in your browser. No accounts, no ads, no tracking, no internet needed.
</p>

<p align="center">
  <a href="https://github.com/Lakkitha/Chezzay/actions/workflows/ci.yml"><img src="https://github.com/Lakkitha/Chezzay/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
  <a href="https://github.com/Lakkitha/Chezzay/releases/latest"><img src="https://img.shields.io/github/v/release/Lakkitha/Chezzay?label=release" alt="Latest release" /></a>
</p>

---

## The look: a chess club with arcade sounds

Chezzay is styled after an old chess club: the kind with a felt-covered table, brass lamps, and a pencil score sheet next to the board. Then we gave it the sound of an arcade cabinet.

On the start screen, **Pieces and board** offers two sets:

- **Classic**: smooth, rounded pieces on a sage and cream board.
- **Retro arcade**: pixel-art pieces and a pixel board. A captured piece blinks out and explodes in an 8-frame pixel burst.

The game remembers which set you chose.

| What you see | What it's based on |
| --- | --- |
| Deep green background `#24463c` | The green felt (baize) on a club table |
| Sage and cream board | A vinyl roll-up tournament board |
| Brass accents `#dca63a` | Lamp fittings and trophy plates |
| A paper score sheet, set in **Besley** | A pencil-and-paper move record. Besley is a slab serif from old printing |
| Labels in **Archivo** | Plain lettering, like a club noticeboard |

### The sounds

The game has **no audio files**. The browser plays every sound itself, the way old sound chips did, from a short table of notes written as square, sawtooth, triangle and noise waves in [`src/audio/sounds.ts`](src/audio/sounds.ts). Every piece has its own sound:

| Move | Sound |
| --- | --- |
| ♙ Pawn | a short hop |
| ♘ Knight | a gallop |
| ♗ Bishop | a swoop up the diagonal |
| ♖ Rook | two heavy stomps |
| ♕ Queen | a quick sparkle upwards |
| ♔ King | slow and grand |
| Capture | a laser zap and a crunch. The bigger the piece taken, the higher and longer the zap |
| Castling, en passant, promotion | each has its own little fanfare |
| Check, win, lose, draw | what you'd expect, in 8-bit |
| Under 10 seconds on the clock | three quick warning pips |
| Achievement unlocked | a coin-box chime |

You can turn sound off on the start screen. Chezzay remembers your choice.

## What it does

- **Play the computer** at five levels, from *Beginner* (looks one move ahead and often gets it wrong) to *Maximum* (thinks for up to three seconds a move).
- **Play a friend** on the same screen. The side you pick sits at the bottom.
- **Learn the openings as you play.** The score sheet names your opening as you go, from 3,865 known positions (ECO codes included). It marks gambits, and says when you've gone *out of book*.
- **Use a chess clock** when playing a friend. Choose from 1+0 up to 30+0: minutes each, plus seconds added per move. You can pause the clocks. If your time runs out you lose, unless your opponent has too few pieces left to checkmate, which makes it a draw.
- **See captured pieces and who's ahead.** Each player's row shows the pieces they've taken, plus a "+3"-style material lead.
- **Resign or offer a draw.** A friend can accept or decline a draw offer. The computer looks at the position before it answers, and it never accepts a draw while it's winning.
- **Review the game afterwards.** The engine goes through every move and marks it on the score sheet like a coach with a pencil:
  - `??` for a blunder, `?` for a mistake, `?!` for an inaccuracy, and a rare `!` for a move that really had to be found
  - which move it would have played instead
  - a summary for each side
  - a graph of who was ahead, which you can click to jump to that move
- **Keep a record and earn achievements.** "Your record" on the start screen shows your wins, draws and losses against each level, your best run of wins, and your games with a friend. There are also 20 achievements, from capturing en passant to beating Maximum, each unlocked with its own chiptune jingle. Everything stays in your browser.
- **Look back and replay** any earlier position in the game.
- **Undo**, if you allow it when you start the game.
- **Every rule of chess** is built in: castling, en passant, promotion, and draws by stalemate, too few pieces to mate, threefold and fivefold repetition, and the 50- and 75-move rules.
- **Your game survives a reload.** The game in progress is saved in your browser, and nowhere else.

### Privacy

The page's Content-Security-Policy stops the browser from connecting to anything except the app's own files. That covers the chess engine too, so nothing you play ever leaves your machine. Pull the network cable and it still works.

## Play it

### From a release (no Node needed)

1. Download the `.zip` from the [latest release](https://github.com/Lakkitha/Chezzay/releases/latest) and unzip it.
2. Serve the folder with any static file server, for example:
   ```sh
   npx serve chezzay-v0.3.1
   # or
   python -m http.server --directory chezzay-v0.3.1 8080
   ```
3. Open the address it prints.

> Opening `index.html` by double-clicking won't work. Browsers don't run module scripts or web workers from `file://`.

### From source

You'll need **Node.js 22** or newer.

```sh
git clone https://github.com/Lakkitha/Chezzay.git
cd Chezzay
npm install
npm start          # dev server, opens your browser
```

| Script | What it does |
| --- | --- |
| `npm start` | Dev server, opens a browser tab |
| `npm run dev` | Dev server without opening a tab |
| `npm test` | Runs the test suite (Vitest). The engine match test takes a couple of minutes |
| `npm run build` | Typechecks, builds the game into `dist/`, and adds the licenses |
| `npm run preview` | Serves the built `dist/` |
| `npm run openings` | Rebuilds `src/data/openings.json` from `data/openings-tsv/` |

## How it works

```
src/
├── core/      the rules: board, legal moves, check, mate and draws, opening detection, material
├── engine/    the computer opponent and the post-game analysis
│   └── minimax/   search, evaluation, piece-square tables, and a web worker to run it
├── app/       game state (Zustand), the chess clock, move review, piece set choice, saving to localStorage
├── audio/     the sound table and the synthesiser that plays it
└── ui/        React components: board, score sheet, players and clocks, review panel, setup

public/
├── pieces/, board.png   the classic set
└── retro/               the retro arcade set and the capture burst
```

**The engine** is a minimax search with alpha-beta pruning. It looks ahead and assumes both sides play their best, and it skips any line that can't change the answer. It remembers positions it has already searched, so it never searches one twice. It runs in a Web Worker, so the board stays responsive while it thinks. Each difficulty level sets how deep it looks and how long it thinks. The lower levels also add some random error ("noise") to its judgment, so it makes human-looking mistakes:

| Level | Depth | Time per move | Noise |
| --- | --- | --- | --- |
| Beginner | 1 | 0.3 s | lots |
| Easy | 2 | 0.5 s | some |
| Medium | 3 | 0.8 s | a little |
| Hard | up to 30 | 1 s | none |
| Maximum | up to 30 | 3 s | none |

**The review** runs the same engine in its own worker, at about a fifth of a second per position. A 40-move game takes about 20 seconds. Each move is scored by how much worse it left the position than the engine's best move would have. Past about four pawns either way, each extra pawn counts for less, so missing a quick mate when you're already a rook up isn't marked as a blunder. Because each search has a time limit, a move's mark can occasionally differ between two reviews of the same game.

**The opening book** comes from the lichess opening lists in `data/openings-tsv/`. `npm run openings` replays every line and stores where it ends, so the game can name an opening even when the moves came in a different order.

## Releases

Releases are built automatically. To ship a new version:

```sh
npm version patch        # or minor / major: updates package.json and creates the tag
git push --follow-tags
```

Pushing a `v*.*.*` tag runs the [release workflow](.github/workflows/release.yml), which:

1. checks that the tag matches the version in `package.json`
2. runs the tests and builds the game
3. publishes a GitHub Release with `chezzay-vX.Y.Z.zip`, a `.tar.gz` and `SHA256SUMS.txt`, plus release notes generated from the merged PRs

## Contributing

Every push to `main` and every pull request runs [CI](.github/workflows/ci.yml), which:

- checks that `src/data/openings.json` still matches its source TSVs
- runs the full test suite
- typechecks and builds, and uploads the build so you can try it

Dependabot opens one grouped update PR a month for npm packages and one for GitHub Actions. The PR template has a short checklist.

## Credits

- Opening names and lines: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0)
- Move legality for the game itself: [chess.js](https://github.com/jhlywa/chess.js) (the computer opponent has its own move generator)
- Fonts: [Besley](https://fonts.google.com/specimen/Besley) and [Archivo](https://fonts.google.com/specimen/Archivo), bundled through Fontsource, so nothing loads from a font CDN

## License

[MIT](LICENSE). The libraries and fonts listed above keep their own licenses, which ship with the built game in `THIRD-PARTY-NOTICES.txt`.
