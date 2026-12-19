"""Build the historical basketball universe.

Stages
  1. ingest     raw CSVs -> normalized in-memory tables (observed data only)
  2. normalize  season-relative z-scores, league-relative shooting, shrinkage
  3. derive     estimated attributes (0-99) with per-attribute confidence
  4. export     web/public/data/universe.json  (compact, column-oriented)
                data/export/*.csv               (Postgres-loadable, matches db/schema.sql)

Provenance rule: every exported field is one of
  observed   copied from the source as-is (per-game stats, awards, bio)
  calculated deterministic formula over observed data (rTS, per-36, z-scores)
  estimated  model output from calculated data (attributes, style tags)
Nothing missing is filled in: absent stats stay null.
"""
from __future__ import annotations

import csv
import json
import math
import pathlib
import statistics
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
REF = ROOT / "data" / "reference"
OUT_JSON = ROOT / "web" / "public" / "data" / "universe.json"
OUT_CSV = ROOT / "data" / "export"

FIRST_SEASON = 1952          # minutes played recorded from 1951-52 onward
LAST_COMPLETE_SEASON = 2026  # 2026-27 is in progress in the source; excluded
CANDIDATE_MIN = 500          # stint minutes (scaled to an 82-game season) to be a candidate
POP_MIN = 1000               # season minutes (scaled) to enter the normalization population
SHRINK_MP = 400              # pseudo-minutes of prior play added to every minutes-based rate stat
SHRINK_TARGET_SD = -0.5      # the prior is half an sd below the 1,000-minute population mean (~fringe rotation
                             # level): a small sample is pulled toward what low-minute players produce, not
                             # toward a starter. Lower-is-better stats move the opposite way.
METHOD_VERSION = "attr-v3"
RETIRED_LAST_SEASON = LAST_COMPLETE_SEASON - 2  # last played this season or earlier -> absent 2+ full seasons
UNDRAFTED_FROM = 1978        # hardship (1971-75) and supplemental/dispersal drafts are not in the draft source;
                             # before this debut year a missing draft record proves nothing
SAMPLE_FULL_MP = 2000        # scaled minutes at which an estimate's sample-size confidence factor reaches 1
ATTEMPT_SHRUNK = {"fg3p_adj", "ftp"}  # already shrunk by attempts in stint_metrics; not shrunk again by minutes
NATION_OVERRIDE = {"nashst01": ["Canada"]}  # born in Johannesburg, raised in and capped by Canada
RUNNERS_UP = {2025: "IND", 2026: "SAS"}  # Finals losers the game file does not reach (see champions.csv)
SEASON_AWARD_FIELDS = ("allStar", "allNba", "allDef", "mvp", "dpoy", "smoy", "roy")


def rows(name):
    with open(RAW / f"{name}.csv", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def num(v):
    if v in (None, "", "NA"):
        return None
    try:
        return float(v)
    except ValueError:
        return None


def is_multi(team):
    return team in ("TOT",) or (len(team) == 3 and team[0].isdigit() and team.endswith("TM"))


# ---------------------------------------------------------------- reference
def load_reference():
    franchises, abbr_to_fr = [], {}
    with open(REF / "franchises.csv") as fh:
        for r in csv.DictReader(fh):
            abbrs = r["abbrs"].split("|")
            franchises.append({"id": r["franchise_id"], "name": r["name"], "conf": r["conference"] or None,
                               "div": r["division"] or None, "c1": r["primary_color"], "c2": r["secondary_color"],
                               "abbrs": abbrs})
            for a in abbrs:
                abbr_to_fr[a] = r["franchise_id"]
    champions = {}
    with open(REF / "champions.csv") as fh:
        for r in csv.DictReader(fh):
            champions[int(r["season"])] = r["champion_abbr"]
    missing = [s for s in range(1947, LAST_COMPLETE_SEASON + 1) if s not in champions]
    if missing:
        raise SystemExit(f"champions.csv has no champion for completed season(s) {missing}; "
                         "add a verified row or lower LAST_COMPLETE_SEASON")
    alignment = defaultdict(list)  # franchise -> [(from, to, conf, div)] as aligned that season
    with open(REF / "alignment.csv") as fh:
        for r in csv.DictReader(line for line in fh if not line.startswith("#")):
            alignment[r["franchise_id"]].append((int(r["from_season"]), int(r["to_season"]),
                                                 r["conference"], r["division"]))
    return franchises, abbr_to_fr, champions, alignment


def aligned(alignment, fr, season):
    for lo, hi, conf, div in alignment.get(fr, ()):
        if lo <= season <= hi:
            return conf, div
    return None, None


# ---------------------------------------------------------------- ingest
def ingest():
    franchises, abbr_to_fr, champions, alignment = load_reference()

    team_names = {}
    for r in rows("Team Abbrev"):
        if r["lg"] in ("NBA", "BAA"):
            team_names[(int(r["season"]), r["abbreviation"])] = r["team"]

    league = {}
    season_games = defaultdict(int)
    team_record = {}  # (season, abbr) -> (wins, losses), observed
    team_pace = {}  # (season, abbr) -> possessions per 48 (source estimate before 1973-74)
    team_rows = []  # observed team-season rows, for the relational export
    for r in rows("Team Summaries"):
        if r["lg"] not in ("NBA", "BAA"):
            continue
        s = int(r["season"])
        if r["team"] == "League Average":
            if r["lg"] == "NBA" or s not in league:
                league[s] = {"ts": num(r["ts_percent"]), "pace": num(r["pace"]), "x3par": num(r["x3p_ar"]),
                             "ortg": num(r["o_rtg"]), "ftr": num(r["f_tr"])}
        else:
            g = (num(r["w"]) or 0) + (num(r["l"]) or 0)
            season_games[s] = max(season_games[s], int(g))
            team_pace[(s, r["abbreviation"])] = num(r["pace"])
            team_record[(s, r["abbreviation"])] = (num(r["w"]), num(r["l"]))
            team_rows.append(r)

    # (season, pid) -> rows in source order (multi-team row first). BAA seasons (1947-49) are kept for
    # career facts (rings, franchises, first season); stints still start at FIRST_SEASON.
    per_game = defaultdict(list)
    for r in rows("Player Per Game"):
        if r["lg"] in ("NBA", "BAA"):
            per_game[(int(r["season"]), r["player_id"])].append(r)

    def keyed(name):
        d = {}
        for r in rows(name):
            if r["lg"] == "NBA":
                d[(int(r["season"]), r["player_id"], r["team"])] = r
        return d

    totals, adv, p100, shooting = keyed("Player Totals"), keyed("Advanced"), keyed("Per 100 Poss"), keyed("Player Shooting")

    experience = {}
    for r in rows("Player Season Info"):
        if r["lg"] == "NBA":
            experience[(int(r["season"]), r["player_id"])] = num(r["experience"])

    bios = {r["player_id"]: r for r in rows("Player Career Info")}

    draft = {}
    for r in rows("Draft Pick History"):
        if r["lg"] in ("NBA", "BAA") and r["player_id"] not in ("", "NA"):
            prev = draft.get(r["player_id"])
            # players drafted more than once in early eras: keep the most recent selection
            if prev is None or int(r["season"]) > prev["year"]:
                draft[r["player_id"]] = {"year": int(r["season"]), "round": num(r["round"]),
                                         "pick": num(r["overall_pick"]), "team": r["tm"], "college": r["college"]}

    aba_players = {r["player_id"] for r in rows("Player Season Info") if r["lg"] == "ABA"}

    awards = defaultdict(dict)  # (season, pid) -> {award: (share, winner)}
    for r in rows("Player Award Shares"):
        if not r["award"].startswith("nba "):
            continue
        key = r["award"][4:]
        awards[(int(r["season"]), r["player_id"])][key] = (num(r["share"]), r["winner"] == "TRUE")

    all_star = {(int(r["season"]), r["player_id"]) for r in rows("All-Star Selections") if r["lg"] == "NBA"}
    eos = defaultdict(dict)
    for r in rows("End of Season Teams"):
        if r["lg"] == "NBA":
            eos[(int(r["season"]), r["player_id"])][r["type"]] = r["number_tm"]

    # curated and fetched reference facts (pipeline/facts.py; data/reference/lefthanded.csv)
    facts = {}
    if (REF / "player_facts.csv").exists():
        with open(REF / "player_facts.csv") as fh:
            facts = {r["player_id"]: r for r in csv.DictReader(fh)}
    with open(REF / "lefthanded.csv") as fh:
        left = {r["player_id"] for r in csv.DictReader(line for line in fh if not line.startswith("#"))}

    # the team that lost the Finals: the champion's opponent in its last playoff game (the game file also holds
    # the ABA, whose playoffs sometimes ended later, and stops in April 2025)
    runners_up = dict(RUNNERS_UP)
    games = RAW / "Games.csv"
    if games.exists():
        alias = {"NOH": "NOP", "CHA": "CHO"}
        last = {}
        with open(games) as fh:
            for r in csv.DictReader(fh):
                s = int(r["season"])
                if r["playoff"] in ("", "0") or s not in champions:
                    continue
                pair = [alias.get(r["team1"], r["team1"]) if s >= 2014 else r["team1"],
                        alias.get(r["team2"], r["team2"]) if s >= 2014 else r["team2"]]
                if champions[s] in pair and (s not in last or r["date"] >= last[s][0]):
                    last[s] = (r["date"], pair[1] if pair[0] == champions[s] else pair[0])
        for s, (_, loser) in last.items():
            runners_up.setdefault(s, loser)

    return dict(facts=facts, left=left, runners_up=runners_up, team_record=team_record, franchises=franchises, abbr_to_fr=abbr_to_fr, champions=champions, alignment=alignment,
                team_names=team_names, team_pace=team_pace, team_rows=team_rows,
                league=league, season_games=season_games, per_game=per_game, totals=totals, adv=adv, p100=p100,
                shooting=shooting, experience=experience, bios=bios, draft=draft, aba_players=aba_players,
                awards=awards, all_star=all_star, eos=eos)


# ---------------------------------------------------------------- normalize
RATE_STATS = ["pts36", "trb36", "ast36", "stl36", "blk36", "rts", "fg3a36", "fg3p_adj", "ftp", "usg", "ast_pct",
              "trb_pct", "orb_pct", "tov_pct", "dbpm", "obpm", "bpm", "ws48", "dws48", "per", "ftr", "blk_pct", "stl_pct"]
LOWER_IS_BETTER = {"tov_pct"}
# skewed volume stats (most early-80s players took ~0 threes) get a tighter cap
Z_CAPS = {"fg3a36": 2.5, "blk36": 3.0, "ftr": 2.5}


def pace_factor(D, season, teams_mp):
    """League pace / team pace, minutes-weighted over the teams a player played for. Counting stats are
    multiplied by it, so a player on a fast team is not credited for the extra possessions. (League-wide
    pace needs no adjustment: every stat is z-scored within its own season.) 1.0 when pace is unknown."""
    lg_pace = D["league"].get(season, {}).get("pace")
    acc, w = 0.0, 0.0
    for team, mp in teams_mp:
        tp = D["team_pace"].get((season, team))
        if tp and lg_pace and mp:
            acc += (lg_pace / tp) * mp
            w += mp
    return acc / w if w else 1.0


def stint_metrics(pg, tot, ad, lg, season, pf=1.0):
    """Calculated rate stats for one stint (or season total). None where the source has no data.
    Counting stats are per 36 minutes, adjusted to league-average team pace by `pf`."""
    mp = num(tot.get("mp")) if tot else None
    if not mp:
        return None
    def per36(col):
        v = num(tot.get(col))
        return None if v is None else v * 36.0 / mp * pf
    fga, fta, pts = num(tot.get("fga")), num(tot.get("fta")), num(tot.get("pts"))
    pts36_raw = None if pts is None else pts * 36.0 / mp
    ts = None
    if fga is not None and fta is not None and pts is not None and (fga + 0.44 * fta) > 0:
        ts = pts / (2 * (fga + 0.44 * fta))
    x3p, x3pa = num(tot.get("x3p")), num(tot.get("x3pa"))
    lg3p = lg.get("lg3p")
    fg3p_adj = None
    # a player who never attempted a three has no observed three-point accuracy: leave it missing so the
    # shooting estimate drops the input (and its confidence) instead of inventing a percentage
    if x3pa and x3p is not None and lg3p is not None and season >= 1980:
        fg3p_adj = (x3p + 150 * lg3p * 0.85) / (x3pa + 150)  # attempt-based shrink toward slightly-below-league
    ft, fta_ = num(tot.get("ft")), num(tot.get("fta"))
    lgft = lg.get("lgft")
    dws = num(ad.get("dws")) if ad else None
    m = {
        "mp": mp, "pf": pf, "pts36_raw": pts36_raw,
        "pts36": per36("pts"), "trb36": per36("trb"), "ast36": per36("ast"),
        "stl36": per36("stl") if season >= 1974 else None, "blk36": per36("blk") if season >= 1974 else None,
        "fg3a36": per36("x3pa") if season >= 1980 else None,
        "ts": ts, "rts": None if ts is None or lg.get("ts") is None else ts - lg["ts"],
        "fg3p_adj": fg3p_adj,
        # share of the shrunk percentage that is the player's own shooting rather than the prior
        "rel": {"fg3p_adj": (x3pa / (x3pa + 150)) if fg3p_adj is not None else 0.0,
                "ftp": (fta_ / (fta_ + 30)) if fta_ else 0.0},
        "ftp": None if not fta_ or ft is None or lgft is None else (ft + 30 * lgft) / (fta_ + 30),
        "ftr": None if not fga or fta_ is None else fta_ / fga,
    }
    if ad:
        for src, dst in [("usg_percent", "usg"), ("ast_percent", "ast_pct"), ("trb_percent", "trb_pct"),
                         ("orb_percent", "orb_pct"), ("tov_percent", "tov_pct"), ("dbpm", "dbpm"), ("obpm", "obpm"),
                         ("bpm", "bpm"), ("ws_48", "ws48"), ("per", "per"), ("blk_percent", "blk_pct"),
                         ("stl_percent", "stl_pct")]:
            m[dst] = num(ad.get(src))
        m["dws48"] = None if dws is None else dws * 48.0 / mp
    return m


def build_population(D):
    """Season-level population (one row per player per season, multi-team rows used for traded players)
    restricted to meaningful minutes. Returns {season: {stat: (mean, sd)}} and league shooting refs."""
    lg_refs = defaultdict(lambda: {"fg3m": 0, "fg3a": 0, "ftm": 0, "fta": 0})
    for (s, pid, team), t in D["totals"].items():
        if is_multi(team):
            continue
        r = lg_refs[s]
        r["fg3m"] += num(t["x3p"]) or 0; r["fg3a"] += num(t["x3pa"]) or 0
        r["ftm"] += num(t["ft"]) or 0; r["fta"] += num(t["fta"]) or 0
    for s, r in lg_refs.items():
        lg = D["league"].setdefault(s, {})
        lg["lg3p"] = r["fg3m"] / r["fg3a"] if r["fg3a"] else None
        lg["lgft"] = r["ftm"] / r["fta"] if r["fta"] else None

    pop = defaultdict(lambda: defaultdict(list))
    season_rows = {}
    pop_rows = []
    for (s, pid), pgs in D["per_game"].items():
        if s < FIRST_SEASON or s > LAST_COMPLETE_SEASON:
            continue
        lead = pgs[0]["team"]
        tot, ad = D["totals"].get((s, pid, lead)), D["adv"].get((s, pid, lead))
        legs = [r for r in pgs if not is_multi(r["team"])] or pgs
        pf = pace_factor(D, s, [(r["team"], num((D["totals"].get((s, pid, r["team"])) or {}).get("mp")) or 0)
                                for r in legs])
        m = stint_metrics(pgs[0], tot, ad, D["league"].get(s, {}), s, pf)
        if not m:
            continue
        season_rows[(s, pid)] = m
        scale = 82.0 / max(D["season_games"].get(s, 82), 1)
        if m["mp"] * scale >= POP_MIN:
            pop_rows.append((s, m, num(pgs[0]["mp_per_game"]) or 0))
            for k in RATE_STATS:
                if m.get(k) is not None:
                    pop[s][k].append(m[k])
    dist = {}
    for s, stats in pop.items():
        dist[s] = {}
        for k, vals in stats.items():
            if len(vals) >= 20:
                dist[s][k] = (statistics.fmean(vals), statistics.pstdev(vals) or 1e-9)
    return dist, pop_rows


def composite_norms(dist, pop_rows, lg_x3par):
    """Second pass: a weighted blend of z-scores has sd < 1, so each composite is re-standardized
    against the same season population before it is mapped to the 0-99 scale."""
    acc = defaultdict(lambda: defaultdict(list))
    for s, m, mpg in pop_rows:
        Z, _, _ = derive_attributes(zscores(m, dist.get(s, {})), s, {"lg_x3par": lg_x3par.get(s)}, mpg)
        for k, v in Z.items():
            if v is not None:
                acc[s][k].append(v)
    return {s: {k: (statistics.fmean(v), statistics.pstdev(v) or 1.0) for k, v in d.items()} for s, d in acc.items()}


def standardize(Z, B, norms_s):
    A = {}
    for k, v in Z.items():
        if v is None or k not in norms_s:
            A[k] = None
            continue
        mean, sd = norms_s[k]
        A[k] = rating((v - mean) / sd + B.get(k, 0.0))
    return A


def zscores(m, dist_s):
    """Shrink each minutes-based rate stat toward a fringe-rotation prior by SHRINK_MP minutes (percentages
    are already shrunk by attempts), then z-score it against the season population."""
    z = {}
    for k in RATE_STATS:
        v = m.get(k)
        if v is None or k not in dist_s:
            continue
        mean, sd = dist_s[k]
        if k not in ATTEMPT_SHRUNK:
            prior = mean + (-SHRINK_TARGET_SD if k in LOWER_IS_BETTER else SHRINK_TARGET_SD) * sd
            v = (v * m["mp"] + prior * SHRINK_MP) / (m["mp"] + SHRINK_MP)
        zz = (v - mean) / sd
        zz = -zz if k in LOWER_IS_BETTER else zz
        cap = Z_CAPS.get(k, 3.5)
        z[k] = max(-cap, min(cap, zz))
    return z


# ---------------------------------------------------------------- derive
def rating(zv):
    """Map a composite z-score to the 0-99 display scale. Population mean -> 60, +1 sd -> 69."""
    return int(round(max(20, min(99, 60 + 9 * zv))))


def blend(z, weights, rel=None):
    """Weighted z composite over the stats that exist; returns (z, coverage 0-1).
    `rel` discounts coverage for inputs that are mostly prior (e.g. 3P% on a handful of attempts)."""
    tot_w = sum(weights.values())
    acc, w_used, w_cov = 0.0, 0.0, 0.0
    for k, w in weights.items():
        if k in z:
            acc += z[k] * w
            w_used += w
            w_cov += w * ((rel or {}).get(k, 1.0))
    if w_used == 0:
        return None, 0.0
    return acc / w_used, w_cov / tot_w


def derive_attributes(z, season, extras, mpg):
    """Raw composite z per attribute (pre-standardization), additive bonuses, and confidence.
    Confidence = share of the attribute's intended inputs that exist for this season, capped
    lower where the inputs are weak proxies (pre-1974 defense, any athleticism estimate)."""
    Z, B, C = {}, {}, {}
    sample = extras.get("sample", 1.0)  # sample-size factor: a 500-minute stint is a noisier read than 3,000
    rel = extras.get("rel")
    def put(key, weights, bonus=0.0, conf_cap=1.0):
        v, cov = blend(z, weights, rel)
        Z[key] = v
        B[key] = bonus
        C[key] = 0 if v is None else round(min(cov, conf_cap) * sample, 2)

    put("sco", {"pts36": 0.5, "rts": 0.25, "usg": 0.25})
    if season >= 1980:
        # three-point volume only means something once the league actually shoots threes:
        # its weight scales with league 3PA rate (1980: ~3% of FGA, 2020s: ~40%)
        adopt = min(1.0, (extras.get("lg_x3par") or 0) / 0.2)
        put("sho", {"rts": 0.25, "fg3p_adj": 0.15 + 0.2 * adopt, "fg3a36": 0.25 * adopt, "ftp": 0.35 - 0.15 * adopt},
            conf_cap=0.6 + 0.4 * adopt)
    else:  # no three-point line: free-throw touch and efficiency only
        put("sho", {"rts": 0.5, "ftp": 0.5}, conf_cap=0.5)
    put("pla", {"ast36": 0.55, "ast_pct": 0.35, "tov_pct": 0.10})
    put("reb", {"trb36": 0.5, "trb_pct": 0.5})
    # v2: no All-Defense/DPOY bonus. Those awards start in 1968-69 / 1982-83, so a bonus systematically
    # favoured later eras; recognition still counts in the greatness score, which is era-relative.
    def_bonus = 0.0
    if season >= 1974:
        # box-score defense (DBPM/DWS) is a noisy proxy even when fully present
        put("def", {"dbpm": 0.4, "dws48": 0.3, "stl36": 0.15, "blk36": 0.15}, bonus=def_bonus, conf_cap=0.8)
        put("rim", {"blk36": 0.6, "blk_pct": 0.4})
        put("ath", {"blk36": 0.2, "stl36": 0.2, "orb_pct": 0.3, "ftr": 0.3}, conf_cap=0.4)
    else:  # no steals/blocks/BPM tracked: defensive estimate leans on DWS and rebounding
        put("def", {"dws48": 0.6, "trb36": 0.4}, bonus=def_bonus, conf_cap=0.45)
        Z["rim"], C["rim"] = None, 0
        put("ath", {"trb36": 0.5, "ftr": 0.5}, conf_cap=0.2)
    if season >= 1974:
        put("imp", {"bpm": 0.35, "ws48": 0.35, "per": 0.3})
    else:
        put("imp", {"ws48": 0.55, "per": 0.45}, conf_cap=0.7)
    put("off", {"obpm": 0.4, "pts36": 0.2, "rts": 0.2, "ast36": 0.2})
    # overall: impact-led, plus a role/availability term (a 36-mpg star outranks a 20-mpg sparkplug)
    if season >= 1978:
        ov, cov = blend(z, {"bpm": 0.3, "ws48": 0.3, "per": 0.25, "usg": 0.15})
    else:  # no BPM/usage: impact from WS/48 and PER only
        ov, cov = blend(z, {"ws48": 0.5, "per": 0.5})
        cov = min(cov, 0.7)
    Z["ovr"] = None if ov is None else ov + 0.6 * max(-1.5, min(0.6, (mpg - 28) / 12))
    C["ovr"] = 0 if ov is None else round(cov * sample, 2)
    return Z, B, C


def style_tags(m, A, pos, ht):
    """Estimated playing-style labels (subjective-model output, shown as such in the UI)."""
    tags = []
    g = lambda k: A.get(k) or 0
    if g("pla") >= 80 and pos in ("PG", "SG"):
        tags.append("Floor general")
    if g("sco") >= 82:
        tags.append("Volume scorer")
    if g("sho") >= 78 and (m.get("fg3a36") or 0) >= 4:
        tags.append("Movement shooter" if pos in ("PG", "SG", "SF") else "Stretch big")
    if g("rim") >= 82:
        tags.append("Rim protector")
    if g("def") >= 80 and pos in ("SG", "SF") and g("sho") >= 65:
        tags.append("3-and-D wing")
    if g("reb") >= 84 and pos in ("PF", "C"):
        tags.append("Glass cleaner")
    if pos in ("PF", "C") and g("pla") >= 75:
        tags.append("Point center" if pos == "C" else "Playmaking big")
    if pos in ("PF", "C") and g("sco") >= 74 and (m.get("fg3a36") or 0) < 1 and (m.get("ftr") or 0) > 0.4:
        tags.append("Interior scorer")
    if g("def") >= 84 and "Rim protector" not in tags:
        tags.append("Stopper")
    return tags[:3]

# ---------------------------------------------------------------- relational export (db/schema.sql)
INT_STAT_COLS = ["g", "gs"]
COUNT_COLS = ["fg", "fga", "x3p", "x3pa", "ft", "fta", "orb", "drb", "trb", "ast", "stl", "blk", "tov", "pf", "pts"]


def export_relational(D, stints, out_players, attr_keys):
    """One CSV per table, in db/schema.sql column order, loadable with db/load.sh. Empty cell = NULL."""
    OUT_CSV.mkdir(parents=True, exist_ok=True)
    for old in OUT_CSV.glob("*.csv"):
        old.unlink()

    def cell(v):
        if v is None:
            return ""
        if isinstance(v, bool):
            return "true" if v else "false"
        if isinstance(v, float) and v.is_integer():
            return str(int(v))
        return v

    def write(name, header, data):
        with open(OUT_CSV / f"{name}.csv", "w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(header)
            n = 0
            for row in data:
                w.writerow([cell(v) for v in row])
                n += 1
        return n

    abbr_to_fr = D["abbr_to_fr"]
    fr_of = lambda abbr: abbr_to_fr.get(abbr, "X-" + abbr)
    lg_of = lambda season: "BAA" if season <= 1949 else "NBA"
    counts = {}

    counts["franchise"] = write("franchise", ["franchise_id", "name", "primary_color", "secondary_color", "is_defunct"],
                                ([f["id"], f["name"], f["c1"], f["c2"], f["id"].startswith("X-")] for f in D["franchises"]))

    idents = {}
    for r in rows("Team Abbrev"):
        if r["lg"] not in ("NBA", "BAA"):
            continue
        k = (r["abbreviation"], r["team"])
        lo, hi = idents.get(k, (9999, 0))
        idents[k] = (min(lo, int(r["season"])), max(hi, int(r["season"])))
    counts["franchise_identity"] = write(
        "franchise_identity", ["team_abbr", "team_name", "franchise_id", "first_season", "last_season"],
        ([a, n, fr_of(a), lo, hi] for (a, n), (lo, hi) in sorted(idents.items(), key=lambda x: (x[0][0], x[1][0]))))

    team_keys = set()
    def team_row(r):
        s_, a = int(r["season"]), r["abbreviation"]
        team_keys.add((a, s_))
        conf, div = aligned(D["alignment"], fr_of(a), s_)
        return [a, s_, r["lg"], fr_of(a), conf, div, num(r["w"]), num(r["l"]), num(r["pace"]), num(r["o_rtg"]),
                num(r["d_rtg"]), num(r["srs"]), r["playoffs"] == "TRUE"]
    counts["team_season"] = write(
        "team_season", ["team_abbr", "season", "league", "franchise_id", "conference", "division", "wins", "losses",
                        "pace", "o_rtg", "d_rtg", "srs", "made_playoffs"],
        (team_row(r) for r in D["team_rows"]))

    counts["championship"] = write("championship", ["season", "league", "team_abbr", "source_note"],
                                   ([s_, lg_of(s_), a, None] for s_, a in sorted(D["champions"].items())))

    def lg_row(s_):
        lg = D["league"].get(s_, {})
        return [s_, "NBA", D["season_games"].get(s_), lg.get("pace"), lg.get("ts"), lg.get("lg3p"), lg.get("x3par"),
                lg.get("lgft"), lg.get("ortg"), s_ >= 1952, s_ >= 1974, s_ >= 1980, s_ >= 1978, s_ >= 1978]
    counts["league_season"] = write(
        "league_season", ["season", "league", "games", "pace", "ts_pct", "fg3_pct", "fg3a_rate", "ft_pct", "o_rtg",
                          "has_minutes", "has_stl_blk", "has_three_point", "has_tov", "has_usage"],
        (lg_row(s_) for s_ in range(FIRST_SEASON, LAST_COMPLETE_SEASON + 1)))

    # every player in the source bio table, so draft picks and awards can reference them
    bios = D["bios"]
    pos_ok = lambda p: p if p not in ("", "NA") else None
    counts["player"] = write(
        "player", ["player_id", "name", "birth_date", "height_in", "weight_lb", "listed_position", "hall_of_fame"],
        ([pid, b["player"], pos_ok(b.get("birth_date")), num(b.get("ht_in_in")), num(b.get("wt")),
          pos_ok(b.get("pos")), b.get("hof") == "TRUE"] for pid, b in sorted(bios.items())))
    known = set(bios)
    counts["player_measurement"] = write(
        "player_measurement", ["player_id", "measured_season", "height_in", "weight_lb", "source"],
        ([pid, None, num(b.get("ht_in_in")), num(b.get("wt")), "listed"] for pid, b in sorted(bios.items())
         if num(b.get("ht_in_in")) is not None or num(b.get("wt")) is not None))

    def colleges():
        for pid, b in sorted(bios.items()):
            cols = [x.strip() for x in (b.get("colleges") or "").split(",") if x.strip() and x.strip() != "NA"]
            for i, c in enumerate(cols):
                yield [pid, c, i]
    counts["player_college"] = write("player_college", ["player_id", "college", "ordinal"], colleges())

    counts["draft_pick"] = write(
        "draft_pick", ["season", "league", "round", "overall_pick", "team_abbr", "player_id", "college"],
        ([int(r["season"]), r["lg"], num(r["round"]), num(r["overall_pick"]), r["tm"],
          r["player_id"] if r["player_id"] in known else None, pos_ok(r["college"])]
         for r in rows("Draft Pick History") if r["lg"] in ("NBA", "BAA")))

    final_of = {p["id"]: p["finalSeason"] for p in out_players}
    seasons = {}
    for st in stints:
        k = (st["pid"], st["season"])
        prev = seasons.get(k)
        if prev is None or st["stintIdx"] > prev["stintIdx"]:
            seasons[k] = st
    counts["player_season"] = write(
        "player_season", ["player_id", "season", "league", "age", "experience", "is_rookie", "is_final_season",
                          "traded_midseason", "final_team_abbr"],
        ([pid, s_, "NBA", st["age"], st["exp"], st["exp"] == 1, final_of.get(pid) == s_, st["traded"],
          D["per_game"][(s_, pid)][-1]["team"]] for (pid, s_), st in sorted(seasons.items())))

    missing_team = [st["id"] for st in stints if (st["team"], st["season"]) not in team_keys]
    if missing_team:
        raise SystemExit(f"stints without a team_season row: {missing_team[:5]}")
    counts["player_season_stint"] = write(
        "player_season_stint", ["stint_id", "player_id", "season", "league", "team_abbr", "franchise_id",
                                "stint_index", "position"],
        ([st["id"], st["pid"], st["season"], "NBA", st["team"], st["fr"], st["stintIdx"], st["pos"]] for st in stints))

    def stat_rows():
        for st in stints:
            t = D["totals"].get((st["season"], st["pid"], st["team"])) or {}
            yield [st["id"], "regular", *[num(t.get(c)) for c in INT_STAT_COLS], num(t.get("mp")),
                   *[num(t.get(c)) for c in COUNT_COLS]]
    counts["stat_line"] = write(
        "stat_line", ["stint_id", "split", "g", "gs", "mp", "fg", "fga", "fg3", "fg3a", "ft", "fta", "orb", "drb",
                      "trb", "ast", "stl", "blk", "tov", "pf", "pts"], stat_rows())

    adv_cols = ["per", "ts_percent", "usg_percent", "ast_percent", "trb_percent", "orb_percent", "stl_percent",
                "blk_percent", "tov_percent", "ows", "dws", "ws", "ws_48", "obpm", "dbpm", "bpm", "vorp"]
    def adv_rows():
        for st in stints:
            a = D["adv"].get((st["season"], st["pid"], st["team"])) or {}
            p100 = D["p100"].get((st["season"], st["pid"], st["team"])) or {}
            yield [st["id"], "regular", *[num(a.get(c)) for c in adv_cols], num(p100.get("o_rtg")), num(p100.get("d_rtg"))]
    counts["advanced_line"] = write(
        "advanced_line", ["stint_id", "split", "per", "ts_pct", "usg_pct", "ast_pct", "trb_pct", "orb_pct", "stl_pct",
                          "blk_pct", "tov_pct", "ows", "dws", "ws", "ws48", "obpm", "dbpm", "bpm", "vorp", "o_rtg",
                          "d_rtg"], adv_rows())

    def award_rows():
        for (s_, pid), aw in sorted(D["awards"].items()):
            for name, (share, winner) in sorted(aw.items()):
                if pid in known:
                    yield [pid, s_, name, None, share, winner]
        for s_, pid in sorted(D["all_star"]):
            if pid in known:
                yield [pid, s_, "all-star", None, None, True]
        for (s_, pid), e in sorted(D["eos"].items()):
            for kind, tier in sorted(e.items()):
                if pid in known:
                    yield [pid, s_, kind.lower(), tier, None, True]
    counts["award"] = write("award", ["player_id", "season", "award", "tier", "vote_share", "winner"], award_rows())

    counts["derived_attribute"] = write(
        "derived_attribute", ["stint_id", "attribute", "value", "confidence", "method_version", "provenance"],
        ([st["id"], k, st["A"][k], st["C"].get(k), METHOD_VERSION, "estimated"]
         for st in stints for k in attr_keys if st["A"].get(k) is not None))
    counts["style_tag"] = write("style_tag", ["stint_id", "tag", "provenance", "method_version"],
                                ([st["id"], t, "estimated", METHOD_VERSION] for st in stints for t in st["tags"]))
    print("relational export: " + ", ".join(f"{k}={v}" for k, v in counts.items()))


def main():
    D = ingest()
    dist, pop_rows = build_population(D)
    norms = composite_norms(dist, pop_rows, {k: v.get("x3par") for k, v in D["league"].items()})
    champions, abbr_to_fr = D["champions"], D["abbr_to_fr"]

    # ---- players (observed bio + calculated career aggregates)
    players = {}
    career = defaultdict(lambda: {"seasons": set(), "franchises": set(), "rings": 0, "mvp": 0, "as": 0,
                                  "allnba": 0, "alldef": 0, "dpoy": 0, "smoy": 0, "roy": 0, "mip": 0,
                                  "last": 0, "first": 9999, "last_age": None})
    for (s, pid), pgs in D["per_game"].items():
        if s > LAST_COMPLETE_SEASON + 1:
            continue
        c = career[pid]
        if s <= LAST_COMPLETE_SEASON:
            c["seasons"].add(s)
        if s >= c["last"]:
            c["last"] = s
            c["last_age"] = num(pgs[0]["age"])
        c["first"] = min(c["first"], s)
        if s <= LAST_COMPLETE_SEASON:
            for r in pgs:
                if not is_multi(r["team"]):
                    c["franchises"].add(abbr_to_fr.get(r["team"], "X-" + r["team"]))
            final_team = pgs[-1]["team"]
            if champions.get(s) == final_team:
                c["rings"] += 1
            aw = D["awards"].get((s, pid), {})
            for k in ("mvp", "dpoy", "smoy", "roy", "mip"):
                if aw.get(k, (0, False))[1]:
                    c[k] += 1
            if (s, pid) in D["all_star"]:
                c["as"] += 1
            e = D["eos"].get((s, pid), {})
            if "All-NBA" in e:
                c["allnba"] += 1
            if "All-Defense" in e:
                c["alldef"] += 1

    # ---- stints
    # MVP voting rules changed (players voted until 1980), so raw vote shares are not comparable across eras:
    # greatness uses each season's share relative to that season's top vote-getter.
    mvp_max = defaultdict(float)
    for (s_, _pid), aw_ in D["awards"].items():
        mvp_max[s_] = max(mvp_max[s_], aw_.get("mvp", (0, False))[0] or 0)
    stints = []
    for (s, pid), pgs in sorted(D["per_game"].items()):
        if s < FIRST_SEASON or s > LAST_COMPLETE_SEASON:
            continue
        team_rows = [r for r in pgs if not is_multi(r["team"])]
        traded = len(team_rows) > 1
        scale = 82.0 / max(D["season_games"].get(s, 82), 1)
        lg = D["league"].get(s, {})
        aw = D["awards"].get((s, pid), {})
        e = D["eos"].get((s, pid), {})
        season_awards = {
            "allStar": (s, pid) in D["all_star"], "allNba": e.get("All-NBA"), "allDef": e.get("All-Defense"),
            "mvp": aw.get("mvp", (0, False))[1], "mvpShare": round(aw.get("mvp", (0, False))[0] or 0, 3),
            "dpoy": aw.get("dpoy", (0, False))[1], "smoy": aw.get("smoy", (0, False))[1],
            "roy": aw.get("roy", (0, False))[1]}
        split_awards = ([("All-Star" if season_awards["allStar"] else None),
                         (f"All-NBA {season_awards['allNba']}" if season_awards["allNba"] else None),
                         (f"All-Defense {season_awards['allDef']}" if season_awards["allDef"] else None),
                         ("MVP" if season_awards["mvp"] else None), ("DPOY" if season_awards["dpoy"] else None),
                         ("Sixth Man" if season_awards["smoy"] else None), ("ROY" if season_awards["roy"] else None)])
        split_awards = [a for a in split_awards if a]
        for idx, r in enumerate(team_rows):
            team = r["team"]
            tot, ad = D["totals"].get((s, pid, team)), D["adv"].get((s, pid, team))
            m = stint_metrics(r, tot, ad, lg, s, pace_factor(D, s, [(team, num((tot or {}).get("mp")) or 0)]))
            if not m or m["mp"] * scale < CANDIDATE_MIN:
                continue
            z = zscores(m, dist.get(s, {}))
            sample = math.sqrt(min(1.0, m["mp"] * scale / SAMPLE_FULL_MP))
            extras = {"all_def": None if traded else e.get("All-Defense"),
                      "dpoy": False if traded else aw.get("dpoy", (0, False))[1],
                      "lg_x3par": lg.get("x3par"), "sample": sample, "rel": m["rel"]}
            mpg = num(r["mp_per_game"]) or 0
            Z, B, C = derive_attributes(z, s, extras, mpg)
            A = standardize(Z, B, norms.get(s, {}))
            n_ovr = norms.get(s, {}).get("ovr")
            ovr_std = 0.0 if Z["ovr"] is None or not n_ovr else (Z["ovr"] - n_ovr[0]) / n_ovr[1]
            mvp_share, mvp_won = aw.get("mvp", (0, False))
            mvp_rel = (mvp_share or 0) / mvp_max[s] if mvp_max.get(s) else 0.0
            all_nba = e.get("All-NBA")
            all_star = (s, pid) in D["all_star"]
            accolade = 0.8 * mvp_rel + {"1st": 0.6, "2nd": 0.45, "3rd": 0.3}.get(all_nba, 0) + (0.2 if all_star else 0)
            mvp_bonus = 0.5 if mvp_won else 0.0
            final_team = team_rows[-1]["team"]
            ring = champions.get(s) == team and team == final_team
            # Season awards (All-Star, All-NBA, MVP...) carry no team in the source. For a traded player they
            # cannot be credited to either stint without inventing an attribution, so they stay off the stint
            # (and out of its greatness score) and are listed as split-season awards instead.
            if traded:
                accolade = mvp_bonus = 0.0
            # A title counts for more when the player was one of the team's stars that season.
            ring_credit = (0.35 if (all_nba or all_star) and not traded else 0.1) if ring else 0.0
            # historical greatness: era-relative box-score impact + contemporaneous recognition (observed awards).
            # attr-v3 leans harder on recognition: before 1973-74 the box score has no steals, blocks or BPM, so
            # impact alone sank defensive greats (Russell rated below a 2016-17 Isaiah Thomas). Voting saw them play.
            A["grt"] = int(round(max(20, min(99, 58 + 7 * (0.55 * ovr_std + 1.4 * accolade + mvp_bonus + ring_credit)))))
            # greatness leans on award voting, which starts in 1955-56 (MVP) / 1968-69 (All-Defense)
            C["grt"] = round(C.get("ovr", 0) * (1.0 if s >= 1956 else 0.7), 2)
            fr = abbr_to_fr.get(team, "X-" + team)
            conf, div = aligned(D["alignment"], fr, s)
            bio = D["bios"].get(pid, {})
            ht = num(bio.get("ht_in_in"))
            pos = r["pos"] if r["pos"] != "NA" else None
            shoot = D["shooting"].get((s, pid, team))
            per100 = D["p100"].get((s, pid, team))
            stints.append({
                "id": f"{pid}:{s}:{team}", "pid": pid, "season": s, "team": team,
                "fr": fr, "conf": conf, "div": div, "teamName": D["team_names"].get((s, team), team),
                "age": num(r["age"]), "pos": pos, "traded": traded, "stintIdx": idx,
                "exp": D["experience"].get((s, pid)),
                # observed per-game line
                "g": num(r["g"]), "gs": num(r["gs"]), "mpg": mpg, "ppg": num(r["pts_per_game"]),
                "rpg": num(r["trb_per_game"]), "apg": num(r["ast_per_game"]), "spg": num(r["stl_per_game"]),
                "bpg": num(r["blk_per_game"]), "tov": num(r["tov_per_game"]), "fgp": num(r["fg_percent"]),
                "fg3p": num(r["x3p_percent"]), "fg3a": num(r["x3pa_per_game"]), "ftp": num(r["ft_percent"]),
                # what the simulation needs to play a man as he played: his shots, his trips to the line, his fouls
                "fga": num(r["fga_per_game"]), "fta": num(r["fta_per_game"]), "pf": num(r["pf_per_game"]),
                # observed advanced (source-calculated)
                "per": num(ad.get("per")) if ad else None, "tsp": num(ad.get("ts_percent")) if ad else None,
                "usg": num(ad.get("usg_percent")) if ad else None, "ws": num(ad.get("ws")) if ad else None,
                "ws48": num(ad.get("ws_48")) if ad else None, "bpm": num(ad.get("bpm")) if ad else None,
                "obpm": num(ad.get("obpm")) if ad else None, "dbpm": num(ad.get("dbpm")) if ad else None,
                "vorp": num(ad.get("vorp")) if ad else None,
                "ortg": num(per100.get("o_rtg")) if per100 else None,
                "drtg": num(per100.get("d_rtg")) if per100 else None,
                "dunks": num(shoot.get("num_of_dunks")) if shoot else None,
                # calculated
                "rts": None if m["rts"] is None else round(m["rts"], 4),
                "pts36": None if m["pts36_raw"] is None else round(m["pts36_raw"], 1),
                "pts36pa": None if m["pts36"] is None else round(m["pts36"], 1),  # adjusted to league-average team pace
                "paceFactor": round(m["pf"], 3),
                # awards (observed); credited to the stint only when the season had one team
                **({k: v for k, v in season_awards.items()} if not traded else
                   {"allStar": False, "allNba": None, "allDef": None, "mvp": False, "mvpShare": 0,
                    "dpoy": False, "smoy": False, "roy": False}),
                "splitAwards": split_awards if traded else [],
                "ring": ring,
                # the team's record that season (observed)
                "teamW": D["team_record"].get((s, team), (None, None))[0],
                "teamL": D["team_record"].get((s, team), (None, None))[1],
                # estimated
                "A": A, "C": C,
                "tags": style_tags(m, A, pos, ht),
            })
            players.setdefault(pid, None)

    # ---- player records
    out_players = []
    for pid in players:
        bio, c, dr = D["bios"].get(pid, {}), career[pid], D["draft"].get(pid)
        cols = [x.strip() for x in (bio.get("colleges") or "").split(",") if x.strip() and x.strip() != "NA"]
        last = c["last"]
        # retirement is only asserted after 2+ absent seasons, or 1 absent season at 34+; otherwise unknown
        if c["seasons"] and last <= RETIRED_LAST_SEASON:
            final_status = "retired"
        elif c["seasons"] and last == RETIRED_LAST_SEASON + 1 and (c["last_age"] or 0) >= 34:
            final_status = "retired"
        elif c["seasons"] and last <= LAST_COMPLETE_SEASON:
            final_status = "inactive"
        else:
            final_status = "active"
        f = D["facts"].get(pid, {})
        born_in = f.get("born_country") or None
        cit = [c for c in (f.get("nations") or "").split("|") if c]
        abroad = [c for c in cit if c != "United States"]
        # the countries a man could be picked for: none if he was born in the United States or holds only its
        # citizenship (a serviceman's son born abroad); his birthplace if he is a citizen of it or of nowhere on
        # record; otherwise his other citizenships (born in one country, raised in another)
        if not born_in or born_in == "United States" or (cit and not abroad):
            nations = []
        elif born_in in abroad or not abroad:
            nations = [born_in]
        else:
            nations = sorted(abroad)
        nations = NATION_OVERRIDE.get(pid, nations)
        kin = lambda k: sorted(x for x in (f.get(k) or "").split("|") if x)
        out_players.append({
            "country": born_in, "nations": nations,
            "fatherOf": kin("father_of"), "sonOf": kin("son_of"), "brotherOf": kin("brother_of"),
            "left": pid in D["left"], "aba": pid in D["aba_players"],
            "id": pid, "name": bio.get("player") or pid, "ht": num(bio.get("ht_in_in")), "wt": num(bio.get("wt")),
            "born": bio.get("birth_date") if bio.get("birth_date") not in ("", "NA") else None,
            "colleges": cols, "pos": bio.get("pos") if bio.get("pos") not in ("", "NA") else None,
            "hof": bio.get("hof") == "TRUE",
            "draft": None if not dr else {"year": dr["year"], "round": dr["round"], "pick": dr["pick"], "team": dr["team"]},
            # true: no NBA/BAA draft record, no ABA career, debut after the hardship/supplemental-draft era.
            # null: no record but the source cannot prove it (earlier debut or ABA career). false: drafted.
            "undrafted": False if dr else (True if pid not in D["aba_players"] and c["first"] >= UNDRAFTED_FROM
                                           else None),
            "first": c["first"], "last": min(last, LAST_COMPLETE_SEASON + 1),
            "finalSeason": max(c["seasons"]) if final_status == "retired" else None,
            "careerStatus": final_status,
            "rings": c["rings"], "mvps": c["mvp"], "allStars": c["as"], "allNba": c["allnba"],
            "allDef": c["alldef"], "dpoys": c["dpoy"], "smoys": c["smoy"], "roys": c["roy"],
            "franchises": sorted(c["franchises"]), "seasons": len(c["seasons"]),
        })

    # ---- league seasons
    league = []
    for s in range(FIRST_SEASON, LAST_COMPLETE_SEASON + 1):
        lg = D["league"].get(s, {})
        league.append({"season": s, "ts": lg.get("ts"), "pace": lg.get("pace"), "x3par": lg.get("x3par"),
                       "ortg": lg.get("ortg"), "lg3p": round(lg["lg3p"], 4) if lg.get("lg3p") else None,
                       "games": D["season_games"].get(s), "champion": champions.get(s),
                       "runnerUp": D["runners_up"].get(s)})

    # ---- compact export: column-oriented stints
    stint_cols = [k for k in stints[0].keys() if k not in ("A", "C")]
    attr_keys = ["sco", "sho", "pla", "reb", "def", "rim", "ath", "imp", "off", "ovr", "grt"]
    conf_keys = ["sco", "sho", "pla", "reb", "def", "rim", "ath", "imp", "off", "ovr", "grt"]
    universe = {
        "meta": {
            "source": "Basketball-Reference.com via sumitrodatta/bball-reference-datasets (CSV mirror)",
            "curated": ["data/reference/champions.csv", "data/reference/franchises.csv",
                        "data/reference/alignment.csv", "data/reference/lefthanded.csv"],
            "fetched": "data/reference/player_facts.csv: birthplace, citizenship and relatives from Wikidata (CC0)",
            "careerScope": "NBA and BAA (1946-49); ABA statistics and awards are not included",
            "seasons": [FIRST_SEASON, LAST_COMPLETE_SEASON], "candidateMinMinutes": CANDIDATE_MIN,
            "populationMinMinutes": POP_MIN, "shrinkMinutes": SHRINK_MP,
            "notIngested": ["jersey numbers", "handedness beyond a short curated list", "injuries", "playoff statistics",
                            "Finals MVP", "transactions"],
        },
        "franchises": D["franchises"],
        "league": league,
        "players": out_players,
        "stintCols": stint_cols, "attrKeys": attr_keys, "confKeys": conf_keys,
        "stints": [[st[k] for k in stint_cols] + [[st["A"].get(k) for k in attr_keys],
                                                  [st["C"].get(k) for k in conf_keys]] for st in stints],
    }
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_JSON, "w") as fh:
        json.dump(universe, fh, separators=(",", ":"))

    export_relational(D, stints, out_players, attr_keys)

    print(f"players={len(out_players)} stints={len(stints)} -> {OUT_JSON} ({OUT_JSON.stat().st_size/1e6:.1f} MB)")


if __name__ == "__main__":
    main()
