# Blackjack Basic Strategy Trainer

A blackjack trainer that grades every decision against perfect basic strategy,
stores stats in a local SQLite database, and shows which chart cells you still need to drill.

---

## Quick start

Requires **Node.js 22.5 or newer** (for built-in `node:sqlite`). Nothing else — no `npm install`.

```bash
npm start
```

Then open **http://localhost:3000**

## How to play

The bet is always $10 — you don't change it. Press **Space** and play:

| Key | Action |
|-----|--------|
| `Space` | Deal a new hand |
| `↑` | Hit |
| `←` | Stand |
| `→` | Double |
| `↓` | Split |
| `C` | Open / close the strategy chart |
| `M` | Open the mistake log |
| `Esc` | Close the open panel |

After every decision, the center of the table shows whether you were correct, and if not — what the book says.
The top bar shows balance, session accuracy, streak, and cards left in the shoe.

The goal is not to win money — the goal is **100% accuracy**. Money is just for feel.

---

# Full reference

## What the screen shows

Under each of your hands you'll see **live odds**: chance to win, push, and lose.
They're computed exactly (recursively) with an infinite-deck approximation: the dealer plays S17, and the rest of your hand is assumed to follow basic strategy. Splitting is not modelled in those odds.

When a practice mode other than **Random** is on, the **Cards left** counter is hidden — those modes build the starting cards on purpose instead of drawing them from the shoe, so the count would be misleading.

## Practice modes

In Settings (⚙) choose what hands you get dealt:

| Mode | What you get |
|------|--------------|
| Random | Normal deals from the shoe |
| Soft hands | Soft hands only (A,2 … A,9) |
| Hard totals | Hard totals only (8–17) |
| Pairs | Pairs only |
| Custom | Only the chart cells you've marked |

## Strategy chart and weak spots

The chart (`C`) is generated **from the same functions** that grade your decisions, so it cannot disagree with them.

- **My accuracy** — heat map: each cell shows your accuracy and attempt count.
  Red = weak, green = solid, dot = not played yet.
- **Click cells** — mark them as a drill; with *Custom* mode, only those are dealt.
- **Select weak cells** — selects every cell below the chosen accuracy threshold, plus every unplayed cell, and turns on *Custom* mode.

While the chart is open, gameplay keys do nothing — so you can't play blind behind the overlay.

## Mistake log

The ⚠ button (or `M`) shows the **last 20 mistakes**: when, your hand, the dealer upcard, what you played, and what the book said. The list is loaded from the database, so it survives between sessions.
A red dot appears on the button when the log has entries.

## Settings

- **Practice mode** — which hands to deal (see above).
- **Strategy feedback** — whether to grade every decision.
- **Show hand totals** — turn off to practice counting totals yourself.
- **Deal speed** — how fast cards fly out (0.5x–2.5x); also affects dealer pace.
- **Sound volume** — card and win sounds.
- **Reset history** — deletes **all** recorded history: all-time accuracy, the chart heat map, and the mistake log. Click twice to confirm.

You can click the balance and accuracy chips in the top bar: balance resets to $100; accuracy clears **only this session's** counter — database history stays.

## Table rules

- 6 decks; reshuffle when less than 25% of the shoe remains
- Dealer stands on all 17 (S17) and peeks for blackjack under Ace or ten-value
- Blackjack pays 3:2
- Double on any 2 cards, including after split (DAS)
- Split up to 4 hands; split aces get one card each
- **No surrender** — so the strategy chart has no surrender section either

## How the code works

The browser side is ES modules with no build step. Entry point: `js/game.js`.

| File | Responsibility |
|------|----------------|
| `index.html` | Structure: table, controls, chart, two modals |
| `css/style.css` | All styling via CSS variables |
| `js/cards.js` | Cards, hand totals, shoe — single source of card math |
| `js/state.js` | Table rules (`SETTINGS`) and mutable game state (`state`) |
| `js/dom.js` | One place for all DOM lookups |
| `js/settings.js` | Player preferences in `localStorage` |
| `js/api.js` | Server requests; without a server, play still works (no persistence) |
| `js/sound.js` | Sounds via Web Audio |
| `js/strategy.js` | Basic strategy — pure logic, no DOM |
| `js/odds.js` | Win / push / lose probabilities |
| `js/chart.js` | Strategy chart, drill selection, accuracy overlay |
| `js/mistakes.js` | Mistake log UI |
| `js/game.js` | Game flow, rendering, events, startup |
| `server.js` | Static files + JSON API + SQLite |
| `test_strategy.js` | Strategy and hand-total tests |

Key detail: `strategy.js` is pure logic with no DOM, so the same functions grade decisions, build the chart, and drive the odds engine.
Which chart cell a decision is stored under is decided by `chartCellForHand`: pairs first (if still splittable), then soft totals (`A,A` that can no longer be split is the soft 12 row), then hard totals.

## API

| Method | Path | What it does |
|--------|------|--------------|
| `GET` | `/api/state` | Balance, all-time stats, streak, and per-cell accuracy |
| `GET` | `/api/mistakes?limit=20` | Recent mistakes |
| `POST` | `/api/decision` | Records one decision and updates streak |
| `POST` | `/api/balance` | Saves balance |
| `POST` | `/api/reset-history` | Deletes all decisions and resets streak |

All POST bodies are validated (section, row, upcard, action); bad requests get `400` with a message. The server only serves `index.html` and the `css/`, `js/`, `assets/` directories —
`server.js`, `package.json`, and `trainer.db` are not reachable over HTTP.

## Database

`trainer.db` is created on first run (not in git).

- `decisions` — one row per decision: `section`, `row`, `up`, `action`, `optimal`,
  `correct`, `hand`, `dealer`, `created_at`
- `kv` — small values: `balance`, `streak`

Schema upgrades run automatically: older databases get `hand` and `dealer` columns,
and leftover `surrender` section rows are deleted.

## Tests

```bash
npm test
```

About 100 cases: hand totals, hard and soft totals, pairs, DAS, and situations where double or split is no longer allowed.
