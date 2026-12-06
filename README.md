# The Roster Almanac: Historical NBA Fantasy Roster Lab

This app builds, compares and stress-tests fantasy rosters made of **player-seasons**: one player, one season, one franchise. The data covers every NBA season from 1951–52 to 2025–26.

```
pipeline/       Python: fetch raw CSVs → normalize → derive attributes → export
data/reference/ curated tables (franchise lineage, champions), committed
data/raw/       downloaded source CSVs (git-ignored; run pipeline/fetch.py)
db/schema.sql   normalized PostgreSQL schema (phase 2 target)
web/            Next.js app: Discover · Roster Lab · Time Machine · Matchup Arena · Tournament Room
  src/lib/      rules.ts (constraint DSL) · optimizer.ts (5-stage engine) · challenges.ts · matchup.ts
docs/PLAN.md    audit, data strategy, schema, taxonomy, optimizer, normalization, phased plan
docs/design-concepts/  three visual concepts (open the .html files)
```

## Run

```bash
python3 pipeline/fetch.py      # download source CSVs (~45 MB)
python3 pipeline/build.py      # → web/public/data/universe.json + data/export/*.csv
cd web && npm install && npm run dev
npx tsx scripts/smoke.ts       # every challenge: valid + deterministic
```

The data comes from Basketball-Reference through [sumitrodatta/bball-reference-datasets](https://github.com/sumitrodatta/bball-reference-datasets). Every value the app displays is labeled as one of three kinds:
- **observed:** taken from the source
- **calculated:** computed by a formula
- **estimated:** produced by the attribute model

Low-confidence estimates are drawn hatched.
