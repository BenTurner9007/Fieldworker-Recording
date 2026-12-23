# OpenTrowel and the FAIR principles

FAIR data is **F**indable, **A**ccessible, **I**nteroperable and **R**eusable. OpenTrowel is a recording
system, not an archive, so it can't make data FAIR on its own: the archive does that when the project is
deposited, for example the Archaeology Data Service (ADS) issuing a DOI. What OpenTrowel does is capture structured data, with
its provenance, while the excavation is happening, and hand it over ready to deposit.

## What OpenTrowel does

| Principle | How OpenTrowel supports it | Still the archive's job |
|---|---|---|
| **Findable** | Every record has a unique id, a site code and a register number. Project details hold the OASIS ID, HER / planning reference, archive and accession number. The deposit pack carries metadata in DataCite-style JSON and in Dublin Core XML. | Persistent identifiers (DOIs) and catalogue entries |
| **Accessible** | Open formats throughout: CSV (UTF-8), GeoJSON, PNG/JPEG and plain text. The database is open PostgreSQL / PostGIS that the organisation controls. | Long-term public access and preservation |
| **Interoperable** | British National Grid (EPSG:27700) throughout. Periods and object names link to the Historic England / FISH thesauri. Stratigraphic relationships are kept as structured data, with one row per relationship in the pack. The records are mapped to CIDOC CRM / CRMarchaeo. | Publishing the data as linked data, if wanted |
| **Reusable** | A data dictionary for every column (meaning, units, allowed values, vocabulary). A licence and rights holder on every project, carried into each export ZIP. Who edited each record and when. SHA-256 checksums for every file. The software itself is open source (GPL-3.0). | Checking the deposit against its own standards |

## The deposit pack

**More → Archive deposit pack**. One ZIP, laid out as:

```
SITE_archive/
  README.txt            what is in the pack, conventions, warnings
  LICENCE.txt           rights holder and licence
  data/                 one CSV per register + relationships.csv
  gis/                  survey layers as GeoJSON (EPSG:27700)
  files/                photos, drawing sheet scans, record pictures, sketches
  metadata/
    data_dictionary.csv every column: label, data type, units, required, allowed values, vocabulary
    metadata.json       DataCite-style project metadata
    dublin_core.xml     Dublin Core project metadata
    crmarchaeo_mapping.csv
    file_list.csv       every file: size, SHA-256, record it belongs to
```

Staff timesheets, the site diary and the notebook are left out, because they hold personal and day-to-day
project information. Fill in **Edit project details → OASIS ID, Rights holder, Data licence, Archive** first.
The GIS layers come from the last time the Site plan was opened with signal.

Before depositing, check the archive's current guidance. ADS may ask for a GeoPackage, which you can make by
opening the GeoJSON in QGIS and choosing **Export → Save Features As → GeoPackage**. They may also ask for a
different folder layout, or for their own metadata form, which you can fill in from `metadata.json`.

## Thesaurus links (FISH)

The **period** fields (small finds, bulk finds) use the Historic England Periods List. The **object** fields
(small find object, fieldwalking find type) use the FISH Archaeological Objects Thesaurus. The **monument type**
fields (contexts, interventions) use the FISH Thesaurus of Monument Types, and the masonry **materials** box
uses the FISH Building Materials Thesaurus. In the deposit pack, each of these columns has a `…_fish_uri`
column beside it that holds the thesaurus concept, where the word is a thesaurus term or one of its synonyms
(so *Posthole* gets the concept for *Post hole*). An intervention can have several monument types, separated by `; `,
and then its `_fish_uri` column holds their concepts the same way.

The lists and their concept URIs come from Historic England's own thesaurus downloads
(heritage-standards.org.uk/fish-vocabularies, Open Government Licence), never typed by hand.
The terms the app offers are picked in `tools/fish-lists.json`. To change them, or to update to a new
thesaurus release:

```
python3 tools/fish-import.py        # downloads the thesaurus files and writes js/fish-vocab.js
node tools/make-research-sql.mjs    # then re-apply supabase/research-fields.sql
```

Then bump `VERSION` in `sw.js` and commit. The script stops, writing nothing, if a picked term isn't in the
thesaurus or isn't its preferred term, and says which term to use instead. (To use a newer release, update
the file names in `tools/fish-lists.json`.)

## Research-ready fields

A few fields are stored in forms that a computer can count and compare across sites, as well as in the
words the recorder typed. The words are always kept as they were written.

| Field | Stored as | In the deposit pack | In the database |
|---|---|---|---|
| Inclusions | The text, plus one part per inclusion: frequency, size, shape, material | `data/context_inclusions.csv` (one row per inclusion) | `fw_context_inclusions` |
| Munsell | The code, checked on save | `munsell_hue`, `munsell_value`, `munsell_chroma`, `munsell_moisture` columns | `fw_context_research` |
| Period | The period name | `period_start_year`, `period_end_year` columns (BC as negative years) | `fw_find_periods` |
| Monument type | A FISH Monument Types term | `monumentType_fish_uri` column | `fw_context_research` |
| Key observations | A tick list (burnt, waterlogged, truncated, redeposited…) | `data/context_observations.csv` (one row per tick) | `fw_context_observations` |
| Borehole log | One entry per unit: top and base (m below ground), lithology, unit name, description, Munsell, lower contact; and a list of samples (number, type, top, base) | The `log` column of the borehole register (one part per unit) | `fw_borehole_units` (one row per unit) and `fw_borehole_samples` (one row per sample), with depths also in m OD |

`fw_vocab_terms` lists every word list term with its thesaurus URI, so any of these can be joined to the
thesauri in SQL. After running `fish-import.py`, run `node tools/make-research-sql.mjs` and re-apply
`supabase/research-fields.sql` so the database has the URIs too.

The inclusion parts are read from the words, using the same lists as the inclusion picker. A material that
isn't on the list is left blank, with the original words beside it to check. Contexts saved before this
change get their parts in the database when they are next saved. The deposit pack reads the words directly,
so it covers every context. The period years follow the Historic England Periods List. Check them, and the
monument terms, against the current lists before publishing.

### Searching across projects

Team members don't need SQL for the common questions: the web map's **⌕ Research…** button searches contexts
or finds across any set of projects by period or years, FISH monument or object type, context type, key
observations, inclusions and material, and downloads the result as CSV with the thesaurus URIs. It calls
`fw_research_query()` ([`supabase/research-query.sql`](../supabase/research-query.sql)), which only team
members can run. A plain-English explainer for colleagues is in [`machine-readable.html`](../machine-readable.html).

## CIDOC CRM / CRMarchaeo mapping

`metadata/crmarchaeo_mapping.csv` (written from `CRM_MAPPING` in `js/archive.js`) maps each kind of record to
CIDOC CRM, CRMarchaeo and CRMsci. In outline:

| OpenTrowel | CRM |
|---|---|
| Project | A9 Archaeological Excavation |
| Trench, intervention | A1 Excavation Process Unit |
| Context: deposit, fill, layer, masonry, timber | A2 Stratigraphic Volume Unit |
| Context: cut | A3 Stratigraphic Interface |
| Stratigraphic relationship | AP13 has stratigraphic relation (type: above, below, cuts…) |
| Small find / bulk find | E22 Human-Made Object / E19 Physical Object |
| Sample | S13 Sample (taken by S2 Sample Taking) |
| Photo, drawing, sketch | E38 Image / E31 Document / E36 Visual Item |
| Position, survey shape | E53 Place (EPSG:27700) |
| Interpretation and confidence | E13 Attribute Assignment (or CRMinf I2 Belief) |

**Check before publishing:** the class and property codes were written from CRMarchaeo 2.0, CRMsci and
CIDOC CRM 7.1 as known at the time, and could not be checked against the published specifications.
Rows marked "check" in the CSV need the most care. Confirm them against https://cidoc-crm.org before
using the mapping in a paper or a linked-data export.
