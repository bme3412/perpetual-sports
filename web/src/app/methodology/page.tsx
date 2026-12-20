import { readFileSync } from "node:fs";
import { join } from "node:path";
import Link from "next/link";
import type { LeagueDef } from "@/lib/leagueDef";

export const metadata = { title: "Methodology — Perpetual Sports" };

// Static reference page. Numbers here mirror pipeline/build.py (method attr-v3); change both together.
const PROVENANCE = [
  { id: "observed", label: "Obs.", name: "Observed", text: "Copied from Basketball-Reference as recorded: per-game lines, totals, advanced stats, awards, draft, height and weight. Missing values stay missing." },
  { id: "calculated", label: "Calc.", name: "Calculated", text: "A fixed formula over observed data: true shooting relative to the league, per-36 rates, team-pace adjustment, lineup-fit terms, roster value, seeding ratings." },
  { id: "estimated", label: "Est.", name: "Estimated", text: "Output of the attribute model: the 0–99 ratings and style tags. Every rating carries a confidence; low-confidence bars are hatched." },
  { id: "subjective", label: "Subj.", name: "Subjective", text: "A judgment rule rather than a measurement, such as a recommended roster role." },
];

const COVERAGE: [string, string][] = [
  ["1951–52", "Minutes recorded: the first season player-seasons enter the universe"],
  ["1973–74", "Steals, blocks, BPM and per-100-possession stats begin; rim protection exists from here"],
  ["1977–78", "Turnovers and usage rate begin"],
  ["1979–80", "Three-point line; three-point inputs weighted by how much the league actually shoots them"],
  ["Not ingested", "Playoff statistics, nationality and birthplace, shooting hand, injuries, transactions, Finals MVP"],
];

/** How many games building the pool took (scripts/export-league.ts writes the count into pool.json). Read when the page is built. */
function poolSims(): LeagueDef["sims"] {
  try {
    return (JSON.parse(readFileSync(join(process.cwd(), "public/data/pool.json"), "utf8")) as LeagueDef).sims;
  } catch {
    return undefined;
  }
}

export default function Methodology() {
  const sims = poolSims();
  return (
    <article className="max-w-3xl pt-10 text-[1.08rem] leading-relaxed">
      <div className="kicker">Methodology · attr-v3</div>
      <h1 className="display mt-2 text-[2.6rem] md:text-[3.6rem]">How a player-season becomes a rating</h1>
      <p className="mt-4 text-ink-2">
        The unit is the player-season stint: one player, one season, one franchise. A traded player has one stint per team, and
        a stint only carries what happened with that team.
      </p>

      <h2 className="display mt-10 text-[1.9rem]">Four kinds of value</h2>
      <dl className="mt-3 space-y-3">
        {PROVENANCE.map((p) => (
          <div key={p.id} id={p.id} className="grid scroll-mt-24 grid-cols-[4rem_1fr] gap-4 border-b border-rule pb-3">
            <dt className="label pt-1 text-muted">{p.label}</dt>
            <dd><span className="font-semibold">{p.name}.</span> {p.text}</dd>
          </div>
        ))}
      </dl>

      <h2 className="display mt-10 text-[1.9rem]">From box score to attribute</h2>
      <ol className="mt-3 list-decimal space-y-3 pl-6">
        <li>
          <span className="font-semibold">Rates.</span> Counting stats become per-36-minute rates, multiplied by league pace ÷ team pace so a
          player on a fast team is not credited for extra possessions. League-wide pace needs no correction: every stat is compared only
          within its own season.
        </li>
        <li>
          <span className="font-semibold">Shrinkage.</span> Small samples are pulled toward a prior. Percentages are shrunk by attempts
          (150 three-point attempts, 30 free throws). Other rates get 400 minutes of prior play set half a standard deviation below the
          1,000-minute population mean: roughly fringe-rotation level, not a starter.
        </li>
        <li>
          <span className="font-semibold">Season z-scores.</span> Each rate is standardized against that season&apos;s players with 1,000+
          minutes (scaled for shortened seasons) and capped, so a skewed stat cannot dominate.
        </li>
        <li>
          <span className="font-semibold">Blends.</span> Attributes are weighted blends of the z-scores that exist, re-standardized within the
          season and mapped to 0–99 (season mean 60, +1 sd = 69).
        </li>
        <li>
          <span className="font-semibold">Confidence.</span> The share of an attribute&apos;s intended inputs that exist, discounted when a
          percentage is mostly prior and scaled by sample size (full at 2,000 minutes). Proxies are capped: box-score defense 0.8, defense
          before 1973–74 0.45, athleticism 0.4.
        </li>
      </ol>

      <h2 className="display mt-10 text-[1.9rem]">Historical greatness</h2>
      <p className="mt-3">
        The &ldquo;Historical greatness&rdquo; objective blends two era-relative signals for each season. Box-score impact (the overall rating)
        counts for a little over a third. Recognition by people who watched that season counts for the rest: MVP vote share relative to that
        season&apos;s top vote-getter, a bonus for winning MVP, All-NBA team, and All-Star selection. A championship adds a little, more when the
        player was an All-Star or All-NBA that year. Recognition carries the most weight because before 1973–74 the box score has no steals,
        blocks or plus-minus, so impact alone would undersell the era&apos;s defensive greats.
      </p>

      <h2 className="display mt-10 text-[1.9rem]">What the record covers</h2>
      <table className="mt-3 w-full text-[0.98rem]">
        <tbody>
          {COVERAGE.map(([k, v]) => (
            <tr key={k} className="border-b border-rule align-top">
              <td className="num w-36 py-2 pr-4 text-[0.85rem]">{k}</td>
              <td className="py-2">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 className="display mt-10 text-[1.9rem]">Deliberate choices</h2>
      <ul className="mt-3 list-disc space-y-2 pl-6">
        <li>Missing statistics are never filled in. A missing attribute counts as the season average when scoring rosters, and its confidence is zero.</li>
        <li>Season awards of a traded player (All-Star, All-NBA, MVP votes) are not credited to either stint, because the source does not record which team they belong to.</li>
        <li>Championships go to the team a player finished the season with.</li>
        <li>Conference and division filters use each season&apos;s actual alignment; before 1970–71 they use the Eastern and Western Divisions.</li>
        <li>All-Defense and DPOY add nothing to any rating, historical greatness included: they began in 1968–69 and 1982–83, so counting them would favor later eras.</li>
        <li>&ldquo;Undrafted&rdquo; is asserted only for debuts from 1977–78 on; earlier hardship and supplemental drafts are not in the source.</li>
        <li>Career facts include the BAA (1946–49). ABA statistics and awards are not included.</li>
      </ul>

      <h2 id="league" className="display mt-10 scroll-mt-6 text-[1.9rem]">The Daily Cup simulation</h2>
      <p className="mt-3">
        Every 24 hours is a new knockout cup of up to 128 teams, drawn from a pool of about 810: real single-season teams
        (that year&apos;s twelve players by minutes), each franchise&apos;s best of each decade, colleges&apos; NBA alumni, the 30
        all-time franchise rosters and the themed challenge rosters. Each day&apos;s field comes from one kind of team, with an Open Cup
        every seventh day; a smaller field gives its top seeds byes. Seeds follow each team&apos;s strength (below), with a little seeded noise, so the same teams do not always meet. Each tie is one game, on the higher seed&apos;s
        court and under its era&apos;s rules; whoever wins goes through. A single game between good teams is close to a coin weighted
        70&ndash;30, and a cup is seven of them in a row, so favorites fall often: that is the nature of a knockout. Each team&apos;s chance of
        winning the cup is worked out exactly from the bracket, taking the chance of one team beating another from
        their two strengths (a single game strays about 12 points from what the strengths say, and the host is worth about 2). A day starts at 02:00 UTC: 9 pm Eastern in winter, 10 pm in summer.
      </p>
      <p className="mt-3">
        A roster entered from the Lab as a wildcard is private. There is no server, so it takes one seed&apos;s place in that browser
        only: its games exist for that viewer alone, and everyone else sees the cup without it.
      </p>
      <p className="mt-3">
        The Ladder is every team in the pool on one rung each, with a team of your own among them if you make one. The order is by
        strength, which is measured and not read off the roster. When the pool is built, each team meets 300 others drawn at random,
        four times each: on both courts and under both teams&apos; era rules, so no team is placed by rules it alone never played under.
        A game counts for both teams in it, which gives each about 2,400 results. Strength is the average margin, moved so that the
        real teams&apos; numbers sit level with their real net ratings: it reads as points better than an average real NBA team, for a
        real team and an invented one alike. A single game strays about 14 points from that average, so strength is good to about
        ±0.3, which in the crowded middle of the ladder is some fifteen rungs. The same games give what a team&apos;s own rules are
        worth to it (its margin against other eras&apos; teams under its rules, less its margin against the same teams under theirs). Real teams carry their anchors into these games;
        between eras there is no record to check the simulation against, so the order across eras is the model&apos;s estimate. A new team of
        your own starts on the bottom rung. It plays three scheduled games a day against teams within 15% of its rank either side: beating a team above takes
        that team&apos;s rung, and losing to a team below drops it to that team&apos;s rung. The expected results move it one rung: up
        for beating a team below, down for losing to a team above. Twice a day you can also call out a team
        up to a fifth of your rank above you: a win takes its rung, and a loss costs as many rungs as the win would have gained. Like a
        wildcard, the team is kept in this browser only; scheduled games missed for more than a week are not played.
      </p>
      <p className="mt-3">
        The cup, the Ladder and the Lab&apos;s exhibitions against the champions use one engine,
        <span className="num"> possession-v0</span>. It plays each possession out: a turnover check (playmaking against defense), a shooter
        weighted by usage and scoring, a two- or three-point attempt, a make chance from the shooter&apos;s rating against the on-court
        defense and rim protection, free throws, offensive rebounds and assists. Each era sets the pace and how much each skill counts.
        A small home edge and a small &ldquo;rubber band&rdquo; (leaders ease off, trailers push) keep margins realistic.
      </p>
      <p className="mt-3">
        Players play as they really did. A shot is a three as often as that share of the man&apos;s own attempts was, scaled by how
        much more or less of it the rules in force have than his own time had (a shooter of the 1980s takes more today, up to two and a
        half times as many); a player from before the three-point line takes none under any rules. A shot draws two free throws as
        often as he really got to the line. On the court, each five has a point man, its best playmaker among the guards, who brings
        the ball up; a center does not.
      </p>
      <p className="mt-3">
        A game is sixteen three-minute stints, and before each a five is picked. Every man is owed a share of the team&apos;s 240
        minutes from what he really played, and whoever is furthest behind his share at a position goes in. The game bends that plan:
        inside the last six minutes of a game within twelve points the starters are on, a rout in the fourth quarter empties both
        benches, and fouls sit a man down (two in the first quarter, three by half-time, four in the third, five before the last six
        minutes; the sixth puts him out). Fouls come as often as each man really committed them.
      </p>
      <p className="mt-3">
        The engine keeps every possession in order: each shot, made or missed, each rebound, free-throw trip and turnover. That log is
        what a game shows: the card for the player in the play, the ten players on the court, the score, the caption for each play, the score-margin line and the written
        account. Playback is paced, not real time: it slows when a game is close and late and pauses before a shot that could tie or
        win it. A replay is a cut of one to two and a half minutes, or every play at about the pace of a live game (eight minutes).
        The large card shows one play at a time: the plays chosen for it are lead changes, runs, a scorer reaching a round number,
        anything late in a close game and the last basket, each given at least two seconds.
        Where the players stand, how they move and where a shot is drawn are illustration: the engine knows who shot, from what range,
        who passed and who rebounded, not where anyone stood. Positions are placed by fixed rules from the log, the same way every
        time. The away team is drawn in its second color when the two teams&apos; colors would be hard to tell apart.
        The account is assembled by fixed rules from the log (overtime, a late go-ahead basket, a comeback
        from ten or more down, a decisive run, a wire-to-wire win, or one lopsided quarter, in that order of preference). Play clock times
        are spaced evenly across possessions; the engine does not model the shot clock.
      </p>
      <p className="mt-3">
        Every cup game is seeded, so the cup is identical in every browser and replays the same way. (An exhibition
        against the champion is the exception: each one is a new game, so one result means little and the running record is what to read.) A game tips off at a fixed time
        and plays for about eight minutes; afterwards it can be replayed. The model is <em>tuned</em>, not <em>validated</em>: a calibration
        script checks that each starter on a real season team scores at about his real rate (shots are shared in proportion to usage rate), and that scores per era, home win rate (about 55%), margins (about 13 points), overtime rate and the spread of team
        records over a balanced schedule look like the NBA. It has been checked against real results in one way only, by replaying real
        seasons (see Forecasts below); a meeting of teams from different eras has no real result to check, which is why every simulated
        number is still labeled &ldquo;Exhibition simulation · unvalidated model&rdquo;. Known gap: overtime is
        rarer than in the NBA (about 3% against 6%), because end-of-game fouling and strategy are not modeled.
      </p>

      <h2 id="forecast" className="display mt-10 scroll-mt-24 text-[1.9rem]">Forecasts</h2>
      <p className="mt-3">
        A forecast is the engine itself run many times on one pairing. Before a game it is stated two ways. <em>This game</em> is 400
        simulated games on the home team&apos;s court under its era&apos;s rules, as the game will be played. <em>Neutral terms</em> splits
        the pairing evenly over both courts and both teams&apos; rule sets (1,600 games when the eras differ), because rules decide a
        good deal: without a three-point line a modern team loses much of its edge.
      </p>
      <p className="mt-3">
        The win probability shown during a game starts from the forecast for that game and updates with the score and the time
        left. It assumes a lead is pulled back a little, because the engine helps the trailing side. A script checks that stated
        chances come true about that often: of games given 70% before tip-off, the favorite won 69%, and no band at any point in a
        game was off by more than six points.
      </p>
      <p className="mt-3">
        What a forecast is worth depends on the engine. Replaying each real season from 1951&ndash;52 to 2025&ndash;26 as a round robin of
        its real teams, with no knowledge of their records, simulated wins track real wins at r = 0.84 within a season, with the right
        spread between good and bad teams and an average miss of about five wins in 82. It is weaker before 1980 (r = 0.74), where the
        box score records less. That backs a forecast between teams of the same era. Between eras nothing can be checked, and the
        answer rests on the assumptions above.
      </p>

      <h2 className="display mt-10 text-[1.9rem]">Real teams are held to their records</h2>
      <p className="mt-3">
        The simulation builds a team from its players&apos; ratings, so on its own it cannot know that the 1995&ndash;96 Bulls won 72
        games. Each of the 400 real single-season teams therefore carries an anchor: a small adjustment to shooting percentage, half on
        its own shots and half off its opponents&apos;, fitted so that the team&apos;s average simulated margin against the other season
        teams matches its real net rating (points per 100 possessions, taken as points per game). The anchor is the part of a real
        team&apos;s results that individual ratings do not explain, such as fit, coaching and depth. It is calculated by simulation when the
        team pool is built. All-time, decade, college, themed and Lab rosters never played together, so they have none.
      </p>

      <h2 className="display mt-10 text-[1.9rem]">How many games it takes</h2>
      <p className="mt-3">
        {sims ? (
          <>
            Building the team pool took {(sims.anchor + sims.power).toLocaleString()} simulated games before a single cup tipped off:{" "}
            {sims.anchor.toLocaleString()} to fit the real teams&apos; anchors and {sims.power.toLocaleString()} to measure every
            team&apos;s strength.{" "}
          </>
        ) : null}
        Those are played once, when the pool is built, and nobody watches them. The count at the top of every page is the other kind:
        each Daily Cup game that has reached its final whistle since the first cup, which is the same number for everyone because the
        cup runs on the clock. Forecasts and a Ladder team&apos;s own games are simulated in the browser that asks for them and are
        not counted anywhere.
      </p>

      <h2 className="display mt-10 text-[1.9rem]">Shelves and card lines</h2>
      <p className="mt-3">
        A shelf in the Roster Lab is a challenge&apos;s pool of player-seasons, showing each player&apos;s best eligible season in order of
        the challenge&apos;s objective. The line on each card is assembled by fixed rules from observed stats and awards; nothing is
        written by hand. One part is calculated: &ldquo;led the league&rdquo; means the highest per-game average among players who
        appeared in 70% of the schedule, and the claim is dropped whenever anyone with 20 or more games averaged more. A traded
        player&apos;s season is split across teams here, so a real leader is sometimes not named; a false one never is.
      </p>

      <h2 className="display mt-10 text-[1.9rem]">Portraits</h2>
      <p className="mt-3">
        Portraits are free-licensed photos from Wikimedia Commons, matched to players through Wikidata. Each is cropped to the face and
        printed in the team&apos;s color. Where the photo is a weak picture of the right man (the face small, blurred or
        turned to a profile, or the photo taken more than ten years after he retired), it is reduced to four flat tones: an abstract
        portrait, still made from his photo. A photo is left out when no face can be found, the face is tiny, or two players share
        the frame; those players are shown by their initials. A portrait is not tied to the season on the card: it is the one free photo that exists, whichever year it was
        taken. <Link href="/credits" className="underline">Photo credits</Link>.
      </p>

      <h2 className="display mt-10 text-[1.9rem]">Limits</h2>
      <p className="mt-3">
        Normalization makes eras comparable, not equivalent. A 1960s rebound and a 2020s rebound were earned against different rules, rosters
        and styles, and every comparison depends on those assumptions. Every rating is relative to the player&apos;s own season, which
        treats all eras as equally strong; no adjustment is made for how deep each era&apos;s talent pool was. The attribute model has not yet been validated against award voting or plus-minus data.
      </p>
      <p className="mt-6 text-[0.9rem] italic text-muted">
        Source: Basketball-Reference.com via the sumitrodatta/bball-reference-datasets CSV mirror, plus curated tables for franchise lineage,
        champions and conference alignment. <Link href="/" className="underline">Back to the index</Link>.
      </p>
    </article>
  );
}
