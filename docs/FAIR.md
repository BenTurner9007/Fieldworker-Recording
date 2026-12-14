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
(small find object, fieldwalking find type) use the FISH Archaeological Objects Thesaurus. In the deposit
pack, each of these columns has a `…_fish_uri` column beside it that holds the thesaurus concept, where the
word matches a thesaurus term exactly.

The concept URIs are looked up from heritagedata.org, never typed by hand:

```
node tools/make-fish-terms.mjs   # after changing a word list in js/schema.js
python3 tools/fish-lookup.py     # on a computer with internet: fills js/fish-terms.js
```

Then bump `VERSION` in `sw.js` and commit. The script lists any terms with no exact match (for example,
where the thesaurus uses a different preferred term) for you to check by hand.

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
