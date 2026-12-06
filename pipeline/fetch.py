"""Download the raw historical CSVs (Basketball-Reference-derived, compiled by
sumitrodatta/bball-reference-datasets) into data/raw/. Raw files are not
committed; re-run this to refresh."""
import pathlib, urllib.parse, urllib.request

BASE = "https://raw.githubusercontent.com/sumitrodatta/bball-reference-datasets/master/Data/"
FILES = ["Advanced", "All-Star Selections", "Draft Pick History", "End of Season Teams",
         "Player Award Shares", "Player Career Info", "Player Per Game", "Player Season Info",
         "Player Shooting", "Player Totals", "Per 100 Poss", "Team Abbrev", "Team Summaries"]
RAW = pathlib.Path(__file__).resolve().parent.parent / "data" / "raw"

def main():
    RAW.mkdir(parents=True, exist_ok=True)
    for f in FILES:
        url = BASE + urllib.parse.quote(f) + ".csv"
        dest = RAW / f"{f}.csv"
        print("fetch", f)
        urllib.request.urlretrieve(url, dest)

if __name__ == "__main__":
    main()
