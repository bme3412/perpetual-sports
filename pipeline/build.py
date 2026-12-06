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
SHRINK_MP = 400              # pseudo-minutes of league-average play added to every rate stat
LAST_DANCE_MAX = 2025        # a player's final season only counts if they have not played since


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
    return franchises, abbr_to_fr, champions


# ---------------------------------------------------------------- ingest
def ingest():
    franchises, abbr_to_fr, champions = load_reference()

    team_names = {}
    for r in rows("Team Abbrev"):
        if r["lg"] == "NBA":
            team_names[(int(r["season"]), r["abbreviation"])] = r["team"]

    league = {}
    season_games = defaultdict(int)
    for r in rows("Team Summaries"):
        if r["lg"] != "NBA":
            continue
        s = int(r["season"])
        if r["team"] == "League Average":
            league[s] = {"ts": num(r["ts_percent"]), "pace": num(r["pace"]), "x3par": num(r["x3p_ar"]),
                         "ortg": num(r["o_rtg"]), "ftr": num(r["f_tr"])}
        else:
            g = (num(r["w"]) or 0) + (num(r["l"]) or 0)
            season_games[s] = max(season_games[s], int(g))

    per_game = defaultdict(list)  # (season, pid) -> rows in source order (multi-team row first)
    for r in rows("Player Per Game"):
        if r["lg"] == "NBA":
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

    return dict(franchises=franchises, abbr_to_fr=abbr_to_fr, champions=champions, team_names=team_names,
                league=league, season_games=season_games, per_game=per_game, totals=totals, adv=adv, p100=p100,
                shooting=shooting, experience=experience, bios=bios, draft=draft, aba_players=aba_players,
                awards=awards, all_star=all_star, eos=eos)


# ---------------------------------------------------------------- normalize
RATE_STATS = ["pts36", "trb36", "ast36", "stl36", "blk36", "rts", "fg3a36", "fg3p_adj", "ftp", "usg", "ast_pct",
              "trb_pct", "orb_pct", "tov_pct", "dbpm", "obpm", "bpm", "ws48", "dws48", "per", "ftr", "blk_pct", "stl_pct"]
LOWER_IS_BETTER = {"tov_pct"}
# skewed volume stats (most early-80s players took ~0 threes) get a tighter cap
Z_CAPS = {"fg3a36": 2.5, "blk36": 3.0, "ftr": 2.5}


def stint_metrics(pg, tot, ad, lg, season):
    """Calculated rate stats for one stint (or season total). None where the source has no data."""
    mp = num(tot.get("mp")) if tot else None
    if not mp:
        return None
    def per36(col):
        v = num(tot.get(col))
        return None if v is None else v * 36.0 / mp
    fga, fta, pts = num(tot.get("fga")), num(tot.get("fta")), num(tot.get("pts"))
    ts = None
    if fga is not None and fta is not None and pts is not None and (fga + 0.44 * fta) > 0:
        ts = pts / (2 * (fga + 0.44 * fta))
    x3p, x3pa = num(tot.get("x3p")), num(tot.get("x3pa"))
    lg3p = lg.get("lg3p")
    fg3p_adj = None
    if x3pa is not None and x3p is not None and lg3p is not None and season >= 1980:
        fg3p_adj = (x3p + 150 * lg3p * 0.85) / (x3pa + 150)  # shrink toward slightly-below-league average
    ft, fta_ = num(tot.get("ft")), num(tot.get("fta"))
    dws = num(ad.get("dws")) if ad else None
    m = {
        "mp": mp,
        "pts36": per36("pts"), "trb36": per36("trb"), "ast36": per36("ast"),
        "stl36": per36("stl") if season >= 1974 else None, "blk36": per36("blk") if season >= 1974 else None,
        "fg3a36": per36("x3pa") if season >= 1980 else None,
        "ts": ts, "rts": None if ts is None or lg.get("ts") is None else ts - lg["ts"],
        "fg3p_adj": fg3p_adj,
        "ftp": None if not fta_ else (ft + 30 * lg.get("lgft", 0.75)) / (fta_ + 30),
        "ftr": None if not fga else (fta_ or 0) / fga,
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
        lg["lgft"] = r["ftm"] / r["fta"] if r["fta"] else 0.75

    pop = defaultdict(lambda: defaultdict(list))
    season_rows = {}
    pop_rows = []
    for (s, pid), pgs in D["per_game"].items():
        if s < FIRST_SEASON or s > LAST_COMPLETE_SEASON:
            continue
        lead = pgs[0]["team"]
        tot, ad = D["totals"].get((s, pid, lead)), D["adv"].get((s, pid, lead))
        m = stint_metrics(pgs[0], tot, ad, D["league"].get(s, {}), s)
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
    """Shrink each rate stat toward the population mean by SHRINK_MP minutes, then z-score it."""
    z = {}
    for k in RATE_STATS:
        v = m.get(k)
        if v is None or k not in dist_s:
            continue
        mean, sd = dist_s[k]
        v = (v * m["mp"] + mean * SHRINK_MP) / (m["mp"] + SHRINK_MP)
        zz = (v - mean) / sd
        zz = -zz if k in LOWER_IS_BETTER else zz
        cap = Z_CAPS.get(k, 3.5)
        z[k] = max(-cap, min(cap, zz))
    return z


# ---------------------------------------------------------------- derive
def rating(zv):
    """Map a composite z-score to the 0-99 display scale. Population mean -> 60, +1 sd -> 69."""
    return int(round(max(20, min(99, 60 + 9 * zv))))


def blend(z, weights):
    """Weighted z composite over the stats that exist; returns (z, coverage 0-1)."""
    tot_w = sum(weights.values())
    acc, w_used = 0.0, 0.0
    for k, w in weights.items():
        if k in z:
            acc += z[k] * w
            w_used += w
    if w_used == 0:
        return None, 0.0
    return acc / w_used, w_used / tot_w


def derive_attributes(z, season, extras, mpg):
    """Raw composite z per attribute (pre-standardization), additive bonuses, and confidence.
    Confidence = share of the attribute's intended inputs that exist for this season, capped
    lower where the inputs are weak proxies (pre-1974 defense, any athleticism estimate)."""
    Z, B, C = {}, {}, {}
    def put(key, weights, bonus=0.0, conf_cap=1.0):
        v, cov = blend(z, weights)
        Z[key] = v
        B[key] = bonus
        C[key] = 0 if v is None else round(min(cov, conf_cap), 2)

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
    def_bonus = {"1st": 0.4, "2nd": 0.2}.get(extras.get("all_def"), 0.0) + (0.4 if extras.get("dpoy") else 0.0)
    if season >= 1974:
        put("def", {"dbpm": 0.4, "dws48": 0.3, "stl36": 0.15, "blk36": 0.15}, bonus=def_bonus)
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
    ov, _ = blend(z, {"bpm": 0.3, "ws48": 0.3, "per": 0.25, "usg": 0.15}) if season >= 1978 else blend(
        z, {"ws48": 0.5, "per": 0.5})
    Z["ovr"] = None if ov is None else ov + 0.6 * max(-1.5, min(0.6, (mpg - 28) / 12))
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


def main():
    D = ingest()
    dist, pop_rows = build_population(D)
    norms = composite_norms(dist, pop_rows, {k: v.get("x3par") for k, v in D["league"].items()})
    champions, abbr_to_fr = D["champions"], D["abbr_to_fr"]

    # ---- players (observed bio + calculated career aggregates)
    players = {}
    career = defaultdict(lambda: {"seasons": set(), "franchises": set(), "rings": 0, "mvp": 0, "as": 0,
                                  "allnba": 0, "alldef": 0, "dpoy": 0, "smoy": 0, "roy": 0, "mip": 0,
                                  "last": 0, "first": 9999})
    for (s, pid), pgs in D["per_game"].items():
        if s > LAST_COMPLETE_SEASON + 1:
            continue
        c = career[pid]
        if s <= LAST_COMPLETE_SEASON:
            c["seasons"].add(s)
        c["last"] = max(c["last"], s)
        c["first"] = min(c["first"], s)
        if s <= LAST_COMPLETE_SEASON:
            for r in pgs:
                if not is_multi(r["team"]):
                    c["franchises"].add(abbr_to_fr.get(r["team"], r["team"]))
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
        for idx, r in enumerate(team_rows):
            team = r["team"]
            tot, ad = D["totals"].get((s, pid, team)), D["adv"].get((s, pid, team))
            m = stint_metrics(r, tot, ad, lg, s)
            if not m or m["mp"] * scale < CANDIDATE_MIN:
                continue
            z = zscores(m, dist.get(s, {}))
            extras = {"all_def": e.get("All-Defense"), "dpoy": aw.get("dpoy", (0, False))[1], "lg_x3par": lg.get("x3par")}
            mpg = num(r["mp_per_game"]) or 0
            Z, B, C = derive_attributes(z, s, extras, mpg)
            A = standardize(Z, B, norms.get(s, {}))
            n_ovr = norms.get(s, {}).get("ovr")
            ovr_std = 0.0 if Z["ovr"] is None or not n_ovr else (Z["ovr"] - n_ovr[0]) / n_ovr[1]
            mvp_share = aw.get("mvp", (0, False))[0] or 0
            accolade = (mvp_share * 1.0 + {"1st": 0.6, "2nd": 0.4, "3rd": 0.25}.get(e.get("All-NBA"), 0)
                        + (0.2 if (s, pid) in D["all_star"] else 0))
            final_team = team_rows[-1]["team"]
            ring = champions.get(s) == team and team == final_team
            # historical greatness: era-relative dominance + contemporaneous recognition (observed awards)
            A["grt"] = int(round(max(20, min(99, 58 + 7 * (0.8 * ovr_std + accolade + (0.15 if ring else 0))))))
            bio = D["bios"].get(pid, {})
            ht = num(bio.get("ht_in_in"))
            pos = r["pos"] if r["pos"] != "NA" else None
            shoot = D["shooting"].get((s, pid, team))
            per100 = D["p100"].get((s, pid, team))
            stints.append({
                "id": f"{pid}:{s}:{team}", "pid": pid, "season": s, "team": team,
                "fr": abbr_to_fr.get(team, "DEFUNCT"), "teamName": D["team_names"].get((s, team), team),
                "age": num(r["age"]), "pos": pos, "traded": traded, "stintIdx": idx,
                "exp": D["experience"].get((s, pid)),
                # observed per-game line
                "g": num(r["g"]), "gs": num(r["gs"]), "mpg": mpg, "ppg": num(r["pts_per_game"]),
                "rpg": num(r["trb_per_game"]), "apg": num(r["ast_per_game"]), "spg": num(r["stl_per_game"]),
                "bpg": num(r["blk_per_game"]), "tov": num(r["tov_per_game"]), "fgp": num(r["fg_percent"]),
                "fg3p": num(r["x3p_percent"]), "fg3a": num(r["x3pa_per_game"]), "ftp": num(r["ft_percent"]),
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
                "pts36": None if m["pts36"] is None else round(m["pts36"], 1),
                # awards (observed)
                "allStar": (s, pid) in D["all_star"], "allNba": e.get("All-NBA"), "allDef": e.get("All-Defense"),
                "mvp": aw.get("mvp", (0, False))[1], "mvpShare": round(mvp_share, 3),
                "dpoy": aw.get("dpoy", (0, False))[1], "smoy": aw.get("smoy", (0, False))[1],
                "roy": aw.get("roy", (0, False))[1], "ring": ring,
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
        out_players.append({
            "id": pid, "name": bio.get("player") or pid, "ht": num(bio.get("ht_in_in")), "wt": num(bio.get("wt")),
            "born": bio.get("birth_date") if bio.get("birth_date") not in ("", "NA") else None,
            "colleges": cols, "pos": bio.get("pos") if bio.get("pos") not in ("", "NA") else None,
            "hof": bio.get("hof") == "TRUE",
            "draft": None if not dr else {"year": dr["year"], "round": dr["round"], "pick": dr["pick"], "team": dr["team"]},
            # 'undrafted' only asserted when there is no NBA/BAA draft record AND no ABA career (ABA-direct
            # players were often drafted by ABA clubs, which this source does not cover)
            "undrafted": dr is None and pid not in D["aba_players"] and c["first"] >= 1960,
            "first": c["first"], "last": min(last, LAST_COMPLETE_SEASON + 1),
            "finalSeason": max(c["seasons"]) if c["seasons"] and last <= LAST_DANCE_MAX else None,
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
                       "games": D["season_games"].get(s), "champion": champions.get(s)})

    # ---- compact export: column-oriented stints
    stint_cols = [k for k in stints[0].keys() if k not in ("A", "C")]
    attr_keys = ["sco", "sho", "pla", "reb", "def", "rim", "ath", "imp", "off", "ovr", "grt"]
    conf_keys = ["sco", "sho", "pla", "reb", "def", "rim", "ath", "imp", "off"]
    universe = {
        "meta": {
            "source": "Basketball-Reference.com via sumitrodatta/bball-reference-datasets (CSV mirror)",
            "curated": ["data/reference/champions.csv", "data/reference/franchises.csv"],
            "seasons": [FIRST_SEASON, LAST_COMPLETE_SEASON], "candidateMinMinutes": CANDIDATE_MIN,
            "populationMinMinutes": POP_MIN, "shrinkMinutes": SHRINK_MP,
            "notIngested": ["nationality/birthplace", "handedness", "injuries", "playoff statistics",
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

    # ---- relational CSV export (db/schema.sql)
    OUT_CSV.mkdir(parents=True, exist_ok=True)
    def write(name, header, data):
        with open(OUT_CSV / f"{name}.csv", "w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(header)
            w.writerows(data)
    write("player", ["player_id", "name", "height_in", "weight_lb", "birth_date", "listed_position", "hall_of_fame"],
          [[p["id"], p["name"], p["ht"], p["wt"], p["born"], p["pos"], p["hof"]] for p in out_players])
    write("player_season_stint", ["stint_id", "player_id", "season", "team_abbr", "franchise_id", "age", "position",
                                  "stint_index", "games", "games_started", "mpg", "ppg", "rpg", "apg", "spg", "bpg",
                                  "fg_pct", "fg3_pct", "ft_pct", "per", "ts_pct", "usg_pct", "ws", "ws48", "bpm", "vorp"],
          [[st["id"], st["pid"], st["season"], st["team"], st["fr"], st["age"], st["pos"], st["stintIdx"], st["g"],
            st["gs"], st["mpg"], st["ppg"], st["rpg"], st["apg"], st["spg"], st["bpg"], st["fgp"], st["fg3p"],
            st["ftp"], st["per"], st["tsp"], st["usg"], st["ws"], st["ws48"], st["bpm"], st["vorp"]] for st in stints])
    write("derived_attribute", ["stint_id", "attribute", "value", "confidence", "method_version"],
          [[st["id"], k, st["A"][k], st["C"].get(k), "attr-v1"] for st in stints for k in attr_keys
           if st["A"].get(k) is not None])

    print(f"players={len(out_players)} stints={len(stints)} -> {OUT_JSON} ({OUT_JSON.stat().st_size/1e6:.1f} MB)")


if __name__ == "__main__":
    main()
