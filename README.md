# Perpetual Sports: Historical NBA Fantasy Roster Lab

This app builds, compares and stress-tests fantasy rosters made of **player-seasons**: one player, one season, one franchise. The data covers every NBA season from 1951–52 to 2025–26.

```
pipeline/       Python: fetch raw CSVs → normalize → derive attributes → export
data/reference/ curated tables (franchise lineage, champions, left-handers) and player_facts.csv (birthplace, citizenship and relatives, from Wikidata), committed
data/raw/       downloaded source CSVs (git-ignored; run pipeline/fetch.py)
db/schema.sql   normalized PostgreSQL schema; db/load.sh loads data/export/ into it
web/            Next.js app: Home · The Ladder · The Cup · Roster Lab (and /challenge) · Methodology · /credits
  src/lib/      rules.ts (constraint DSL) · optimizer.ts (5-stage engine) · challenges.ts · matchup.ts
                sim.ts (possession-v0 game simulation: players shoot and foul as they really did; a five is picked every three minutes) · odds.ts (cup odds) · leagueDef.ts (the team pool) + league.ts (the Daily Cup) · story.ts (turning points) · pace.ts (playback pacing)
                ladder.ts (your team's rung) · moments.ts (where a live game stops) · feature.ts (which plays a cut replay keeps) · call.ts (the running call and the live box score) · choreo.ts + shots.ts (where players, ball and shots are drawn: illustration)
                anchor.ts (real teams held to their net rating) · forecast.ts + winprob.ts (odds before and during a game)
                shelves.ts + cardStory.ts (the challenge library as browsable shelves) · faces.ts (portraits)
docs/PLAN.md    audit, data strategy, schema, taxonomy, optimizer, normalization, phased plan
docs/design-concepts/  three visual concepts (open the .html files)
```

## Run

```bash
python3 pipeline/fetch.py      # download source CSVs (~45 MB)
python3 pipeline/facts.py      # optional: refresh data/reference/player_facts.csv from Wikidata (the file is committed)
python3 pipeline/build.py      # → web/public/data/universe.json + data/export/*.csv
python3 pipeline/faces.py      # optional: player portraits from Wikimedia Commons → web/public/faces/ + data/faces.json (several hours, paced to Wikimedia's limits; macOS)
cd web && npm install && npm run dev
npx tsx scripts/export-league.ts   # the team pool → public/data/pool.json, with real season teams anchored to their net rating (about 2.5 min; reads data/export/team_season.csv; rerun after build.py or any change to lib/sim.ts)
npx tsx scripts/export-league.ts --facts   # only refresh real teams' season and game facts in pool.json (seconds; nothing is re-simulated; reads data/raw/Team Summaries.csv and Games.csv)
npx tsx scripts/write-reports.ts --sample 20   # real teams' scouting reports written in prose by Claude → public/data/reports.json (needs ANTHROPIC_API_KEY; --all for every real team, about $0.07 a report)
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

`pipeline/faces.py` finds a free-licensed photo for each player on Wikimedia Commons (matched through Wikidata by Basketball-Reference id), crops it to the face and writes a small grayscale portrait. The app tints it in the team's color on the Roster Lab's cards and player panel; the game floor stays as name tags. Players with no usable photo are shown by their initials. A weak photo of the right man (small, blurred or profile face, or dated long after he retired) is kept as an abstract portrait: the same crop cut into four flat tones, marked `"s": 1` in `faces.json`.

- **Gates:** a photo is rejected when no face is found, the face is small, turned away or poor, two faces are of similar size, or the photo is dated more than ten years after the player's last season. The thresholds are constants at the top of the script.
- **Review:** each run writes `data/raw/faces/review.html`, showing every kept crop beside its source and every reject with its reason. To overrule one, add a row to `data/reference/faces_overrides.csv` (`skip`, `keep` or `pick:N`) and rerun with `--no-download`.
- **Credits:** author and license for every portrait are in `web/public/data/faces.json` and shown at `/credits`. Most licenses require this attribution, so keep the page linked.
- **Requirements:** Pillow, and macOS with the Swift toolchain (face detection uses the system Vision framework).

## The Daily Cup

Home is a channel: one court with a game always on it, and a three-cell strip under it (today, the bracket, your team). Every 24 hours is a new knockout cup of up to 128 teams, its games played back to back, with a champion crowned as the day ends (9 pm Eastern; the anchor is 02:00 UTC, so 10 pm in summer).

- **Feature pages:** a real team listed in `public/data/art.json` that also has a written report is set as a magazine feature (`components/feature.tsx`) in place of the plain sheet: a hero with three large numbers, the side of the ball it was known for, its two leading players, the rotation, and the verdict. `npx tsx scripts/make-art.ts --ids S:2025:OKC` makes its two pictures with OpenAI's image model (needs `OPENAI_API_KEY`; `--brief` prints the prompts without calling it). They are illustrations and are labeled as such. A picture the service declines is left out, and the page uses the leading player's portrait.
- **The pool:** `scripts/export-league.ts` builds about 810 teams into `public/data/pool.json`: 400 real single-season teams (the '96 Bulls with that year's roster), every franchise's best of each decade, 94 colleges' NBA alumni, the 30 all-time franchise rosters, and about 95 themed rosters: the challenge library (draft classes, national and Olympic teams, namesakes, families) and the what-ifs, a real team with the player it passed over in the draft.
- **Themes:** each day draws its field from one kind: Great Seasons, Franchise Decades, College Alumni, repeating, with an Open Cup every seventh day for the week's six champions, the all-time franchises and the themed rosters (a different draw of them each week once there are more than fit). A field smaller than 128 gives its top seeds byes. The same theme draws a different field each time.
- **Always a game on:** the day's games are spread evenly over 24 hours. Each is live for 72% of its slot (about 8 minutes on a 127-game day). In the break the court shows the game that just ended as a reel of up to five clips (`highlights()` in `pace.ts`, about half a minute), then the next two fives at their ends with the countdown and a pick.
- **Watching is the players:** the picture of a game is the court, with the ten players on it as faces, beside "the call": a running account of the plays, newest first, each line with the face of the man in it and a second line when there is something to say (a run, a lead change, a scorer passing a round number against his real season average; `lib/call.ts`). The court sits in an arena: dark with the lamps on while a game is played, house lights up between games, and in the last seconds before a tip-off the two starting fives are called onto the floor one by one. On Home the live game has a strip above it (what the winner gets, the chance of winning as a number, your pick) and its box score so far in a bar underneath. The score is a bug above; a replay has the score-margin line underneath as its transport. A player on a run of makes has fire behind his face, higher the longer the run; substitutions are called as they happen; and the box score so far is open under any game in motion.
- **The court is context:** `choreo.ts` works out where the ten players and the ball are at any instant from the play log. It is illustration (the engine does not know where anyone stood) and a pure function of the playback position, so seeking, pausing and joining a live game need no special case. `pace.ts` slows the clock when a game is close and late and holds a beat before a shot that could decide it.
- **Replays are a cut:** a replay takes one to two and a half minutes, with about 26 cards. "Every play · 8 min" slows it to the pace of a live game.
- **Every game has a story:** `story.ts` finds the turning point in the play log and writes a headline and short account from it.
- **A tie is one game:** on the higher seed's court, under its era's rules (`play()` in `league.ts`). A single game between good teams is close to a coin weighted 70–30, so favorites fall often.
- **Cup odds:** `odds.ts` works out every team's chance of winning the cup exactly from the bracket, taking the chance of one team beating another from their two strengths. Shown beside the teams still alive.
- **The break:** two minutes between one game's end and the next tip-off: the highlights reel, an empty floor with the countdown at center court, then the starting fives called out one at a time over the last 30 seconds.
- **The bracket:** four 32-team regions and a Final Four, shown one at a time; a winner slides into its next-round slot when its game ends.
- **Your own roster:** a Lab roster can challenge the latest champion in an exhibition (`/challenge`), or enter the cup as a wildcard. A wildcard takes one seed's place in this browser only; its games are yours alone and the page says so.
- **The Ladder is every team, in order:** `/ladder` leads with a table of all the pool teams, real and invented together (`components/standings.tsx`). The order is by strength as measured, not by the roster on paper: at export time every team meets 300 others four times each, on both courts and under both teams' era rules, and each game counts for both sides (`lib/power.ts`). `power` is the average margin, set level with the real teams' net ratings, so it reads as points better than an average real NBA team; it is good to about ±0.3. The table draws strength as a bar and also shows the share of games won, what a team's own rules are worth to it, and a real team's record; it can be searched, filtered by kind and era, and sorted. A row opens to the team's scouting report: the outlook and how it plays, written by rule from those games (`lib/scout.ts`). Cups are seeded by the same strength.
- **Your team on the Ladder:** a Lab roster can become this browser's team (`/ladder`, `ladder.ts`). The pool in order of strength is the rungs; the team starts at the bottom, plays three scheduled games a day on the clock and can call out two teams above it a day. Its rank, record and games are kept in localStorage only.
- **The climb:** `/ladder` draws every rung at once as a tall strip (`components/climb.tsx`), one line per team in its color, banded into four tiers (the summit, contenders, the pack, the floor) and not to scale: the top 25 get a sixth of the height. Your team's marker, its best rung and the line of where it has been are on it; beside it are the rungs around you in full, with the teams you can call out marked where they stand. Clicking the strip looks anywhere on the ladder.
- **Search:** the box above the rungs finds teams by name or by a player on the roster, best match first, and marks every match on the strip (`lib/search.ts`: whole words over beginnings, short names over long, a year is the year the season ended, one-letter slips forgiven).
- **Who a team is:** clicking a team on the ladder opens a panel under its rung (`components/team.tsx`): the starting five as portraits with their real averages, your team's forecast against them on each court, and the call-out button when they are in reach. The same parts make up the team's own page.
- **Record books:** the team keeps its own (single-game bests for a player and the team, biggest upset by rungs, longest winning run, and every player's totals in its games), built up game by game in localStorage. The cup page has a shared one: single-game bests across the cups of the last two weeks (`cupRecords()` in `league.ts`).
- **Odds:** `forecast.ts` runs the engine 400 times on a pairing to give the chance each side wins, both for the game as scheduled and on neutral terms; `winprob.ts` updates it with the score and the clock while the game plays. `scripts/winprob-fit.ts` checks the stated percentages come true about that often.
- **Shelves:** in the Roster Lab the challenge library is also a set of shelves (`shelves.ts`): each challenge's best season per player, in order, with a one-line reason assembled by rule from the data (`cardStory.ts`).
- **No backend:** every field, bracket, tip-off and result is a pure, seeded function of `pool.json` and the clock, so every browser sees the same cup.
- **Honest labels:** the simulation (`possession-v0`) is tuned for plausibility. Replaying real seasons, its standings track the real ones (r = 0.84 within a season); between eras nothing can be checked, and every simulated number in the UI is labeled as unvalidated.
- **Testing other times:** in development, add `?now=+3d` (or `?now=+12h`, `?now=+90m`, or an ISO date) to any page to move the clock.
