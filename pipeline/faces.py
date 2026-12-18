"""Player portraits from Wikimedia Commons.

Every player in the universe is looked up on Wikidata by Basketball-Reference id. Where Wikidata names a
free-licensed Commons photo, the photo is downloaded, the face is found and cropped, and a small grayscale
portrait is written for the web app to tint in the team's colour.

Stages (each one is resumable: rerun to continue)
  1. lookup    Wikidata: Basketball-Reference id -> Commons file          data/raw/faces/wikidata.csv
  2. info      Commons: thumbnail URL, author, licence, date              data/raw/faces/info.json
  3. download  the 960px thumbnails                                       data/raw/faces/src/<id>.jpg
  4. detect    face boxes (pipeline/faces.swift, macOS Vision)            data/raw/faces/detect.jsonl
  5. alternates  for a player whose photo fails: others from his Commons category, then stages 3-4 again
                                                                          data/raw/faces/alternates.json
  6. crop      gates, crop, tone                                          web/public/faces/<id>.webp
                                                                          web/public/data/faces.json (credits)
                                                                          data/raw/faces/review.html (human check)

A photo is rejected, and the app shows a monogram, when: the licence is not public domain / CC0 / CC BY /
CC BY-SA; no face is found; the face is tiny; or two faces are of similar size (it could be the wrong man).

A photo that is the right man but a weak picture of him (the face small, turned to a profile, blurred, or
taken long after he retired) is kept as an abstract portrait: the same crop reduced to four flat tones, which
reads as a stencil of him and hides what the photo lacks. faces.json marks these with "s": 1.
data/reference/faces_overrides.csv overrules the gates one player at a time.

--headshots adds NBA.com's, then Basketball-Reference's, headshots for players still without a face. Those are copyrighted, not free:
see headshots(). Leave the flag off for a build made only of free photos.

Needs Pillow, and macOS with the Swift toolchain for stage 4.
"""
from __future__ import annotations

import csv
import datetime
import html
import io
import json
import math
import os
import pathlib
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

from PIL import Image, ImageFilter, ImageOps

ROOT = pathlib.Path(__file__).resolve().parent.parent
WORK = ROOT / "data" / "raw" / "faces"
SRC = WORK / "src"
UNIVERSE = ROOT / "web" / "public" / "data" / "universe.json"
OVERRIDES = ROOT / "data" / "reference" / "faces_overrides.csv"
OUT_DIR = ROOT / "web" / "public" / "faces"
OUT_JSON = ROOT / "web" / "public" / "data" / "faces.json"
# Portraits cut from photos that are not free (--headshots) go apart from the free ones, and both paths are in
# .gitignore: they can be used locally but never published with the repository.
OUT_X_DIR = ROOT / "web" / "public" / "faces-x"
OUT_X_JSON = ROOT / "web" / "public" / "data" / "faces-x.json"

# Wikimedia asks automated clients to identify themselves; set FACES_UA to add a contact address.
UA = os.environ.get("FACES_UA", "PerpetualSportsFaces/1.0 (portrait pipeline script)")
WIDTHS = (960, 500, 330, 250)  # standard Commons thumbnail widths, largest first. Other widths, and the
                       # original files, are rate-limited hard (HTTP 429), so only these are ever requested.
PAUSE = 3.0            # seconds between downloads at best; the pace slows itself when Commons refuses
MAX_PAUSE = 30.0
SIZE = 256             # output portrait, px square
FRAME = 1.9            # crop side as a multiple of the detected face height
MIN_FACE = 72          # px: a smaller face is mush once enlarged
MAX_YAW = 0.62         # radians, about 35 degrees: a face turned further is kept only if it is a good one
TURNED_QUALITY = 0.45  # ...meaning at least this capture quality: a clear three-quarter view, not a profile
HARD_YAW = 1.05        # about 60 degrees: a profile whatever its quality
MIN_QUALITY = 0.2      # Vision's capture quality (0-1): below this the face is blurred, shadowed or looking away
RIVAL = 0.55           # a second face with this share of the largest one's area makes the photo ambiguous
LATE_YEARS = 10        # a photo dated this long after the final season shows a much older man
MIN_ORIGINAL = 120     # px wide: an original this small is still downloaded, for an abstract portrait at least
BREF_PAUSE = 3.5       # seconds between Basketball-Reference requests
ALT_MAX = 4            # other photos to try, per player, when the first cannot be used
ABSTRACT_MIN_FACE = 34  # px: an abstract portrait can start from a face this small; below it there is no man left
TONES = ((0, 14), (74, 96), (128, 172), (184, 244))  # abstract portrait: (from this grey, print this grey)
OK_LICENCE = re.compile(r"^(cc0|pd|cc-by-(sa-)?\d)", re.I)


def get(url: str, data: dict | None = None, tries: int = 4) -> bytes:
    body = urllib.parse.urlencode(data).encode() if data else None
    for n in range(tries):
        try:
            req = urllib.request.Request(url, data=body, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            code = getattr(e, "code", None)
            if code in (400, 404) or n == tries - 1:
                raise
            wait = 5 * (n + 1)
            if code == 429:  # told to back off: wait as long as asked
                asked = e.headers.get("Retry-After", "") if hasattr(e, "headers") else ""
                wait = min(int(asked), 900) + 5 if asked.isdigit() else 120
                print(f"  rate limited, waiting {wait}s", flush=True)
            time.sleep(wait)
    raise RuntimeError("unreachable")


def lookup() -> dict[str, str]:
    """Basketball-Reference id -> Commons file name, for every player Wikidata has a photo of."""
    f = WORK / "wikidata.csv"
    if not f.exists():
        q = "SELECT ?bbref ?img WHERE { ?p wdt:P2685 ?bbref; wdt:P18 ?img }"
        raw = get("https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": q, "format": "json"}))
        rows = json.loads(raw)["results"]["bindings"]
        with f.open("w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["bbref", "file"])
            for r in rows:
                name = urllib.parse.unquote(r["img"]["value"].split("Special:FilePath/")[-1])
                w.writerow([r["bbref"]["value"].split("/")[-1], name])
    out: dict[str, str] = {}
    for r in csv.DictReader(f.open()):
        out.setdefault(r["bbref"], r["file"])
    return out


def strip(s: str, cap: int = 90) -> str:
    s = html.unescape(re.sub(r"<[^>]+>", " ", s or ""))
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"^(.+?) \1$", r"\1", s)  # Commons sometimes gives the same name twice
    return s if len(s) <= cap else s[: cap - 1].rstrip() + "…"


def meta_of(ii: dict) -> dict:
    m = {k: v.get("value", "") for k, v in ii.get("extmetadata", {}).items()}
    year = re.search(r"\b(19[3-9]\d|20[0-2]\d)\b", strip(m.get("DateTimeOriginal", ""), 200))
    return {
        "url": ii["url"], "width": ii.get("width") or 0, "page": ii["descriptionurl"],
        "artist": strip(m.get("Artist", "")) or strip(m.get("Credit", "")) or "Unknown author",
        "licence": strip(m.get("LicenseShortName", ""), 40), "code": m.get("License", ""),
        "year": int(year.group(1)) if year else None,
    }


def info(files: dict[str, str]) -> dict[str, dict]:
    """Commons metadata per player id: thumbnail URL, author, licence, page, year the photo was taken."""
    f = WORK / "info.json"
    have: dict[str, dict] = json.loads(f.read_text()) if f.exists() else {}
    todo = [(pid, name) for pid, name in files.items() if pid not in have]
    for i in range(0, len(todo), 50):
        chunk = todo[i:i + 50]
        res = json.loads(get("https://commons.wikimedia.org/w/api.php", {
            "action": "query", "format": "json", "formatversion": "2", "prop": "imageinfo",
            "iiprop": "url|size|extmetadata",
            "iiextmetadatafilter": "Artist|LicenseShortName|License|DateTimeOriginal|Credit",
            "titles": "|".join("File:" + n for _, n in chunk),
        }))["query"]
        norm = {n["from"]: n["to"] for n in res.get("normalized", [])}
        pages = {p["title"]: p for p in res.get("pages", [])}
        for pid, name in chunk:
            p = pages.get(norm.get("File:" + name, "File:" + name))
            ii = (p or {}).get("imageinfo", [None])[0]
            if not ii:
                have[pid] = {"missing": True}
                continue
            have[pid] = meta_of(ii)
        f.write_text(json.dumps(have))
        print(f"info {min(i + 50, len(todo))}/{len(todo)}", flush=True)
        time.sleep(0.3)
    return have


def categories() -> dict[str, str]:
    """Basketball-Reference id -> the player's own category on Commons, where Wikidata names one."""
    f = WORK / "categories.csv"
    if not f.exists():
        q = "SELECT ?bbref ?cat WHERE { ?p wdt:P2685 ?bbref; wdt:P373 ?cat }"
        raw = get("https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": q, "format": "json"}))
        with f.open("w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["bbref", "cat"])
            for r in json.loads(raw)["results"]["bindings"]:
                w.writerow([r["bbref"]["value"].split("/")[-1], r["cat"]["value"]])
    out: dict[str, str] = {}
    for r in csv.DictReader(f.open()):
        out.setdefault(r["bbref"], r["cat"])
    return out


def alternates(want: list[str], players: dict, meta: dict[str, dict]) -> dict[str, list[str]]:
    """Other photos of a player whose first photo could not be used, from his own Commons category.
    Up to ALT_MAX per player, stored in info.json under '<pid>~1', '<pid>~2'...; returns pid -> those keys."""
    f = WORK / "alternates.json"
    done: dict[str, list[str]] = json.loads(f.read_text()) if f.exists() else {}
    cats = categories()
    todo = [pid for pid in want if pid in cats and pid not in done]
    for n, pid in enumerate(todo, 1):
        try:
            res = json.loads(get("https://commons.wikimedia.org/w/api.php", {
                "action": "query", "format": "json", "formatversion": "2", "generator": "categorymembers",
                "gcmtitle": "Category:" + cats[pid], "gcmtype": "file", "gcmlimit": "60", "prop": "imageinfo",
                "iiprop": "url|size|mime|extmetadata",
                "iiextmetadatafilter": "Artist|LicenseShortName|License|DateTimeOriginal|Credit",
            }))
        except Exception as e:  # noqa: BLE001 - a category that will not list is a player with no alternates
            print("  category failed", pid, type(e).__name__, flush=True)
            continue
        first = meta.get(pid, {}).get("page")
        surname = players[pid]["name"].split()[-1].lower()
        found = []
        for page in res.get("query", {}).get("pages", []):
            ii = (page.get("imageinfo") or [None])[0]
            if not ii or ii.get("mime") not in ("image/jpeg", "image/png"):
                continue
            m = meta_of(ii)
            if m["page"] == first or not licence_ok(m) or not fetch_url(m):
                continue
            title = page["title"].lower()
            # likeliest to be a usable picture of him first: named for him, already cropped to him, not a crowd
            rank = (surname in title) + ("cropped" in title) - any(w in title for w in (" and ", " vs", "team", "signature", "autograph"))
            found.append((-rank, -min(m["width"], 960), m))
        keys = []
        for k, (_, _, m) in enumerate(sorted(found, key=lambda t: t[:2])[:ALT_MAX], 1):
            meta[f"{pid}~{k}"] = m
            keys.append(f"{pid}~{k}")
        done[pid] = keys
        if n % 20 == 0 or n == len(todo):
            (WORK / "info.json").write_text(json.dumps(meta))
            f.write_text(json.dumps(done))
            print(f"alternates {n}/{len(todo)}", flush=True)
        time.sleep(0.3)
    return {pid: keys for pid, keys in done.items() if keys}


def headshots(want: list[str]) -> dict[str, str]:
    """NBA.com's own headshot for each wanted player, saved as src/<pid>~h.jpg; returns pid -> NBA.com player id
    for those that have one. These photos are NOT free: they belong to the NBA and its photographers. They are
    only fetched with --headshots, only for players with no usable free photo, only ever shown as the abstract
    cut, and are marked "x": 1. They are written apart, to web/public/faces-x/ and data/faces-x.json, which git
    ignores, so they stay on this machine and are never published with the repository."""
    f = WORK / "nbaids.csv"
    if not f.exists():
        q = "SELECT ?bbref ?nba WHERE { ?p wdt:P2685 ?bbref; wdt:P3647 ?nba }"
        raw = get("https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": q, "format": "json"}))
        with f.open("w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["bbref", "nba"])
            for r in json.loads(raw)["results"]["bindings"]:
                w.writerow([r["bbref"]["value"].split("/")[-1], r["nba"]["value"]])
    ids: dict[str, str] = {}
    for r in csv.DictReader(f.open()):
        if r["nba"].isdigit():
            ids.setdefault(r["bbref"], r["nba"])
    log = WORK / "headshots.json"
    seen: dict[str, bool] = json.loads(log.read_text()) if log.exists() else {}  # pid -> a real photo came back
    todo = [pid for pid in want if pid in ids and pid not in seen]

    def fetch(nba: str) -> bytes:
        req = urllib.request.Request(f"https://cdn.nba.com/headshots/nba/latest/1040x760/{nba}.png",
                                     headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.read()

    # NBA.com answers for a player it has no photo of with a grey silhouette, the same file every time:
    # fetch it once under an id no player has, and treat a byte-identical answer as no photo.
    blank = fetch("999999999") if todo else b""
    for n, pid in enumerate(todo, 1):
        try:
            raw = fetch(ids[pid])
            real = raw != blank
            if real:
                im = Image.open(io.BytesIO(raw)).convert("RGBA")
                ground = Image.new("RGBA", im.size, (36, 36, 36, 255))  # the cut-out sits on a dark ground, which prints as the team's ink
                Image.alpha_composite(ground, im).convert("RGB").save(SRC / f"{pid}~h.jpg", quality=92)
            seen[pid] = real
        except Exception as e:  # noqa: BLE001 - one bad file must not stop the run
            print("  headshot failed", pid, type(e).__name__, e, flush=True)
        if n % 50 == 0 or n == len(todo):
            log.write_text(json.dumps(seen))
            print(f"headshots {n}/{len(todo)}", flush=True)
        time.sleep(0.25)
    return {pid: ids[pid] for pid, ok in seen.items() if ok and pid in ids and (SRC / f"{pid}~h.jpg").exists()}


def bref_headshots(want: list[str]) -> list[str]:
    """Basketball-Reference's headshot for each wanted player, saved as src/<pid>~b.jpg; returns the pids that
    have one. Not free either, and handled exactly like the NBA.com ones. Basketball-Reference blocks a client
    that asks more than about twenty times a minute, so this goes one every BREF_PAUSE seconds."""
    log = WORK / "bref.json"
    seen: dict[str, bool] = json.loads(log.read_text()) if log.exists() else {}
    todo = [pid for pid in want if pid not in seen]
    for n, pid in enumerate(todo, 1):
        try:
            req = urllib.request.Request(f"https://www.basketball-reference.com/req/202106291/images/headshots/{pid}.jpg",
                                         headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
            Image.open(io.BytesIO(raw)).convert("RGB").save(SRC / f"{pid}~b.jpg", quality=92)
            seen[pid] = True
        except urllib.error.HTTPError as e:
            if e.code == 429:
                print("  basketball-reference refused: stopping, rerun later to continue", flush=True)
                break
            seen[pid] = False  # 404: no headshot of him
        except Exception as e:  # noqa: BLE001 - one bad file must not stop the run
            print("  bref failed", pid, type(e).__name__, e, flush=True)
        if n % 25 == 0 or n == len(todo):
            log.write_text(json.dumps(seen))
            print(f"bref {n}/{len(todo)} ({sum(seen.values())} found)", flush=True)
        time.sleep(BREF_PAUSE)
    log.write_text(json.dumps(seen))
    return [pid for pid, ok in seen.items() if ok and (SRC / f"{pid}~b.jpg").exists()]


def thumb_url(m: dict) -> str | None:
    """The largest standard thumbnail narrower than the original, or None when the original is too small to use."""
    w = next((w for w in WIDTHS if w < m["width"]), None)
    head, sep, tail = m["url"].split("?")[0].partition("/commons/")
    if not w or not sep:
        return None
    name = tail.rsplit("/", 1)[-1]
    ext = name.rsplit(".", 1)[-1].lower()
    extra = ".png" if ext == "svg" else ".jpg" if ext in ("tif", "tiff", "webp", "xcf", "pdf", "djvu") else ""
    return f"{head}/commons/thumb/{tail}/{w}px-{name}{extra}"


def fetch_url(m: dict) -> str | None:
    """What to download: a standard thumbnail, or the original itself when it is smaller than every thumbnail
    but still wide enough to hold a face. Originals are refused more readily, so the pace of the run slows for them."""
    return thumb_url(m) or (m["url"].split("?")[0] if m.get("width", 0) >= MIN_ORIGINAL else None)


def licence_ok(m: dict) -> bool:
    return bool(OK_LICENCE.match(m.get("code", ""))) or m.get("licence", "").lower().startswith("public domain")


def download(meta: dict[str, dict]) -> None:
    """Fetch the thumbnails, slowly. Commons serves a thumbnail it has already rendered freely, but allows an
    unidentified client only a few new renders a minute, and a request made while refused extends the refusal.
    So the pace adapts: a refusal means a long wait and a slower pace; a run of successes speeds up again."""
    SRC.mkdir(parents=True, exist_ok=True)
    todo = [pid for pid, m in meta.items()
            if not m.get("missing") and licence_ok(m) and fetch_url(m) and not (SRC / f"{pid}.jpg").exists()]
    failed, pause, streak = 0, PAUSE, 0
    for n, pid in enumerate(todo, 1):
        for attempt in range(6):
            try:
                req = urllib.request.Request(fetch_url(meta[pid]), headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=60) as r:
                    raw = r.read()
                tmp = SRC / f"{pid}.part"
                tmp.write_bytes(raw)
                Image.open(tmp).convert("RGB").save(SRC / f"{pid}.jpg", quality=92)  # one format for the detector
                tmp.unlink()
                streak += 1
                if streak % 15 == 0:
                    pause = max(pause * 0.85, PAUSE)
                break
            except urllib.error.HTTPError as e:
                if e.code != 429 or attempt == 5:
                    failed += 1
                    print("  failed", pid, e.code, flush=True)
                    break
                asked = e.headers.get("Retry-After", "")
                streak, pause = 0, min(pause * 1.5, MAX_PAUSE)
                wait = max(int(asked) if asked.isdigit() else 0, 60) * (attempt + 1)
                print(f"  refused at {n}/{len(todo)}: waiting {wait}s, then one every {pause:.0f}s", flush=True)
                time.sleep(wait)
            except Exception as e:  # noqa: BLE001 - one bad file must not stop the run
                failed += 1
                print("  failed", pid, type(e).__name__, e, flush=True)
                break
        if n % 25 == 0 or n == len(todo):
            print(f"download {n}/{len(todo)} ({failed} failed)", flush=True)
        time.sleep(pause)


def detect() -> dict[str, dict]:
    out = WORK / "detect.jsonl"
    exe = WORK / "facedetect"
    swift = pathlib.Path(__file__).with_name("faces.swift")
    if not exe.exists() or exe.stat().st_mtime < swift.stat().st_mtime:
        subprocess.run(["swiftc", "-O", str(swift), "-o", str(exe)], check=True)
    newest = max((p.stat().st_mtime for p in SRC.glob("*.jpg")), default=0)
    if not out.exists() or out.stat().st_mtime < newest:
        with out.open("w") as fh:
            subprocess.run([str(exe), str(SRC)], stdout=fh, check=True)
    return {d["id"]: d for d in map(json.loads, out.open())}


def overrides() -> dict[str, str]:
    """pid -> 'skip' (never show a photo), 'keep' (ignore the gates), or 'pick:N' (use the Nth largest face, from 1)."""
    if not OVERRIDES.exists():
        return {}
    return {r["pid"]: r["action"].strip() for r in csv.DictReader(OVERRIDES.open()) if r.get("pid") and not r["pid"].startswith("#")}


def choose(d: dict, m: dict, last: int | None, rule: str | None) -> tuple[dict | None, str]:
    """The face to crop and why it is only good for an abstract portrait ("" for a clean one), or None and why not."""
    if rule == "skip":
        return None, "override: skip"
    faces = sorted(d.get("faces", []), key=lambda f: -f["w"] * f["h"])
    if not faces:
        return None, "no face found"
    if rule and rule.startswith("pick:"):
        k = int(rule[5:]) - 1
        return (faces[k], "") if k < len(faces) else (None, "override: no such face")
    f = faces[0]
    if rule == "keep":
        return f, ""
    if f["h"] < ABSTRACT_MIN_FACE:
        return None, f"face too small ({int(f['h'])}px)"
    if len(faces) > 1 and faces[1]["w"] * faces[1]["h"] >= RIVAL * f["w"] * f["h"]:
        return None, "two faces of similar size"
    weak = []
    if f["h"] < MIN_FACE:
        weak.append(f"small face ({int(f['h'])}px)")
    yaw = abs(f["yaw"]) if f.get("yaw") is not None else 0
    if yaw > HARD_YAW or (yaw > MAX_YAW and (f.get("q") or 0) < TURNED_QUALITY):
        weak.append("profile")
    if f.get("q") is not None and f["q"] < MIN_QUALITY:
        weak.append("poor quality face")
    if m.get("year") and last and m["year"] > last + LATE_YEARS:
        weak.append(f"photo from {m['year']}, career ended {last}")
    return f, ", ".join(weak)


def portrait(src: pathlib.Path, f: dict, abstract: bool = False) -> Image.Image:
    """Square grayscale crop around the face, exposed for the face so that dark photos do not sink into the tint.
    An abstract portrait is the same crop smoothed and cut into four flat tones."""
    im = Image.open(src).convert("RGB")
    W, H = im.size
    s = min(f["h"] * FRAME, W, H)
    cx, cy = f["x"] + f["w"] / 2, f["y"] + f["h"] * 0.42
    left, top = min(max(cx - s / 2, 0), W - s), min(max(cy - s / 2, 0), H - s)
    g = ImageOps.grayscale(im.crop((int(left), int(top), int(left + s), int(top + s))).resize((SIZE, SIZE), Image.LANCZOS))
    # measure tone on the face only (its box, in crop coordinates)
    k = SIZE / s
    box = [int(max(0, (f["x"] - left) * k)), int(max(0, (f["y"] - top) * k)),
           int(min(SIZE, (f["x"] + f["w"] - left) * k)), int(min(SIZE, (f["y"] + f["h"] - top) * k))]
    hist = g.crop(box).histogram()
    total = sum(hist) or 1

    def pct(p: float) -> int:
        acc = 0
        for v, c in enumerate(hist):
            acc += c
            if acc >= total * p:
                return v
        return 255

    lo, mid, hi = pct(0.03), pct(0.5), pct(0.985)
    hi = max(hi, lo + 40)
    m = min(max((mid - lo) / (hi - lo), 0.08), 0.92)
    gamma = min(max(math.log(0.56) / math.log(m), 0.55), 1.7)  # put the face's median tone a little above middle grey
    lut = [round(255 * (min(max((v - lo) / (hi - lo), 0), 1) ** gamma)) for v in range(256)]
    g = g.point(lut)
    if not abstract:
        return g
    # Smooth away grain and compression first, cut the tones at double size, then come back down so the edges are clean.
    big = g.resize((SIZE * 2, SIZE * 2), Image.BICUBIC).filter(ImageFilter.GaussianBlur(3.2)).filter(ImageFilter.MedianFilter(9))
    cut = [next(out for start, out in reversed(TONES) if v >= start) for v in range(256)]
    return big.point(cut).filter(ImageFilter.GaussianBlur(0.9)).resize((SIZE, SIZE), Image.LANCZOS)


def judge(key: str, m: dict, det: dict, last: int | None, rule: str | None) -> tuple[dict | None, str]:
    """One photo: the face to crop and what is weak about it ("" for a clean portrait), or None and why not."""
    if m.get("missing"):
        return None, "file missing on Commons"
    if not licence_ok(m):
        return None, f"licence: {m.get('licence') or 'unknown'}"
    if not fetch_url(m):
        return None, "photo too small"
    if key not in det or det[key].get("error"):
        return None, "download failed"
    return choose(det[key], m, last, rule)


def main() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    players = {p["id"]: p for p in json.loads(UNIVERSE.read_text())["players"]}
    files = {pid: name for pid, name in lookup().items() if pid in players}
    print(f"{len(players)} players, {len(files)} with a Commons photo on Wikidata", flush=True)
    meta = info(files)
    fetch = "--no-download" not in sys.argv
    if fetch:
        download(meta)
    det = detect()
    rules = overrides()

    def first(pid: str) -> tuple[dict | None, str]:
        if pid not in files:
            return None, "no photo on Wikidata"
        return judge(pid, meta.get(pid, {"missing": True}), det, players[pid].get("last"), rules.get(pid))

    # A player whose first photo fails gets the other photos in his Commons category tried.
    want = [pid for pid in sorted(players) if rules.get(pid) != "skip" and not first(pid)[0]]
    alts = alternates(want, players, meta) if fetch else {
        pid: keys for pid, keys in (json.loads((WORK / "alternates.json").read_text()) if (WORK / "alternates.json").exists() else {}).items() if keys}
    if fetch and alts:
        download(meta)
        det = detect()

    heads: dict[str, tuple[str, str]] = {}  # pid -> (source file key, page to point to)
    if "--headshots" in sys.argv:
        heads = {pid: (f"{pid}~h", f"https://www.nba.com/player/{nba}") for pid, nba in headshots(want).items()}
        heads |= {pid: (f"{pid}~b", f"https://www.basketball-reference.com/players/{pid[0]}/{pid}.html")
                  for pid in bref_headshots([p for p in want if p not in heads])}
        det = detect()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    keep: dict[str, dict] = {}
    used: dict[str, str] = {}
    review: list[tuple[str, str, str]] = []  # pid, verdict, note
    why: dict[str, int] = {}
    abstract = swapped = official = 0
    for pid in sorted(set(files) | set(alts) | set(heads)):
        face, reason = first(pid)
        key = pid
        if not face and rules.get(pid) != "skip":
            # the best of the alternates: a clean portrait before an abstract one, then the larger, clearer face
            tried = [(k, *judge(k, meta[k], det, players[pid].get("last"), None)) for k in alts.get(pid, []) if k in meta]
            good = [(not r, f["h"] * (f.get("q") or 0.3), k, f, r) for k, f, r in tried if f]
            if good:
                _, _, key, face, reason = max(good, key=lambda t: t[:2])
                swapped += 1
        if not face and pid in heads and rules.get(pid) != "skip":
            key, page = heads[pid]
            d = det.get(key, {})
            W, H = d.get("w", 1040), d.get("h", 760)
            found = sorted(d.get("faces", []), key=lambda f: -f["w"] * f["h"])
            # every headshot is framed alike, so where no face is detected the usual place for one will do
            if found:
                face = found[0]
            elif key.endswith("~h"):  # NBA.com headshots are framed alike: the usual place for the face will do
                face = {"x": W * 0.37, "y": H * 0.16, "w": W * 0.26, "h": W * 0.26}
            else:  # Basketball-Reference's are head and shoulders, the face in the upper middle
                face = {"x": W * 0.2, "y": H * 0.12, "w": W * 0.6, "h": W * 0.6}
            reason = "headshot (not free)"
            src = "NBA.com" if key.endswith("~h") else "Basketball-Reference"
            meta[key] = {"artist": src, "licence": "All rights reserved", "page": page}
            official += 1
        if face:
            m = meta[key]
            unfree = key.endswith(("~h", "~b"))
            (OUT_X_DIR if unfree else OUT_DIR).mkdir(parents=True, exist_ok=True)
            portrait(SRC / f"{key}.jpg", face, bool(reason)).save((OUT_X_DIR if unfree else OUT_DIR) / f"{pid}.webp", quality=78, method=6)
            keep[pid] = {"a": m["artist"], "l": m["licence"] or "Public domain", "u": m["page"]}
            used[pid] = key
            n = len(det.get(key, {}).get("faces", []))
            note = ", ".join(x for x in (reason, "alternate photo" if key != pid else "", f"{n} faces in photo" if n > 1 and not reason else "") if x)
            if reason:
                keep[pid]["s"] = 1
                abstract += 1
            if key.endswith(("~h", "~b")):
                keep[pid]["x"] = 1
            review.append((pid, "abstract" if reason else "kept", note))
            continue
        key = re.sub(r"\(.*|:.*|from \d.*", "", reason).strip()
        why[key] = why.get(key, 0) + 1
        review.append((pid, "rejected", reason))
    free = {pid: c for pid, c in keep.items() if not c.get("x")}
    unfree = {pid: c for pid, c in keep.items() if c.get("x")}
    for folder, mine in ((OUT_DIR, free), (OUT_X_DIR, unfree)):
        for old in folder.glob("*.webp"):
            if old.stem not in mine:
                old.unlink()
    stamp = datetime.date.today().isoformat()
    OUT_JSON.write_text(json.dumps({"version": 1, "generated": stamp, "faces": free}, ensure_ascii=False, separators=(",", ":")))
    if unfree:
        OUT_X_JSON.write_text(json.dumps({"version": 1, "generated": stamp, "faces": unfree}, ensure_ascii=False, separators=(",", ":")))
    elif OUT_X_JSON.exists():
        OUT_X_JSON.unlink()
    write_review(review, players, meta, used)
    size = sum(p.stat().st_size for d in (OUT_DIR, OUT_X_DIR) for p in d.glob("*.webp"))
    print(f"\nportraits: {len(keep)} of {len(players)} players ({len(keep) * 100 // len(players)}%), {size / 1e6:.1f} MB, {abstract} of them abstract, {swapped} from an alternate photo, {official} from NBA.com / Basketball-Reference headshots (not free)")
    for k, v in sorted(why.items(), key=lambda kv: -kv[1]):
        print(f"  rejected {v:5}  {k}")
    print(f"review sheet: {WORK / 'review.html'}")


def write_review(review: list[tuple[str, str, str]], players: dict, meta: dict, used: dict[str, str]) -> None:
    """A page to check the crops by eye: kept portraits beside their source, then the abstract ones with what was weak, then the rejects with reasons."""
    rel_out = os.path.relpath(OUT_DIR, WORK)
    h = ["""<!doctype html><meta charset=utf-8><title>Portrait review</title><style>
body{font:13px/1.35 system-ui;margin:24px;background:#f4f5f6;color:#17150f}h2{margin:28px 0 10px;font-size:15px}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
.c{background:#fff;border:1px solid #d9dce0;padding:6px;display:flex;gap:8px;align-items:center}
.c img{width:72px;height:72px;object-fit:cover;flex:none}.c img.s{object-fit:contain;background:#eee}
.m{color:#666b73;font-size:11px;word-break:break-word}.w{color:#a6331f}code{font-size:11px}
</style><p>To overrule a result, add a row to <code>data/reference/faces_overrides.csv</code> (pid, then skip, keep or pick:N) and rerun with <code>--no-download</code>.</p>"""]
    for verdict in ("kept", "abstract", "rejected"):
        rows = [r for r in review if r[1] == verdict]
        h.append(f"<h2>{verdict.title()} ({len(rows)})</h2><div class=g>")
        for pid, _, note in rows:
            p = players[pid]
            key = used.get(pid, pid)
            src = f'<img class=s loading=lazy src="src/{key}.jpg">' if (SRC / f"{key}.jpg").exists() else ""
            folder = os.path.relpath(OUT_X_DIR, WORK) if key.endswith(("~h", "~b")) else rel_out
            out = f'<img loading=lazy src="{folder}/{pid}.webp">' if verdict != "rejected" else ""
            yr = meta.get(key, {}).get("year")
            h.append(f'<div class=c>{out}{src}<div><b>{html.escape(p["name"])}</b><div class=m>{p.get("first")}–{p.get("last")} · <code>{pid}</code>'
                     f'{" · photo " + str(yr) if yr else ""}</div><div class="m w">{html.escape(note)}</div></div></div>')
        h.append("</div>")
    (WORK / "review.html").write_text("\n".join(h))


if __name__ == "__main__":
    main()
