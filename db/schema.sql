-- Historical NBA Roster Lab — normalized PostgreSQL schema (target for phase 2).
-- The vertical slice runs from web/public/data/universe.json; pipeline/build.py also emits one CSV per table
-- in data/export/ (column names = table columns), and db/load.sh loads them in foreign-key order.
--
-- Provenance is explicit: observed tables hold source data verbatim; calculated/estimated
-- values live in separate tables tagged with a method version. Missing stats stay NULL.

CREATE TYPE provenance AS ENUM ('observed', 'calculated', 'estimated', 'subjective');
CREATE TYPE league AS ENUM ('NBA', 'BAA', 'ABA');

-- ---------------------------------------------------------------- franchises & teams
CREATE TABLE franchise (                      -- continuous legal entity (Lakers incl. Minneapolis)
  franchise_id   text PRIMARY KEY,            -- 'LAL'
  name           text NOT NULL,
  primary_color  text, secondary_color text,
  is_defunct     boolean NOT NULL DEFAULT false
);

CREATE TABLE franchise_identity (             -- a name/city/abbreviation era of a franchise
  identity_id    serial PRIMARY KEY,
  franchise_id   text NOT NULL REFERENCES franchise,
  team_abbr      text NOT NULL,               -- 'MNL'
  team_name      text NOT NULL,               -- 'Minneapolis Lakers'
  first_season   int NOT NULL, last_season int,
  UNIQUE (team_abbr, first_season)
);

CREATE TABLE team_season (                    -- one franchise in one season
  team_abbr      text NOT NULL,
  season         int NOT NULL,                -- season END year: 1985-86 = 1986
  league         league NOT NULL,
  franchise_id   text NOT NULL REFERENCES franchise,
  conference     text, division text,         -- as aligned THAT season
  wins int, losses int, pace numeric, o_rtg numeric, d_rtg numeric, srs numeric,
  made_playoffs  boolean,
  PRIMARY KEY (team_abbr, season)
);

CREATE TABLE championship (
  season int PRIMARY KEY, league league NOT NULL,
  team_abbr text NOT NULL, source_note text,
  FOREIGN KEY (team_abbr, season) REFERENCES team_season
);

CREATE TABLE league_season (                  -- league-wide environment, for normalization
  season int, league league, games int,
  pace numeric, ts_pct numeric, fg3_pct numeric, fg3a_rate numeric, ft_pct numeric, o_rtg numeric,
  has_minutes boolean, has_stl_blk boolean, has_three_point boolean, has_tov boolean, has_usage boolean,
  PRIMARY KEY (season, league)
);

-- ---------------------------------------------------------------- players
CREATE TABLE player (
  player_id       text PRIMARY KEY,           -- Basketball-Reference id, e.g. 'jamesle01'
  name            text NOT NULL,
  birth_date      date, birthplace_city text, birth_country text,   -- country/birthplace: not yet ingested
  nationality     text[],                                         -- not yet ingested
  height_in       numeric, weight_lb numeric,                     -- listed (career) values
  shooting_hand   text CHECK (shooting_hand IN ('L','R')),        -- not yet ingested
  listed_position text,
  hall_of_fame    boolean
);

CREATE TABLE player_college (
  player_id text REFERENCES player, college text NOT NULL, ordinal int NOT NULL,
  PRIMARY KEY (player_id, ordinal)
);

CREATE TABLE draft_pick (                     -- early drafts have picks with no recorded round/number
  pick_id serial PRIMARY KEY,
  season int NOT NULL, league league NOT NULL, round int, overall_pick int,
  team_abbr text NOT NULL, player_id text REFERENCES player, college text
);
CREATE UNIQUE INDEX ON draft_pick (season, league, overall_pick) WHERE overall_pick IS NOT NULL;

CREATE TABLE player_measurement (             -- physical measurements with their source and date
  measurement_id serial PRIMARY KEY,
  player_id text NOT NULL REFERENCES player, measured_season int,   -- NULL season = career listing
  height_in numeric, weight_lb numeric, wingspan_in numeric, standing_reach_in numeric,
  source text NOT NULL,                        -- 'listed' (Basketball-Reference bio), 'combine', ...
  provenance provenance NOT NULL DEFAULT 'observed'
);
CREATE UNIQUE INDEX ON player_measurement (player_id, source, coalesce(measured_season, 0));

CREATE TABLE transaction (                    -- trades, signings, waivers (phase 3)
  transaction_id serial PRIMARY KEY, player_id text REFERENCES player,
  date date NOT NULL, kind text NOT NULL, from_team text, to_team text, note text
);

-- ---------------------------------------------------------------- the core unit
CREATE TABLE player_season (                  -- one player, one season (all teams combined)
  player_id text REFERENCES player, season int, league league,
  age int, experience int, is_rookie boolean, is_final_season boolean,
  traded_midseason boolean NOT NULL DEFAULT false,
  final_team_abbr text,                       -- team at season end (decides ring credit)
  PRIMARY KEY (player_id, season, league)
);

CREATE TABLE player_season_stint (            -- one player, one season, one team  ← roster unit
  stint_id    text PRIMARY KEY,               -- 'birdla01:1986:BOS'
  player_id   text NOT NULL, season int NOT NULL, league league NOT NULL DEFAULT 'NBA',
  team_abbr   text NOT NULL, franchise_id text REFERENCES franchise,
  stint_index int NOT NULL,                   -- chronological order within the season
  position    text CHECK (position IN ('PG','SG','SF','PF','C')),
  FOREIGN KEY (player_id, season, league) REFERENCES player_season,
  FOREIGN KEY (team_abbr, season) REFERENCES team_season
);

-- observed statistics, one row per stint and split; NULL = not recorded that season
CREATE TABLE stat_line (
  stint_id text REFERENCES player_season_stint,
  split    text NOT NULL CHECK (split IN ('regular', 'playoffs')),
  g int, gs int, mp numeric,
  fg int, fga int, fg3 int, fg3a int, ft int, fta int,
  orb int, drb int, trb int, ast int, stl int, blk int, tov int, pf int, pts int,
  PRIMARY KEY (stint_id, split)
);

CREATE TABLE advanced_line (                  -- source-calculated (Basketball-Reference formulas)
  stint_id text REFERENCES player_season_stint, split text NOT NULL,
  per numeric, ts_pct numeric, usg_pct numeric, ast_pct numeric, trb_pct numeric, orb_pct numeric,
  stl_pct numeric, blk_pct numeric, tov_pct numeric,
  ows numeric, dws numeric, ws numeric, ws48 numeric, obpm numeric, dbpm numeric, bpm numeric, vorp numeric,
  o_rtg numeric, d_rtg numeric,
  PRIMARY KEY (stint_id, split)
);

CREATE TABLE award (                          -- observed: MVP, DPOY, ROY, 6MOY, MIP, All-NBA, All-Star…
  player_id text REFERENCES player, season int, award text NOT NULL,
  tier text,                                  -- '1st' / '2nd' for team selections
  vote_share numeric, winner boolean,
  PRIMARY KEY (player_id, season, award)
);

-- ---------------------------------------------------------------- derived layers
CREATE TABLE normalized_metric (              -- calculated: season-relative, shrunk z-scores, rTS…
  stint_id text REFERENCES player_season_stint, metric text, raw_value numeric,
  z_score numeric, percentile numeric, method_version text NOT NULL,
  provenance provenance NOT NULL DEFAULT 'calculated',
  PRIMARY KEY (stint_id, metric, method_version)
);

CREATE TABLE derived_attribute (              -- estimated: 0-99 attributes with confidence
  stint_id text REFERENCES player_season_stint, attribute text, value int, confidence numeric,
  method_version text NOT NULL, provenance provenance NOT NULL DEFAULT 'estimated',
  PRIMARY KEY (stint_id, attribute, method_version)
);

CREATE TABLE style_tag (                      -- estimated / subjective labels, never mixed with stats
  stint_id text REFERENCES player_season_stint, tag text, provenance provenance NOT NULL,
  method_version text NOT NULL, PRIMARY KEY (stint_id, tag, method_version)
);

-- ---------------------------------------------------------------- challenges & rosters
CREATE TABLE roster_challenge (
  challenge_id text PRIMARY KEY, title text NOT NULL, category text NOT NULL,
  objective text NOT NULL, roster_size int NOT NULL CHECK (roster_size IN (5, 8, 12, 15)),
  rules jsonb NOT NULL,                       -- RuleSet: {candidate[], roster[], prefer[]} (web/src/lib/rules.ts)
  status text NOT NULL DEFAULT 'ready'        -- 'pending' when it needs data not yet ingested
);

-- the same rules, one row per rule, for querying ("every challenge with a draft-year rule")
CREATE TABLE roster_constraint (
  challenge_id text REFERENCES roster_challenge ON DELETE CASCADE,
  ordinal int NOT NULL,
  layer text NOT NULL CHECK (layer IN ('candidate', 'roster', 'prefer')),  -- eligibility / hard roster / soft
  kind text NOT NULL,                         -- CandidateRule.kind or RosterRule.kind
  params jsonb NOT NULL,                      -- the full rule object
  is_hard boolean NOT NULL,
  PRIMARY KEY (challenge_id, layer, ordinal)
);

CREATE TABLE generated_roster (
  roster_id uuid PRIMARY KEY, challenge_id text REFERENCES roster_challenge,
  rules jsonb NOT NULL, objective text NOT NULL, roster_size int NOT NULL,
  engine_version text NOT NULL, data_version text NOT NULL,     -- reproducibility
  excluded_players text[] NOT NULL DEFAULT '{}',                -- alternative-roster seed
  created_by text, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE roster_slot (
  roster_id uuid REFERENCES generated_roster ON DELETE CASCADE,
  ordinal int NOT NULL,                       -- 0-4 starters (PG..C), 5+ bench
  stint_id text NOT NULL REFERENCES player_season_stint,
  player_id text NOT NULL REFERENCES player,  -- denormalized so one player cannot fill two slots
  court_position text,
  PRIMARY KEY (roster_id, ordinal),
  UNIQUE (roster_id, player_id)
);

CREATE TABLE matchup (
  matchup_id uuid PRIMARY KEY, roster_a uuid REFERENCES generated_roster, roster_b uuid REFERENCES generated_roster,
  rule_set text NOT NULL, report jsonb, created_at timestamptz DEFAULT now(),
  CHECK (roster_a <> roster_b)
);

CREATE TABLE tournament (
  tournament_id uuid PRIMARY KEY, title text NOT NULL, format text NOT NULL, created_at timestamptz DEFAULT now()
);
CREATE TABLE tournament_entry (
  tournament_id uuid REFERENCES tournament ON DELETE CASCADE, roster_id uuid REFERENCES generated_roster,
  seed int NOT NULL, PRIMARY KEY (tournament_id, roster_id)
);
CREATE TABLE tournament_game (
  tournament_id uuid REFERENCES tournament ON DELETE CASCADE, round int, slot int,
  matchup_id uuid REFERENCES matchup, winner uuid REFERENCES generated_roster,
  adjudicator text NOT NULL,                  -- 'user' today; a simulation engine id later
  sim_validation text,                        -- engines must declare 'unvalidated' / 'backtested'
  PRIMARY KEY (tournament_id, round, slot)
);

CREATE INDEX ON player_season_stint (season);
CREATE INDEX ON player_season_stint (franchise_id);
CREATE INDEX ON player_season_stint (player_id);
CREATE INDEX ON award (award, winner);
CREATE INDEX ON derived_attribute (attribute, value DESC);
