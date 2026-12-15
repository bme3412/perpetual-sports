# Historical NBA — Fantasy Roster Lab: foundation document

Written 2026-12-05. Covers execution-sequence items 1–7. Item 8, the working vertical slice, lives in `web/`.

---

## 1. Repository and existing-data audit

- **Repository:** `basket/` started empty, with no commits and no data, so there were no existing frameworks or conventions to keep. It has its own git repo, because the parent `Desktop-2026` folder is an unrelated repo with no commits.
- **Local tools:** Node 22, Python 3.13, PostgreSQL 15 (Homebrew) and pnpm/npm are installed.
- **Stack choice:** Next.js 16.5 (App Router, Turbopack, Cache Components), React 19, Tailwind v4 and TypeScript, as the brief preferred. Python, standard library only, handles historical processing. PostgreSQL is the phase-2 store; the schema already applies cleanly (`db/schema.sql`).

## 2. Historical data acquisition strategy

| Source | Coverage | Verdict |
|---|---|---|
| **Basketball-Reference** via `sumitrodatta/bball-reference-datasets` (CSV mirror on GitHub) | 1947–present: per-game, totals, per-100, advanced, shooting, play-by-play, awards and vote shares, All-Star, All-NBA/Defense, draft, career bio (height, weight, birth date, colleges, HOF), team summaries and league averages | **Chosen.** It is complete, stable and versioned, uses BBRef player ids, and needs no scraping. |
| `nba_api` (stats.nba.com) | Full box scores from 1996; tracking and play-type data from 2013 | Phase 3. Use it for play-type data (Showtime) and tracking data. It is rate-limited and fragile. |
| Scraping Basketball-Reference directly | Everything, including transactions and playoffs | Avoid. Their terms restrict scraping, and the mirror already covers what we need. |
| Kaggle "NBA database" dumps | Similar coverage, but less consistent | Fallback only. |

**Curated reference tables** live in `data/reference/` and are committed:
- `franchises.csv`: franchise lineage (for example MNL→LAL, SEA→OKC, CHH→CHO following the NBA's 2014 history transfer, and NOH/NOK→NOP), plus current conference, division and colors.
- `champions.csv`: league champions 1947–2025. The 2026 champion is deliberately left out until verified.

**Not yet ingested.** These stay absent rather than estimated:
- nationality and birthplace
- shooting hand
- injuries
- playoff stats
- Finals MVP
- transactions

Because of this, *Global Five*, *Southpaws*, *Showtime* and *What Could Have Been* are listed as **pending** in the Discover index instead of being faked.

**Edge cases handled in `pipeline/build.py`:**
- **Midseason trades:** the source has an aggregate row (`2TM`/`TOT`) plus one row per team. Rosters use per-team stints only. A ring is credited only for the team a player finished the season with.
- **Relocations:** abbreviations map to franchises through the lineage table.
- **Missing stats:** minutes are recorded from 1951–52, steals/blocks/BPM from 1973–74, the three-point line from 1979–80, and turnovers/usage from 1977–78. Each attribute recomputes over only the inputs that exist and reports a **confidence** equal to the share of its inputs present (capped lower for weak proxies).
- **Positions:** the source's season position (PG–C) is used, and slot assignment allows one-step flexibility at a cost.
- **"Undrafted":** asserted only when there is no NBA/BAA draft record *and* no ABA career, because ABA draft data isn't in the source.
- **Exclusions:** the 2026–27 season is in progress in the source and is excluded. Seasons before 1951–52 are excluded because minutes were not recorded.

## 3. Database schema

`db/schema.sql` was validated against Postgres 15. Its key choices:

- **Unit:** `player_season_stint` (player × season × team) is the roster unit. `player_season` sits above it for season-level facts such as age, rookie/final season, traded flag and final team.
- **Franchises:** `franchise` (the continuous entity) is separate from `franchise_identity` (city, name and abbreviation eras). `team_season` stores conference and division *as aligned that season*.
- **Provenance:** observed tables (`stat_line`, `advanced_line`, `award`) are kept apart from derived ones (`normalized_metric`, `derived_attribute`, `style_tag`). Derived tables carry a `provenance` enum and a `method_version`.
- **Rules and reproducibility:** challenges and rosters store rules as `jsonb` in the same shape as the TypeScript `RuleSet`. Generated rosters record `engine_version`, `data_version` and the exclusion seed.
- **Tournaments:** `tournament_game.adjudicator` is `'user'` today. When a simulation engine arrives it must declare `sim_validation`.

## 4. Challenge taxonomy

A challenge is data: `{ rules: RuleSet, objective, size }` (`web/src/lib/challenges.ts`).

- **CandidateRule** (stage 1, filters stints). There are 23 kinds: franchise, conference, division, season range, decade, age, position, height, weight, draft year/round/pick, undrafted, college, career-field range (MVPs, rings, All-Stars, franchises…), season flag (All-Star, ring, rookie, final…), stat threshold, attribute threshold, style tag, elite-skill count, HOF, plus `not` and `anyOf` combinators.
- **RosterRule** (stage 3, always hard): unique player, max per franchise, min decades, one per decade, min-with-property, max-with-property, and same group (draft class, college or franchise). With same group, the engine searches over groups to find the best one.
- **Preference** (stage 2, soft): a bonus added to the score when a rule matches.
- **Composition:** `compose()` intersects candidate rules and accumulates roster rules. The Lab's constraint editor composes rules live on top of any challenge.

The library has 46 challenges in 7 categories: 42 ready and 4 pending on data. Every challenge the demo brief named is ready: Celtics, Lakers, 1980s/90s/2000s/2010s All-Stars, the 1984/1996/2003 draft classes, Ringless Legends, Defensive Fortress and The Snipers.

## 5. Roster optimization architecture

The engine is `web/src/lib/optimizer.ts`, written in TypeScript so substitutions recompute instantly in the browser.

1. **Eligibility:** `eligible(stint, candidateRules)`.
2. **Scoring:** objective weight vectors over attributes (12 objectives), plus soft preferences. A missing attribute scores 50, never the average.
3. **Construction:**
   - Build a pool: each player's top three seasons, capped at about 220, with a guaranteed depth of 30 for every quota rule.
   - Greedily add the candidate with the best *marginal roster value*, subject to a feasibility check: unmet quotas must stay ≤ remaining slots.
   - Run bounded local search: swaps between pool and roster, plus starter/bench exchanges, accepting only fully compliant results.
4. **Evaluation:** `lineupFit()` gives explicit, explainable terms: primary creator, floor spacing, interior anchor, usage overlap, defensive floor, and positional displacement from an optimal PG–C assignment. Roster value is starters + weighted bench + fit × the objective's `fitWeight`. This is why the engine doesn't just stack the five highest-rated players.
5. **Explanation:** each pick gets its rank among all eligible seasons, its top two skills, a reason, and up to N alternatives that keep the roster valid, with their exact value delta.

- **Deterministic:** there is no randomness and ties break on id. `scripts/smoke.ts` checks every ready challenge for full compliance and identical output across runs. All 42 pass, each in about 40–450 ms.
- **Alternative rosters:** "alternative #k" excludes the k highest-value players, so it is reproducible and explainable ("without Bird").
- **Hard vs soft:** roster and candidate rules are hard. Preferences and lineup fit are soft.

### Cross-era normalization (§6 of the brief)

Each attribute is built in three steps:
1. Compute rate stats: per-36 counting stats, league-relative TS% (`rTS`), shrunk 3P% and FT%, usage, and advanced percentages.
2. **Shrink** each rate stat by 400 pseudo-minutes of league-average play, so small samples don't produce outliers.
3. **Z-score** it within its season's population (players with at least 1,000 minutes, scaled for shortened seasons). Skewed stats are capped, for example three-point volume at 2.5σ.

Attributes are weighted blends of those z-scores, **re-standardized** within the season and mapped to a 0–99 scale (mean 60, +1σ = 69).

- Three-point weight scales with that season's league 3PA rate. This stops early-1980s three-point specialists from outranking Curry.
- Before 1980, shooting relies on FT% and rTS only, capped at 0.5 confidence.
- Before 1974, defense relies on DWS/48 and rebounding, capped at 0.45 confidence.
- Raw stats are always kept and shown next to the estimates, with labels (Obs. / Calc. / Est.).
- The UI shows low-confidence estimates hatched.
- Normalization makes eras *comparable*. It doesn't make them *equivalent*, and the Arena's rule sets make that dependency visible.

## 6. Visual design concepts

`docs/design-concepts/` contains three standalone HTML compositions of the same Roster Lab screen, built with real data. See `README.md` there.
- **A. Basketball Almanac:** a printed three-column page with a court shown as "Plate I", footnoted confidence and Bodoni type.
- **B. The War Room:** graph paper with an annotated court board, ruler gauges and a parallel-coordinates comparison.
- **C. Basketball Time Machine:** an era timeline the cards hang from, with card typography that changes by era.

The working app currently uses an **Almanac-derived identity**: Newsreader, Barlow Condensed and IBM Plex Mono on paper #F3EEE3, with one red accent. It also borrows from C a single card frame with an era accent (archive / color-block / modern). The concepts' README recommends **B** as the primary identity. That decision is open.

## 7. Phased implementation plan

| Phase | Scope | Exit criteria |
|---|---|---|
| **0 — Foundation** ✅ | Data audit, pipeline, normalization v1, rule DSL, optimizer, schema, three design concepts | 42 challenges generate valid, deterministic rosters |
| **1 — Vertical slice** ✅ | Discover, Roster Lab (court, drag-and-drop, substitution preview, constraint editor, alternatives, save), Time Machine, Matchup Arena (rule sets, no win %), Tournament Room (user-adjudicated) | A user can pick a challenge, generate, inspect, modify and compare |
| **2 — Persistence** | Load `data/export/*.csv` into Postgres; server route handlers for generate/explain; shareable roster URLs; data-version stamping | Rosters reproducible from a URL across deploys |
| **3 — Data depth** | Playoff stats; nationality, birthplace and handedness (to unlock the pending challenges); transactions; `nba_api` play-types for Showtime; per-season conference alignment; Finals MVP | No pending challenges |
| **4 — Normalization v2** | Pace-adjusted per-75 production; position-relative percentiles; validation against award voting and RAPM where available; methodology page | Documented, versioned method with known error bands |
| **5 — Optimizer v2** | Exact ILP / branch-and-bound for small pools; multi-objective fronts; "diverse top-k" rosters | Provable optimality on 5- and 8-player rosters |
| **6 — Simulation** | A possession-level engine behind `SimulationEngine`, backtested on real head-to-head results before any probability is shown | `sim_validation = 'backtested'` |

**Known limitations of the slice:**
- `universe.json` is 8.5 MB raw and loads, hydrates and generates on the main thread. Moving it to a Web Worker (or the server, phase 2) is still open.
- Main-thread cost was measured at about 72 ms parse, 84 ms hydrate and 50–250 ms per generation. That is too little to justify making every page async through a worker; revisit if the universe grows.
- The attribute model (attr-v3) is not yet validated against award voting or plus-minus. Playoff stats, nationality, birthplace, handedness and injuries are absent from the source mirror, so the four pending challenges need a new data source.
- Athleticism is a low-confidence proxy and is labeled that way.

### Audit, 2026-12-06

Fixed:
- **Data**
  - Season awards of traded players are no longer copied onto every stint. The source has no team for them, so they appear as "split season" awards and are left out of `grt` and the defense bonus.
  - Added the 2025–26 champion (NYK). The build now fails if any completed season has no champion.
  - A three-point percentage with no attempts is no longer filled in, and confidence now reflects attempt reliability and minutes played.
  - Conference and division come from `data/reference/alignment.csv`, as aligned each season.
  - Each defunct franchise has its own id.
  - BAA seasons count in career facts.
  - `undrafted` is `null` when the source can't prove it.
  - Retirement requires 2+ absent seasons, or 1 at age 34+.
- **Engine**
  - The pool reserves depth for every roster rule, with widening retries.
  - Group search is bounded and pruned, and two group rules can intersect.
  - Colleges are multi-valued.
  - `onePerDecade` has a single meaning.
  - `diagnose()` explains infeasible rule sets.
  - Missing attributes score at the population mean.
  - Specialists, Sixth Men, Twin Towers and Generational Five now encode their stated criteria.
- **UI**
  - A failed data load shows an error with a retry.
  - Rosters encode into share links, and Compare carries unsaved edits.
  - The Lab asks before discarding manual edits.
  - Duplicate players are blocked.
  - Keyboard "Move to", a depth chart by position, an infeasibility panel, responsive layouts, and data-source labels in the Arena, Tournament and Lab profile.
  - Tournaments accept saved rosters through an explicit `Adjudicator` interface.
- **Phase 2 groundwork (later the same day):**
  - `data/export/` now has one CSV per schema table, and the challenge library exports too.
  - `db/load.sh` loads all 18 tables into Postgres 15 with every foreign key enforced; verified on a throwaway database.
  - The schema fixes the draft-pick primary key and adds `player_measurement`, `roster_constraint` and `roster_slot.player_id`, which blocks duplicate players.
- **Normalization attr-v2:**
  - Counting stats are adjusted for team pace.
  - Small samples shrink toward a fringe-rotation prior.
  - The era-biased All-Defense/DPOY defense bonus is removed.
  - A `/methodology` page documents all of it, and every Obs./Calc./Est. label links to it.
- **Tests:** `scripts/smoke.ts` now checks every challenge at every size, compose cases, franchise award integrity and challenge semantics.
- **Normalization attr-v3 (2026-12-07):**
  - Historical greatness leans on contemporaneous recognition (0.55 × box-score impact + 1.4 × recognition). Recognition is MVP share relative to the season's top vote-getter, plus All-NBA and All-Star. An MVP win adds a bonus, and a title adds more when the player was a star that season.
  - Before this change, pre-1974 defensive greats sank (Russell 1964–65 rated below Isaiah Thomas 2016–17), because the box score of that era has no steals, blocks or BPM.
  - `scripts/smoke.ts` adds credibility anchors: Russell, Bird and Cousy start for Boston; Kareem, Magic and Shaq for the Lakers; Jordan for Chicago; Wilt for Philadelphia.
  - Cards in the Lab and on Discover now show the objective score the roster is ranked by (e.g. GRT), not always OVR.
- **Journey fixes (2026-12-07):** tournament picks persist across navigation and refresh, a `/shelf` page lists saved rosters (open, compare, delete), and the Lab has a challenge switcher.
- **The All-Time League (2026-12-07):** the landing strategy. A perpetual simulated league of the 30 franchises' all-time rosters, with four game days per real day and seasons of 82 games plus a best-of-seven playoff (about four weeks).
  - **Engine:** `lib/sim.ts` (`possession-v0`) plays out each possession over the attributes. The era (the home team's rule set) sets pace, three-point share and skill emphasis. It is registered as a `SimulationEngine` with `validation: "unvalidated"`.
  - **League logic:** `lib/league.ts` builds the schedule with a circle-method round robin (exactly 82 games and 41 at home), then playoffs, standings, leaders and headlines. Everything is seeded and deterministic, with no backend.
  - **Rosters:** `scripts/export-league.ts` writes `league.json`. The smoke test checks it's current, that the schedule is valid, that the playoffs crown exactly one champion, and that results are deterministic.
  - **Calibration:** `scripts/sim-calibrate.ts` checks the plausibility bands. All pass, with one known gap: overtime is about 3% against the NBA's 6%.
  - **UI:** the home page leads with the league. There's a new `/league` page (scores, standings, bracket, leaders, champions, team pages, box scores), a best-of-seven in the Arena, and "Simulate the rest" in the Tournament Room.
  - **Open:** every visit replays all completed seasons (about 0.15 s each), which stays quick for months. A Web Worker or a cached season summary is the fix once history grows. The league epoch is 2026-12-01, so it launched mid-season.
- **Perpetual tournament (2026-12-12):** the 82-game league became a weekly 30-team knockout (`league.ts`). The engine now logs every scoring possession, each game plays live as a score-margin line and can be replayed, and `story.ts` writes a turning-point headline and account for it. The home page leads with the live or next game above the bracket. Removed: the Matchup Arena, Time Machine, Your Shelf and saved rosters.
- **Challenge and quiet hours (2026-12-12):** a Lab roster can play the reigning champion in an exhibition (`/challenge`, a fresh game each time, a running record in the browser). With nothing live, the home page leads with the best unwatched finished game and seals that one cell in the bracket.
- **The floor (2026-12-12):** the engine logs every possession (`result.plays`), the game view leads with the ten players on court (tonight against their real season), playback is paced by drama (`pace.ts`), and viewers pick a side before a game plays.
- **The Daily Cup (2026-12-12):** the weekly 30-team tournament became a daily cup of up to 128 teams from a pool of about 750 (`leagueDef.ts`, `pool.json`), games back to back around the clock, themed by day with a weekly Open Cup. Added: region-tabbed bracket with an advancing-winner animation, a ball that travels between the player cards, the break panel between games, and a private wildcard entry for Lab rosters. Removed: the Tournament Room.
- **The Ladder (2026-12-13):** the visitor owns one team (`ladder.ts`, `useLadder.ts`, `/ladder`). It holds a rung among the pool teams in rating order, plays three scheduled games a day against nearby teams and up to two called games against teams above, and the home page opens on it. State is per browser. Still to come from the same design session: a budget for building the team, odds before each game, ladder rank seeding the cup, and folding the wildcard and challenge pages into the ladder.
- **Stops and shot chart (2026-12-13):** a live game now pauses at moments worth it: a quarter break, a run, a lead change after half-time, a hot hand (`moments.ts`, read by `pace.ts`). A moment is called only from what has happened so far, never from the final. The floor draws a shot chart (`shots.ts`): spots are placed from the shooter's slot and the kind of shot, as illustration, because the engine does not record positions.
- **Portraits (2026-12-14):** `pipeline/faces.py` (with `faces.swift` for face detection, macOS only) finds a free-licensed photo per player on Wikimedia Commons through Wikidata, gates and crops it, and writes `web/public/faces/` and `faces.json`. `Portrait.tsx` shows them in the Roster Lab; players without one get initials. Weak photos of the right man (small, blurred, profile or late-dated) are kept as abstract four-tone portraits made from the photo (`"s": 1` in `faces.json`), which took coverage from 1,022 to 1,688 players; an invented stand-in face was tried and dropped because it was not him. Overrides are in `data/reference/faces_overrides.csv`, and attribution is at `/credits`.
- **Shelves (2026-12-14):** the challenge library is browsable in the Roster Lab as shelves (`shelves.ts`, `components/shelves.tsx`): each challenge's pool, one best season per player, ranked by the challenge's objective, 14 to a shelf. Each card carries a one-line reason built by fixed rules from the data (`cardStory.ts`); nothing is hand-written.
- **Anchors, forecasts and win probability (2026-12-14):**
  - **Anchors:** each of the 400 real season teams carries an `edge` (`anchor.ts`), a small FG% adjustment fitted at export time so its simulated margin against the other season teams matches its real net rating. `export-league.ts` now reads `data/export/team_season.csv` and takes about 2.5 minutes. Teams that never played together have no edge.
  - **Shot shares:** shots within a five are now shared in proportion to usage rate, with the scoring rating standing in before 1977-78 (`shotShare` in `sim.ts`).
  - **Forecasts:** `forecast.ts` runs the engine 400 times per court-and-rules combination and gives the odds for the game as scheduled, on neutral terms, and over a best-of-seven. `winprob.ts` turns that plus the score and the clock into a live win probability; both are shown in the game view. This delivers "odds before each game" from the Ladder list above.
  - **Checks:** `scripts/backtest-seasons.ts` replays every real season and compares standings (r = 0.84 within a season). `scripts/winprob-fit.ts` checks that stated probabilities come true about as often as stated (largest gap target: 6 points).
  - **Still open from the Ladder session:** a budget for building the team, ladder rank seeding the cup, and folding the wildcard and challenge pages into the ladder.
- **Home as a channel (2026-12-14):** from a design interview: Home was not intuitive (four competing actions) and a game was two half-courts of static name tags with five readouts.
  - **The court:** one full court with ten moving players and a ball (`choreo.ts`, a pure function of the playback position; `components/floor.tsx` moves the markers every frame outside React). Each side scores at the end under its own name; the away team changes colour when the two would clash.
  - **Less to read:** the score is a bug on the court's top edge and the feed is one caption line. Win probability and the margin line left the live view; they are behind a disclosure on the game's page, and the margin line is still the replay's scrubber.
  - **Pace:** a possession needs about two seconds to act out, so replays now default to live pace (`WATCH_MS`, 8 minutes) with a 4× button. Exhibitions and games just called on the ladder start at 4×.
  - **The break:** `highlights()` picks up to five clips of the game that just ended; Home plays them on the court, then stands the next two fives at their ends with the countdown and a pick.
  - **Home:** the court and a three-cell strip (today, the bracket, your team as a chip). Removed from Home: the sidebar, the reigning champions panel, the embedded bracket, the Lab pitch and the team panel. The returning-team report moved to the top of `/ladder`.
  - **Not done:** dimming the court around the shooter on a game-deciding shot. Viewer agency during a game and stakes for picks were ruled out for now.
- **Stars and big plays (2026-12-14):** the moving court alone read as a tactics diagram, so the picture of a game is now the player. A large play card (`components/stage.tsx`: portrait, name, what he did, his line tonight, his real season average) sits beside the court, which is smaller and names only the player in the play. `feature.ts` picks the plays that get a card, at least two seconds apart. A replay is back to the short cut by default (a median of 26 cards), with "Every play · 8 min" as the option; the score-margin line is back under the game in every state. Home's highlights and next-matchup screens use the same card-and-court layout.
- **The climb (2026-12-14):** the ladder's table of rank, team and rating gave no sense of height or movement. `/ladder` now shows the whole ladder as a strip in four tiers with the team's marker, best rung and trail (`components/climb.tsx`), and a zoomed list beside it where the call-out buttons sit on the rungs themselves; the separate "Call a game" section and the old table are gone. Checked in the browser without a team only: the marker, trail and call buttons for an existing team have not been seen running.
- **Clicking a team (2026-12-14):** a team's page was a cup-only table that was mostly dashes. On the ladder a team now opens a scouting panel under its rung (`TeamScout` in `components/team.tsx`): the five as portraits with their real season averages, the bench, your team's chance against them on each court, and the call-out button if they are in reach. The team page (`/league?t=`) is rebuilt from the same parts, with the team's place on the ladder as a bar, real season stats in the roster table, and a back link that returns to wherever you came from. The forecast and call-out need a team in the browser and have not been seen running.
- **Search on the ladder (2026-12-14):** a search box above the rung list (`components/climb.tsx`, matching in `lib/search.ts`) finds teams by name or by anyone on the roster. Words match from the start of a word and are scored, best first: the short name outranks the full name, a year means the year the season ended ("96 bulls" and "1996 bulls" are both the 1995–96 team), a full player name outranks a team name plus a surname ("magic johnson" is the player, not the Magic), common other names work (sixers, cavs, 80s), and one-letter slips in words of five letters or more are forgiven. 30 results are listed and every match is marked on the strip. Only the ladder has it: the cup's field and the bracket are not searchable.
- **The team page says what the team did (2026-12-14):** three additions to `/league?t=`. (1) A row of figures under the name (`TeamFacts`): for a real season team its real record, whether it won the title or made the playoffs, and its net rating with its place among the real seasons in the pool; for an assembled team the years it draws on, its All-Star and MVP seasons, and "never played". The record is new in `pool.json` (`real` on season teams, written by `export-league.ts` from `team_season.csv`). (2) A sentence under the ladder bar (`RungNote`) giving the team's place among its own kind and what kinds of team are above it. (3) Cup history that says how each cup went: games won, who beat it, the score, and a link to that game. From the same review, fixed 2026-12-15: real season teams now start the five who started the most games (`seasonRoster`, from games started, recorded from 1981–82; earlier teams still start the five who played most minutes), so the '96 Bulls start Harper, Jordan, Pippen, Rodman and Longley rather than Kerr and Kukoč. 192 of the 400 season teams changed starters and 37 teams swapped in or out of the pool; the season backtest moved from r = 0.84 to 0.83.
