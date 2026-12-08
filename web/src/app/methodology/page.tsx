import Link from "next/link";

export const metadata = { title: "Methodology — The Roster Almanac" };

// Static reference page. Numbers here mirror pipeline/build.py (method attr-v3); change both together.
const PROVENANCE = [
  { id: "observed", label: "Obs.", name: "Observed", text: "Copied from Basketball-Reference as recorded: per-game lines, totals, advanced stats, awards, draft, height and weight. Missing values stay missing." },
  { id: "calculated", label: "Calc.", name: "Calculated", text: "A fixed formula over observed data: true shooting relative to the league, per-36 rates, team-pace adjustment, lineup-fit terms, roster value, seeding ratings." },
  { id: "estimated", label: "Est.", name: "Estimated", text: "Output of the attribute model: the 0–99 ratings and style tags. Every rating carries a confidence; low-confidence bars are hatched." },
  { id: "subjective", label: "Subj.", name: "Subjective", text: "A judgement rule rather than a measurement, such as a recommended roster role." },
];

const COVERAGE: [string, string][] = [
  ["1951–52", "Minutes recorded: the first season player-seasons enter the universe"],
  ["1973–74", "Steals, blocks, BPM and per-100-possession stats begin; rim protection exists from here"],
  ["1977–78", "Turnovers and usage rate begin"],
  ["1979–80", "Three-point line; three-point inputs weighted by how much the league actually shoots them"],
  ["Not ingested", "Playoff statistics, nationality and birthplace, shooting hand, injuries, transactions, Finals MVP"],
];

export default function Methodology() {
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

      <h2 id="league" className="display mt-10 scroll-mt-6 text-[1.9rem]">The league simulation</h2>
      <p className="mt-3">
        The All-Time League, the Arena&apos;s best-of-seven and the Tournament Room&apos;s &ldquo;Simulate the rest&rdquo; all use one engine,
        <span className="num"> possession-v0</span>. It plays each possession out: a turnover check (playmaking against defense), a shooter
        weighted by usage and scoring, a two- or three-point attempt, a make chance from the shooter&apos;s rating against the on-court
        defense and rim protection, free throws, offensive rebounds and assists. Each era sets the pace, the share of threes and how much each
        skill counts; home games use the home team&apos;s era. A ten-man rotation plays fixed minutes. A small home edge and a small
        &ldquo;rubber band&rdquo; (leaders ease off, trailers push) keep margins realistic.
      </p>
      <p className="mt-3">
        Every game is seeded, so the league is identical in every browser and replays the same way. The model is <em>tuned</em>, not{" "}
        <em>validated</em>: a calibration script checks that scores per era, home win rate (about 55%), margins (about 13 points), overtime
        rate and the spread of team records look like the NBA. It has not been backtested against real results, which is why every simulated
        number is labelled &ldquo;Exhibition simulation · unvalidated model&rdquo; and no win probability is shown. Known gap: overtime is rarer
        than in the NBA (about 3% against 6%), because end-of-game fouling and strategy are not modelled.
      </p>

      <h2 className="display mt-10 text-[1.9rem]">Limits</h2>
      <p className="mt-3">
        Normalization makes eras comparable, not equivalent. A 1960s rebound and a 2020s rebound were earned against different rules, rosters
        and styles; the Matchup Arena&apos;s rule sets show how much each comparison depends on those assumptions. No win probability is shown
        anywhere, because none has been validated. The attribute model has not yet been validated against award voting or plus-minus data.
      </p>
      <p className="mt-6 text-[0.9rem] italic text-muted">
        Source: Basketball-Reference.com via the sumitrodatta/bball-reference-datasets CSV mirror, plus curated tables for franchise lineage,
        champions and conference alignment. <Link href="/" className="underline">Back to the index</Link>.
      </p>
    </article>
  );
}
