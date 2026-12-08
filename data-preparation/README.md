# Data preparation

Builds the Neo4j knowledge graph used by the web application from PubTator 3.0
relations, annotated with NCBI Gene, MeSH, NCBI Taxonomy and UniProt.

```
BioCXML archives --extract_relations.py--> relations.json
relations.json   --json_to_neo4j_csv.py--> CSV files
CSV files        --populate_database.cypher--> Neo4j
```

## Using the prebuilt database

To use the graph without rebuilding it, download `neo4j.dump` from the data archive
([doi:10.5281/zenodo.24968469](https://doi.org/10.5281/zenodo.24968469)), and skip
the rest of this guide. In Neo4j Desktop:

1. Select **Add → File** and choose `neo4j.dump`.
2. Click the three dots (**...**) next to the dump file.
3. Select **Create new DBMS from dump** or **Import dump into existing DBMS**.

For other methods, see the Neo4j documentation on
[loading a dump with `neo4j-admin`](https://neo4j.com/docs/operations-manual/5/backup-restore/restore-dump/)
or [importing into Aura](https://neo4j.com/docs/aura/tutorials/migration/).

## Requirements

- Python 3.12 (tested with 3.12.10)
- Neo4j 5.26.8 or later with the [APOC](https://neo4j.com/docs/apoc/current/installation/) plugin
- At least 8 GB of RAM recommended for the full dataset
- Enough disk space for the source files and outputs (a single BioCXML archive is about 20 GB)

All commands below are run from this folder:

```
python -m venv .venv
.venv\Scripts\activate            # Windows
source .venv/bin/activate         # macOS / Linux
pip install -r requirements.txt
```

## 1. Download the source files

The commands in this guide use a `data/` folder, which Git ignores:

```
data/
├── archives/     BioCXML .tar.gz files (leave compressed)
├── resources/    reference files (decompressed)
├── output/       relation JSON files
└── csv/          CSV files for Neo4j
```

| Source | Place in | Files needed | Used for |
| --- | --- | --- | --- |
| [PubTator 3.0](https://ftp.ncbi.nlm.nih.gov/pub/lu/PubTator3/) | `data/archives` | `BioCXML.*.tar.gz` | Relations between entities |
| [NCBI Gene](https://ftp.ncbi.nih.gov/gene/DATA/gene_info.gz) | `data/resources` | `gene_info` | Gene names, symbols, aliases and species |
| [MeSH](https://nlmpubs.nlm.nih.gov/projects/mesh/MESH_FILES/xmlmesh/) | `data/resources` | `desc2026.xml`, `supp2026.xml`, `qual2026.xml` | Chemical and disease names and aliases |
| [NCBI Taxonomy](https://ftp.ncbi.nih.gov/pub/taxonomy/taxdmp.zip) | `data/resources` | `names.dmp` | Species names |
| [UniProt ID mapping](https://ftp.uniprot.org/pub/databases/uniprot/current_release/knowledgebase/idmapping/idmapping_selected.tab.gz) | `data/resources` | `idmapping_selected.tab` | Gene to UniProt ID |

These sources are updated regularly. Record the date you downloaded them so the
graph can be reproduced.

## 2. Extract relations

```
python extract_relations.py --input-dir data/archives --output data/output/relations.json
```

Writes one `<archive>_relations.json` per archive, then combines them into
`relations.json`. If an archive cannot be read it is skipped and named in a
warning at the end; `relations.json` is then incomplete.

## 3. Create the CSV files

```
python json_to_neo4j_csv.py --relations data/output/relations.json --resources-dir data/resources --output-dir data/csv
```

For a MeSH release other than 2026, add `--mesh-year`. Only Gene, Chemical and
Disease entities become nodes.

| File | Contents |
| --- | --- |
| `genes.csv`, `chemicals.csv`, `diseases.csv` | Nodes |
| `relationships.csv` | Relations, with confidence score and PubMed ID |
| `taxonomy.csv` | Species nodes |
| `gene_taxonomy_relationship.csv` | Gene to species links |

## 4. Load into Neo4j

1. Start with an **empty** database. Loading twice duplicates relations.
2. Copy the CSV files into the database's `import` folder.
3. Run the load script, replacing `<database>` with your database name:

   ```
   cypher-shell -u neo4j -d <database> -f populate_database.cypher
   ```

4. Set the same name as `NEO4J_DATABASE` in the web application's environment file
   (see the [main README](../README.md)).
