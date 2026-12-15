"""Player portraits from Wikimedia Commons.

Every player in the universe is looked up on Wikidata by Basketball-Reference id. Where Wikidata names a
free-licensed Commons photo, the photo is downloaded, the face is found and cropped, and a small grayscale
portrait is written for the web app to tint in the team's colour.

Stages (each one is resumable: rerun to continue)
  1. lookup    Wikidata: Basketball-Reference id -> Commons file          data/raw/faces/wikidata.csv
  2. info      Commons: thumbnail URL, author, licence, date              data/raw/faces/info.json
  3. download  the 960px thumbnails                                       data/raw/faces/src/<id>.jpg
  4. detect    face boxes (pipeline/faces.swift, macOS Vision)            data/raw/faces/detect.jsonl
  5. crop      gates, crop, tone                                          web/public/faces/<id>.webp
                                                                          web/public/data/faces.json (credits)
                                                                          data/raw/faces/review.html (human check)

A photo is rejected, and the app shows a monogram, when: the licence is not public domain / CC0 / CC BY /
CC BY-SA; no face is found; the face is too small, turned too far or of poor quality; two faces are of similar size (it could
be the wrong man); or the photo is dated long after the player retired.
data/reference/faces_overrides.csv overrules the gates one player at a time.

Needs Pillow, and macOS with the Swift toolchain for stage 4.
"""
from __future__ import annotations

import csv
import datetime
import html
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

from PIL import Image, ImageOps

ROOT = pathlib.Path(__file__).resolve().parent.parent
WORK = ROOT / "data" / "raw" / "faces"
SRC = WORK / "src"
UNIVERSE = ROOT / "web" / "public" / "data" / "universe.json"
OVERRIDES = ROOT / "data" / "reference" / "faces_overrides.csv"
OUT_DIR = ROOT / "web" / "public" / "faces"
OUT_JSON = ROOT / "web" / "public" / "data" / "faces.json"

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
    return s if len(s) <= cap else s[: cap - 1].rstrip() + "…"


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
            m = {k: v.get("value", "") for k, v in ii.get("extmetadata", {}).items()}
            year = re.search(r"\b(19[3-9]\d|20[0-2]\d)\b", strip(m.get("DateTimeOriginal", ""), 200))
            have[pid] = {
                "url": ii["url"], "width": ii.get("width") or 0, "page": ii["descriptionurl"],
                "artist": strip(m.get("Artist", "")) or strip(m.get("Credit", "")) or "Unknown author",
                "licence": strip(m.get("LicenseShortName", ""), 40), "code": m.get("License", ""),
                "year": int(year.group(1)) if year else None,
            }
        f.write_text(json.dumps(have))
        print(f"info {min(i + 50, len(todo))}/{len(todo)}", flush=True)
        time.sleep(0.3)
    return have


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


def licence_ok(m: dict) -> bool:
    return bool(OK_LICENCE.match(m.get("code", ""))) or m.get("licence", "").lower().startswith("public domain")


def download(meta: dict[str, dict]) -> None:
    """Fetch the thumbnails, slowly. Commons serves a thumbnail it has already rendered freely, but allows an
    unidentified client only a few new renders a minute, and a request made while refused extends the refusal.
    So the pace adapts: a refusal means a long wait and a slower pace; a run of successes speeds up again."""
    SRC.mkdir(parents=True, exist_ok=True)
    todo = [pid for pid, m in meta.items()
            if not m.get("missing") and licence_ok(m) and thumb_url(m) and not (SRC / f"{pid}.jpg").exists()]
    failed, pause, streak = 0, PAUSE, 0
    for n, pid in enumerate(todo, 1):
        for attempt in range(6):
            try:
                req = urllib.request.Request(thumb_url(meta[pid]), headers={"User-Agent": UA})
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
    """The face to crop, or the reason there is none."""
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
    if f["h"] < MIN_FACE:
        return None, f"face too small ({int(f['h'])}px)"
    if len(faces) > 1 and faces[1]["w"] * faces[1]["h"] >= RIVAL * f["w"] * f["h"]:
        return None, "two faces of similar size"
    yaw = abs(f["yaw"]) if f.get("yaw") is not None else 0
    if yaw > HARD_YAW or (yaw > MAX_YAW and (f.get("q") or 0) < TURNED_QUALITY):
        return None, "profile"
    if f.get("q") is not None and f["q"] < MIN_QUALITY:
        return None, "poor quality face"
    if m.get("year") and last and m["year"] > last + LATE_YEARS:
        return None, f"photo from {m['year']}, career ended {last}"
    return f, ""


def portrait(src: pathlib.Path, f: dict) -> Image.Image:
    """Square grayscale crop around the face, exposed for the face so that dark photos do not sink into the tint."""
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
    return g.point(lut)


def main() -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    players = {p["id"]: p for p in json.loads(UNIVERSE.read_text())["players"]}
    files = {pid: name for pid, name in lookup().items() if pid in players}
    print(f"{len(players)} players, {len(files)} with a Commons photo on Wikidata", flush=True)
    meta = info(files)
    if "--no-download" not in sys.argv:
        download(meta)
    det = detect()
    rules = overrides()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    keep: dict[str, dict] = {}
    review: list[tuple[str, str, str]] = []  # pid, verdict, note
    why: dict[str, int] = {}
    for pid in sorted(files):
        m = meta.get(pid, {"missing": True})
        if m.get("missing"):
            reason = "file missing on Commons"
        elif not licence_ok(m):
            reason = f"licence: {m.get('licence') or 'unknown'}"
        elif not thumb_url(m):
            reason = "photo too small"
        elif pid not in det or det[pid].get("error"):
            reason = "download failed"
        else:
            face, reason = choose(det[pid], m, players[pid].get("last"), rules.get(pid))
            if face:
                portrait(SRC / f"{pid}.jpg", face).save(OUT_DIR / f"{pid}.webp", quality=78, method=6)
                keep[pid] = {"a": m["artist"], "l": m["licence"] or "Public domain", "u": m["page"]}
                n = len(det[pid]["faces"])
                review.append((pid, "kept", f"{n} faces in photo" if n > 1 else ""))
                continue
        key = re.sub(r"\(.*|:.*|from \d.*", "", reason).strip()
        why[key] = why.get(key, 0) + 1
        review.append((pid, "rejected", reason))
    for old in OUT_DIR.glob("*.webp"):
        if old.stem not in keep:
            old.unlink()

    OUT_JSON.write_text(json.dumps({"version": 1, "generated": datetime.date.today().isoformat(), "faces": keep},
                                   ensure_ascii=False, separators=(",", ":")))
    write_review(review, players, meta)
    size = sum(p.stat().st_size for p in OUT_DIR.glob("*.webp"))
    print(f"\nportraits: {len(keep)} of {len(players)} players ({len(keep) * 100 // len(players)}%), {size / 1e6:.1f} MB")
    for k, v in sorted(why.items(), key=lambda kv: -kv[1]):
        print(f"  rejected {v:5}  {k}")
    print(f"review sheet: {WORK / 'review.html'}")


def write_review(review: list[tuple[str, str, str]], players: dict, meta: dict) -> None:
    """A page to check the crops by eye: kept portraits beside their source, then the rejects with reasons."""
    rel_out = os.path.relpath(OUT_DIR, WORK)
    h = ["""<!doctype html><meta charset=utf-8><title>Portrait review</title><style>
body{font:13px/1.35 system-ui;margin:24px;background:#f4f5f6;color:#17150f}h2{margin:28px 0 10px;font-size:15px}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
.c{background:#fff;border:1px solid #d9dce0;padding:6px;display:flex;gap:8px;align-items:center}
.c img{width:72px;height:72px;object-fit:cover;flex:none}.c img.s{object-fit:contain;background:#eee}
.m{color:#666b73;font-size:11px;word-break:break-word}.w{color:#a6331f}code{font-size:11px}
</style><p>To overrule a result, add a row to <code>data/reference/faces_overrides.csv</code> (pid, then skip, keep or pick:N) and rerun with <code>--no-download</code>.</p>"""]
    for verdict in ("kept", "rejected"):
        rows = [r for r in review if r[1] == verdict]
        h.append(f"<h2>{verdict.title()} ({len(rows)})</h2><div class=g>")
        for pid, _, note in rows:
            p = players[pid]
            src = f'<img class=s loading=lazy src="src/{pid}.jpg">' if (SRC / f"{pid}.jpg").exists() else ""
            out = f'<img loading=lazy src="{rel_out}/{pid}.webp">' if verdict == "kept" else ""
            yr = meta.get(pid, {}).get("year")
            h.append(f'<div class=c>{out}{src}<div><b>{html.escape(p["name"])}</b><div class=m>{p.get("first")}–{p.get("last")} · <code>{pid}</code>'
                     f'{" · photo " + str(yr) if yr else ""}</div><div class="m w">{html.escape(note)}</div></div></div>')
        h.append("</div>")
    (WORK / "review.html").write_text("\n".join(h))


if __name__ == "__main__":
    main()
