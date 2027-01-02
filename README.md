# Opening Trainer

Finds the first opening mistake in each of your Chess.com games, records the move you
should have played, and drills you on it, weighted by how often you face each position.

## Run it

Needs [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run dev
```

Open the address it prints, enter your Chess.com username on the **Games** page and import.
No password is needed; only public, finished games are read.

## Put it online

`npm run build` makes a static site in `dist/` that any web host can serve. Here,
`.github/workflows/publish.yml` puts every change to `main` on GitHub Pages.

On a phone, open the site and add it to your home screen **before** importing games. It then
opens full screen and works offline. On iPhones it also keeps its own storage, separate from
Safari's, and Safari may clear a website's data after a week without visits.

## How it works

The app opens on a main menu that shows what is waiting in each drill. **Settings** is there too.

**Finding mistakes.** Stockfish runs in your browser. For each of your first 6 moves it
compares your move with the best one by *win probability*. A drop of 5 points or more is a
mistake; smaller slips are left alone. The check stops
at the first mistake, so once you fix it, the next one further on gets found.

**Choosing the move to learn.** Among moves within 2 points of the best: one you already
play, then the one master players choose most, then Stockfish's favorite. You can override any of them on the **Repertoire** page.

**Building lines.** The **Repertoire** page opens on your lines. *Add lines* shows every opening as a small board, the ones you play most first, then by how often masters play them (`scripts/rank-openings.mjs`). Pinned ones stay at the top, there and on the page itself; pick one and play both
sides from there. *Practice lines* runs one opening, or all of them in turn. A line can be saved from move 6 on and run to move 12; 8 is usually enough, and the
builder says whether you have castled and brought your pieces out. **Extend** makes a saved line longer. Your moves become the answers in drills; the opening's
own moves are not set. Your opponent's moves are only followed when you **Practice** a line. Other drills
ignore them when choosing a reply, so you also meet what your lines don't cover. Removing a line puts back what it replaced.
**Gaps** lists the positions you reach most often with no move set, so you can see what to save next.
**Games** says where each game left your lines, who left them, and whether leaving cost you anything.
On each turn, one table lists the moves to choose from. Stockfish rates them and draws its best line on the board: a green arrow for the move, gray for
the reply, and pale green for the move after. It keeps looking deeper for up to 5 minutes while you stay on a position,
and the rating of your last move follows what it finds. **Take back** undoes your move and the reply to it. On your turn, **Your options** sets Stockfish's rating of each move beside how often masters and strong
amateurs (Lichess 2000–2500) choose it and how they do with it. A *Good pick* is sound, common and doesn't score clearly below average.
On your opponent's turn it shows how often they play each reply, next to your chance of facing it.
That chance, like the ones in **Gaps**, comes from Lichess players near your rating.
Under each heading is how many games its figures come from; with fewer than 30, the column is faded.
A move with fewer than 30 says how many next to its win rate, as in *won 40% of 10*, and is never a pick.
*Risky but works* marks moves Stockfish likes less that people still do clearly better with.
Turn **Stockfish** off there to work
without hints.

**Flip board.** Your own side is always at the bottom. The button with two arrows under any board turns it
around for that line or position; the next one starts from your side again.

**Positions, not move orders.** Everything is stored by position, so transpositions share
one answer.

**Reply odds.** You face each reply as often as Lichess players near your rating play it. That
rating is your average over your newest 30 games, shown in the drill options, and turned into a Lichess one
(about 450 higher for beginners, the same from 2200). Where there is nothing from
Lichess, Stockfish replies in drills. Without a token, your own games are used instead.

**Drills.**

The drill page opens on what to run and its options. Nothing starts until you press **Start**.

A drill starts from an opening your games have been through, by your usual way in: the ones you meet most, and lately, come up
most, and ones you never play don't. It then plays realistic replies, up to move 8 unless you choose another length in the options. Once
nobody's games reach the position, Stockfish picks from its best replies; you can turn that
off. When a line ends, the moves you missed are listed, each with a way to try it again.
The sign above the board says whether the drill is following moves you set. Yellow means you have
set none there, or that Stockfish picked the move; blue means it comes from games. **Save from here**
opens the line builder at that point, where you can choose to set the moves before it too, and the drill waits until you are done.
**Play on** starts a line from the position you just solved.

**Review.** Opened from **Recap**, it shows one mistake, or one move from your lines, at a time on a spaced schedule: whatever has come round again, plus
the 10 most important new mistakes and up to 10 new moves from your lines each day. You can change that number in the options.
Any move that costs less than 5 points is right, unless you set one there yourself. Then it has
to be yours, or the first moves of a line you saved.

The options, also behind the button above the board, set the color, openings and length. **More options** there switches
what gets priority: how often you face it, how costly your mistake is, how poorly you
know it. Each mode keeps its own priorities. The eval bar can be hidden there too. After a
mistake, it shows the position your move would have led to.

**Recap.** Each of your games with an opening mistake, newest first, to play through from the first move. The
opponent plays what they played. Get past your mistake and the game leaves the list for good; go wrong
anywhere and it shows the correct line, and the game comes round again. Any good move is right, unless you
set another there. Games that went the same way are played once. *All mistakes* lists them by position.

**Explanations.** Once you find the right move, one sentence says what it does on the board. After a mistake, **Show why** plays Stockfish's line out on the board. The
reset button returns to the position, and the arrows, on screen or on the keyboard, step through by hand. The reasons shown are only facts checked against that line: checkmate, undefended pieces,
double attacks, lost material and lost castling. When there is no such fact, the app says so
instead of guessing. The reasons come from `src/core/explain.ts`, tested on well-known traps.

**Browsing.** *Browse moves on the board*, at the end of the **Repertoire** page, lets you go through any line, and choose the moves the drills should use. Positions opened from **Games** and the list of mistakes use the same board. With *Auto-reply* on, the opponent answers each of your moves
by the same odds as the drills. Step back to pick a different reply. The cross next to a move you chose takes it back.

**Progress.** How many of your games have an opening mistake, how far you get before the first
one, results by opening, and how drilled positions go when they come up in real games.

**Real games are reviews.** Playing the right move in a new game counts as a pass. Repeating
the mistake puts it back in the queue as *Forgotten*.

## Public games

Statistics on what opponents around your rating play come from the Lichess opening explorer,
which needs a free personal token with no permissions. Add it in **Settings**. Without one,
opponent moves come only from your games. Master games need no token.

## Your data

Games, repertoire and token stay in your browser's storage. On an iPhone, add the site to the
Home Screen and use it from there: Safari can clear a site's storage after a week without a visit. Use **Settings > Download backup**
to move to another device; the token is left out of the file.

## Updates

The app looks for a new version whenever you open it or come back to it. On the main menu it
switches by itself; elsewhere an **Update** button appears. **Settings** shows when it was last updated.

## Development

| Path | What's there |
| --- | --- |
| `src/core` | Chess logic with no browser dependencies: parsing, analysis, odds, scheduling |
| `src/services` | Stockfish workers, Chess.com and Lichess clients, storage, app state |
| `src/ui` | React components |

- `npm test` runs unit tests, including some against real Stockfish.
- `npm run test:browser` runs the whole app in Chromium with fake Chess.com and Lichess data.
  It needs [Playwright](https://playwright.dev) installed.
- `npm run openings` regenerates the opening names.

## License

GPL-3.0-or-later, because the app ships with [Stockfish](https://github.com/nmrugg/stockfish.js).
Opening names come from [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings).
