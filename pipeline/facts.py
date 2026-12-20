"""Fetch what the Basketball-Reference CSVs do not carry about a player: where he was born, the countries he is
a citizen of, and his relatives who also played in the league. From Wikidata (CC0), which keys players by their
Basketball-Reference id (property P2685). Written to data/reference/player_facts.csv, which is committed:
build.py reads that file, so the universe builds without the network.

  born_country   the present-day country of his birthplace (P19 -> P17)
  nations        countries of citizenship (P27), defunct states left out
  father_of      Basketball-Reference ids of his sons in the league (P40, and P22 from the son's side)
  son_of         the reverse
  brother_of     brothers in the league (P3373)
"""
import csv, io, pathlib, time, urllib.parse, urllib.request
from collections import defaultdict

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "reference" / "player_facts.csv"
ENDPOINT = "https://query.wikidata.org/sparql"
AGENT = "basketball-history-research/1.0"

QUERIES = {
    "born": 'SELECT ?a ?b WHERE { ?p wdt:P2685 ?a . ?p wdt:P19 ?pl . ?pl wdt:P17 ?c . ?c rdfs:label ?b . FILTER(LANG(?b)="en") }',
    "cit": 'SELECT ?a ?b WHERE { ?p wdt:P2685 ?a . ?p wdt:P27 ?c . ?c rdfs:label ?b . FILTER(LANG(?b)="en") }',
    "child": "SELECT ?a ?b WHERE { ?p wdt:P2685 ?a . ?p wdt:P40 ?q . ?q wdt:P2685 ?b . }",
    "father": "SELECT ?a ?b WHERE { ?p wdt:P2685 ?a . ?p wdt:P22 ?q . ?q wdt:P2685 ?b . }",
    "sibling": "SELECT ?a ?b WHERE { ?p wdt:P2685 ?a . ?p wdt:P3373 ?q . ?q wdt:P2685 ?b . }",
}
# one name per country; states that no longer exist say nothing about which team a man would play for today
RENAME = {"People's Republic of China": "China", "Kingdom of the Netherlands": "Netherlands", "The Bahamas": "Bahamas",
          "Democratic Republic of the Congo": "DR Congo", "Republic of the Congo": "Congo",
          "United States of America": "United States", "Georgia (country)": "Georgia", "Türkiye": "Turkey",
          "Republic of Ireland": "Ireland", "Czechia": "Czech Republic", "Kingdom of Denmark": "Denmark",
          "Federal Republic of Germany": "Germany", "West Germany": "Germany", "State of Palestine": "Palestine"}
DEFUNCT = {"Soviet Union", "Yugoslavia", "Socialist Federal Republic of Yugoslavia", "Czechoslovakia",
           "Federal Republic of Yugoslavia", "Serbia and Montenegro", "German Democratic Republic",
           "Kingdom of Yugoslavia", "Federal People's Republic of Yugoslavia", "East Germany", "German Reich",
           "Nazi Germany", "Weimar Republic", "Kingdom of Italy", "Second Polish Republic", "Russian Empire",
           "Kingdom of Hungary", "Socialist Republic of Serbia", "Socialist Republic of Croatia",
           "British Hong Kong", "Mandatory Palestine", "Francoist Spain", "Polish People's Republic",
           "Lithuanian Soviet Socialist Republic", "Ukrainian Soviet Socialist Republic", "Kingdom of Greece",
           "French Fourth Republic", "Second Spanish Republic", "Kingdom of Egypt", "Union of South Africa",
           "Dominion of Canada", "Kingdom of Romania", "Socialist Republic of Romania"}


def ask(query):
    url = ENDPOINT + "?" + urllib.parse.urlencode({"query": query})
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"Accept": "text/csv", "User-Agent": AGENT})
            text = urllib.request.urlopen(req, timeout=90).read().decode("utf-8")
            if text.startswith("a,b"):
                return [(r["a"].split("/")[-1], r["b"].split("/")[-1]) for r in csv.DictReader(io.StringIO(text))]
        except Exception as e:  # the public endpoint times out now and then
            print("  retry", attempt + 1, type(e).__name__)
        time.sleep(5 * (attempt + 1))
    raise SystemExit("Wikidata did not answer")


def main():
    known = {r["player_id"] for r in csv.DictReader(open(ROOT / "data" / "raw" / "Player Career Info.csv"))}
    got = {}
    for name, q in QUERIES.items():
        got[name] = [(a, b) for a, b in ask(q) if a in known]
        print(name, len(got[name]))
    name = lambda c: RENAME.get(c, c)
    born, nations = defaultdict(set), defaultdict(set)
    for a, c in got["born"]:
        if c not in DEFUNCT:
            born[a].add(name(c))
    for a, c in got["cit"]:
        if c not in DEFUNCT:
            nations[a].add(name(c))
    father_of, son_of, brother_of = defaultdict(set), defaultdict(set), defaultdict(set)
    for a, b in got["child"]:
        if b in known and a != b:
            father_of[a].add(b); son_of[b].add(a)
    for a, b in got["father"]:
        if b in known and a != b:
            son_of[a].add(b); father_of[b].add(a)
    for a, b in got["sibling"]:
        if b in known and a != b:
            brother_of[a].add(b); brother_of[b].add(a)
    ids = sorted(set(born) | set(nations) | set(father_of) | set(son_of) | set(brother_of))
    with open(OUT, "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["player_id", "born_country", "nations", "father_of", "son_of", "brother_of"])
        for i in ids:
            # a birthplace on a border or in a disputed place can carry two countries: the one he is also a citizen of
            b = sorted(born[i], key=lambda c: (c not in nations[i], c))
            w.writerow([i, b[0] if b else "", "|".join(sorted(nations[i])), "|".join(sorted(father_of[i])),
                        "|".join(sorted(son_of[i])), "|".join(sorted(brother_of[i]))])
    print(f"{len(ids)} players -> {OUT}")


if __name__ == "__main__":
    main()
