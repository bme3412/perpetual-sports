# Roster Lab — three visual concepts

All three files show the same screen: the generated **All-Time Boston Celtics** roster for the *Franchise Royalty* challenge, with a starting five on a court (Thomas 2016–17, Pierce 2001–02, Bird 1985–86, Garnett 2007–08, Russell 1964–65), seven reserves, a selected player-season (Bird 1985–86), a team-profile strip, and below the fold a LeBron James comparison (2003–04 CLE, 2012–13 MIA, 2015–16 CLE, 2019–20 LAL). Every number comes from `sample-data.json`, which is embedded in each file. Missing values show as —. Each file is a standalone static HTML page with a little vanilla JS. Clicking any player-season updates the selection.

## A. Basketball Almanac (`a-almanac.html`)
- **Composition:** a three-column newspaper page under a centred masthead. The Bench sits on the left as a numbered, ruled list. The middle column holds "Plate I", an engraved half court, with a starters' box score under it. The Entry, an encyclopedia-style write-up of the selected season, fills the right. A double-ruled team-profile row runs underneath, and a classic comparative table handles LeBron.
- **Type:** Bodoni Moda for display, numerals and italic heads. Source Serif 4 for text, set with tabular lining figures. Labels are letter-spaced uppercase in Source Serif.
- **Palette:** paper `#F3EEE3`, ink `#1B1A17` / `#4A453C` / `#7A7263`, rules `#BDB4A2`, Celtics green `#007A33` as the only accent ink, gold `#BA9653`, oxblood dagger `#8C2F23`.
- **Dominant visual:** the hatched line-engraving of the court with roman-numeral starters.
- **Observed vs. estimated:** a filled square (■) marks observed figures and an open square (□) marks estimated ones. Low confidence is shown with italic grey type, a hatched bar and a † footnote.
- **Best at:** authority, density without clutter, and season-over-season comparison tables. It fits the encyclopedia half of the product best. **Worst at:** play and the "lab" feel. Roster building and drag-and-drop would feel bolted onto a printed page.

## B. The War Room (`b-war-room.html`)
- **Composition:** a scouting file on graph paper. A big clipboard court board takes about two-thirds of the width, with circled position markers (1–5) and dashed leader lines out to name tags in the margins. A depth chart by position sits under the court. A dark-headed "Subject file" dossier is on the right. The team profile shows ruler gauges, and the LeBron comparison is a "Film Room" parallel-coordinates chart.
- **Type:** Archivo, condensed through the width axis at 68–80%, for headlines and names. IBM Plex Mono for every number and label. Permanent Marker for a few red coach annotations, all taken from the data.
- **Palette:** paper `#E8EAE3`, grid `#D4D8CE` / `#C6CBBF`, board `#F6F7F2`, ink `#1F2622`, graphite `#5E6660`, marker red `#D2452B`, green `#007A33`, gold highlighter `#BA9653`.
- **Dominant visual:** the annotated court diagram, with a hand-drawn red circle around the selected player.
- **Observed vs. estimated:** black swatches mark observed stats and green segmented bars mark estimates. Low-confidence segments are hatched and their confidence value turns red (for example `c.40`).
- **Best at:** the lab itself, meaning lineup construction, positional fit, depth and analytic comparison. It reads well at a glance and extends naturally to drag-to-court. **Worst at:** warmth and history. Every era looks the same, and it can feel like a tool rather than an encyclopedia.

## C. Basketball Time Machine (`c-time-machine.html`)
- **Composition:** a full-width horizontal era timeline from 1950 to 2026 runs across the top. All 12 player-seasons hang from it as cards on stems, with starters marked by a gold corner and a green dot. Below it, the starting five sit as cards on a Celtics parquet floor, with the bench as chips. The selected card appears front and back, binder-style. The team profile includes an era-mix bar, and LeBron appears as four cards in their era styles above a career-stint line.
- **Type:** Bricolage Grotesque for the interface. Card faces change by era: Alfa Slab One for 1946–69, Rubik Mono One for 1970–89, Michroma for 1990–2009, and Barlow Condensed for 2010 onward. Card backs use Courier Prime.
- **Palette:** background `#F1EFEA`, ink `#18211C`, green `#007A33`, gold `#BA9653`, cream `#EAE1CB`, deep green `#1F3B2C`. Era bands are `#E4DDCB`, `#EEE3CB`, `#DEE2E5`, `#F8F8F5` and `#DDEBE1`.
- **Dominant visual:** the era timeline with cards whose style changes by era: halftone duotone, then 80s colour blocking, then chrome stripe, then clean, then data.
- **Best at:** the "player-season as a collectible" idea, making era visible at a glance, and delight and shareability. **Worst at:** density and serious analysis. Small cards limit how much shows at once, and five card systems cost a lot to maintain.

## Recommendation
Use **B, The War Room**, as the primary identity. The core loop of this product is building and judging rosters, and B's court-first layout, monospace numbers and dossier panel suit that loop. Its observed/estimated/low-confidence notation (solid, green and hatched, with an explicit `c.xx` value) is the clearest of the three. From **A**, take the comparative-table pattern and the serif voice for encyclopedia and player pages, where a longer reading register helps; Bodoni Moda heads alongside Plex Mono figures work well together. From **C**, take the era timeline as the main way to browse player-seasons and a light version of the era card treatment for thumbnails and share images. Keep it to one card frame with an era accent rather than five full systems, so history stays visible without fragmenting the interface.
