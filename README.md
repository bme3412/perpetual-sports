# Perpetual Sports: Historical NBA Fantasy Roster Lab

This app builds, compares and stress-tests fantasy rosters made of **player-seasons**: one player, one season, one franchise. The data covers every NBA season from 1951–52 to 2025–26.

```
pipeline/       Python: fetch raw CSVs → normalize → derive attributes → export
data/reference/ curated tables (franchise lineage, champions), committed
data/raw/       downloaded source CSVs (git-ignored; run pipeline/fetch.py)
db/schema.sql   normalized PostgreSQL schema; db/load.sh loads data/export/ into it
web/            Next.js app: Home · The Ladder · The Cup · Roster Lab (and /challenge) · Methodology · /credits
  src/lib/      rules.ts (constraint DSL) · optimizer.ts (5-stage engine) · challenges.ts · matchup.ts
                sim.ts (possession-v0 game simulation) · leagueDef.ts (the team pool) + league.ts (the Daily Cup) · story.ts (turning points) · pace.ts (playback pacing)
                ladder.ts (your team's rung) · moments.ts (where a live game stops) · shots.ts (the shot chart, illustration)
                anchor.ts (real teams held to their net rating) · forecast.ts + winprob.ts (odds before and during a game)
                shelves.ts + cardStory.ts (the challenge library as browsable shelves) · faces.ts (portraits)
docs/PLAN.md    audit, data strategy, schema, taxonomy, optimizer, normalization, phased plan
docs/design-concepts/  three visual concepts (open the .html files)
```

## Run

```bash
python3 pipeline/fetch.py      # download source CSVs (~45 MB)
python3 pipeline/build.py      # → web/public/data/universe.json + data/export/*.csv
python3 pipeline/faces.py      # optional: player portraits from Wikimedia Commons → web/public/faces/ + data/faces.json (several hours, paced to Wikimedia's limits; macOS)
cd web && npm install && npm run dev
npx tsx scripts/export-league.ts   # the team pool → public/data/pool.json, with real season teams anchored to their net rating (about 2.5 min; reads data/export/team_season.csv; rerun after build.py or any change to lib/sim.ts)
npx tsx scripts/smoke.ts       # every challenge × size valid, deterministic, semantically correct; tournament checks
npx tsx scripts/sim-calibrate.ts   # simulation plausibility report (scores per era, home edge, margins, records)
npx tsx scripts/backtest-seasons.ts   # replays every real season and compares the standings with the real ones (about 25 s)
npx tsx scripts/winprob-fit.ts     # checks that forecast and live win probabilities come true as often as stated (about 1 min)
npx tsx scripts/export-challenges.ts   # challenge library → data/export/roster_challenge*.csv
cd .. && db/load.sh rosterlab  # optional: load every data/export/*.csv into PostgreSQL
```

The data comes from Basketball-Reference through [sumitrodatta/bball-reference-datasets](https://github.com/sumitrodatta/bball-reference-datasets). Every value the app displays is labeled as one of three kinds:
- **observed:** taken from the source
- **calculated:** computed by a formula
- **estimated:** produced by the attribute model

Low-confidence estimates are drawn hatched.

## Portraits

`pipeline/faces.py` finds a free-licensed photo for each player on Wikimedia Commons (matched through Wikidata by Basketball-Reference id), crops it to the face and writes a small grayscale portrait. The app tints it in the team's colour on the Roster Lab's cards and player panel; the game floor stays as name tags. Players with no usable photo are shown by their initials.

- **Gates:** a photo is rejected when no face is found, the face is small, turned away or poor, two faces are of similar size, or the photo is dated more than ten years after the player's last season. The thresholds are constants at the top of the script.
- **Review:** each run writes `data/raw/faces/review.html`, showing every kept crop beside its source and every reject with its reason. To overrule one, add a row to `data/reference/faces_overrides.csv` (`skip`, `keep` or `pick:N`) and rerun with `--no-download`.
- **Credits:** author and licence for every portrait are in `web/public/data/faces.json` and shown at `/credits`. Most licences require this attribution, so keep the page linked.
- **Requirements:** Pillow, and macOS with the Swift toolchain (face detection uses the system Vision framework).

## The Daily Cup

The home page is one court that never goes dark. Every 24 hours is a new knockout cup of up to 128 teams, its games played back to back, with a champion crowned as the day ends (9 pm Eastern; the anchor is 02:00 UTC, so 10 pm in summer).

- **The pool:** `scripts/export-league.ts` builds about 750 teams into `public/data/pool.json`: 400 real single-season teams (the '96 Bulls with that year's roster), every franchise's best of each decade, 94 colleges' NBA alumni, the 30 all-time franchise rosters and the themed challenge rosters.
- **Themes:** each day draws its field from one kind: Great Seasons, Franchise Decades, College Alumni, repeating, with an Open Cup every seventh day for the week's six champions, the all-time franchises and the themed rosters. A field smaller than 128 gives its top seeds byes. The same theme draws a different field each time.
- **Always a game on:** the day's games are spread evenly over 24 hours. Each is live for 72% of its slot (about 8 minutes on a 127-game day) and the rest is a break that shows the result, who goes through, and the next matchup with a pick.
- **Watching is the floor:** the ten players on court, each card showing tonight's line against that player's real season average. Every possession plays, and a ball travels passer to shooter to hoop (illustration: the engine does not know where anyone stood). `pace.ts` slows the clock when a game is close and late and holds a beat before a shot that could decide it.
- **Every game has a story:** `story.ts` finds the turning point in the play log and writes a headline and short account from it.
- **The bracket:** four 32-team regions and a Final Four, shown one at a time; a winner slides into its next-round slot when its game ends.
- **Your own roster:** a Lab roster can challenge the latest champion in an exhibition (`/challenge`), or enter the cup as a wildcard. A wildcard takes one seed's place in this browser only; its games are yours alone and the page says so.
- **Your team on the Ladder:** a Lab roster can become this browser's team (`/ladder`, `ladder.ts`). The pool in rating order is the rungs; the team starts at the bottom, plays three scheduled games a day on the clock and can call out two teams above it a day. Its rank, record and games are kept in localStorage only.
- **Record books:** the team keeps its own (single-game bests for a player and the team, biggest upset by rungs, longest winning run, and every player's totals in its games), built up game by game in localStorage. The cup page has a shared one: single-game bests across the cups of the last two weeks (`cupRecords()` in `league.ts`).
- **Odds:** `forecast.ts` runs the engine 400 times on a pairing to give the chance each side wins, both for the game as scheduled and on neutral terms; `winprob.ts` updates it with the score and the clock while the game plays. `scripts/winprob-fit.ts` checks the stated percentages come true about that often.
- **Shelves:** in the Roster Lab the challenge library is also a set of shelves (`shelves.ts`): each challenge's best season per player, in order, with a one-line reason assembled by rule from the data (`cardStory.ts`).
- **No backend:** every field, bracket, tip-off and result is a pure, seeded function of `pool.json` and the clock, so every browser sees the same cup.
- **Honest labels:** the simulation (`possession-v0`) is tuned for plausibility. Replaying real seasons, its standings track the real ones (r = 0.84 within a season); between eras nothing can be checked, and every simulated number in the UI is labelled as unvalidated.
- **Testing other times:** in development, add `?now=+3d` (or `?now=+12h`, `?now=+90m`, or an ISO date) to any page to move the clock.
