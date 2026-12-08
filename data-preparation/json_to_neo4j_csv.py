"""
Converts extracted relations into the CSV files loaded by populate_database.cypher.

Gene nodes are annotated from NCBI gene_info and UniProt, chemical and disease
nodes from MeSH, and species names come from the NCBI taxonomy.

Usage:
    python json_to_neo4j_csv.py --relations relations.json \
        --resources-dir resources --output-dir csv
"""

import argparse
import csv
import os
import xml.etree.ElementTree as ET
from collections import defaultdict

import ijson
from tqdm import tqdm

NODE_TYPES = ("Gene", "Chemical", "Disease")

# idmapping_selected.tab has no header row; these are its first three columns:
# UniProtKB-AC, UniProtKB-ID, GeneID (EntrezGene)
UNIPROT_AC_COLUMN = 0
UNIPROT_GENE_ID_COLUMN = 2


def parse_args():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--relations", required=True, help="relations.json from extract_relations.py"
    )
    parser.add_argument(
        "--resources-dir",
        required=True,
        help="folder containing gene_info, names.dmp, idmapping_selected.tab "
        "and the MeSH desc, supp and qual XML files",
    )
    parser.add_argument(
        "--output-dir", required=True, help="folder to write the CSV files to"
    )
    parser.add_argument(
        "--mesh-year",
        default="2026",
        help="year in the MeSH file names, e.g. desc2026.xml (default: %(default)s)",
    )
    return parser.parse_args()


def write_csv(path, header, rows):
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(header)
        writer.writerows(rows)
    print(f"Written {path}")


def write_relationships(relations_file, output_file):
    """Writes relationships.csv and returns the entity IDs seen for each type."""
    nodes_by_type = defaultdict(set)

    def rows():
        with open(relations_file, "rb") as f:
            for entry in tqdm(ijson.items(f, "item"), desc="Processing relations"):
                e1 = entry["entity1"]
                e2 = entry["entity2"]
                nodes_by_type[e1["type"]].add(e1["name"])
                nodes_by_type[e2["type"]].add(e2["name"])
                yield [
                    e1["name"],
                    e2["name"],
                    entry["relation"],
                    entry["score"],
                    entry["doc_id"],
                ]

    header = [":START_ID", ":END_ID", ":TYPE", ":SCORE", ":DOC_ID"]
    write_csv(output_file, header, rows())
    return nodes_by_type


def parse_mesh_xml(xml_file, record_tag, id_tag, name_tag):
    mesh_dict = {}

    for _, elem in ET.iterparse(xml_file, events=("end",)):
        if elem.tag == record_tag:
            mesh_id_elem = elem.find(id_tag)
            name_elem = elem.find(name_tag)

            if mesh_id_elem is not None and name_elem is not None:
                name = name_elem.text.strip()
                terms = {
                    term.text
                    for term in elem.findall("ConceptList/Concept/TermList/Term/String")
                }
                terms.discard(name)
                mesh_dict[mesh_id_elem.text.strip()] = {
                    "name": name,
                    "terms": list(terms),
                }

            elem.clear()

    return mesh_dict


def load_mesh(resources_dir, year):
    def parse(prefix, record_tag, field):
        return parse_mesh_xml(
            os.path.join(resources_dir, f"{prefix}{year}.xml"),
            record_tag,
            f"{field}UI",
            f"./{field}Name/String",
        )

    descriptors = parse("desc", "DescriptorRecord", "Descriptor")
    supplementals = parse("supp", "SupplementalRecord", "SupplementalRecord")
    qualifiers = parse("qual", "QualifierRecord", "Qualifier")

    # Descriptor > Qualifier > Supplemental (later entries win)
    return supplementals | qualifiers | descriptors


def load_gene_info(path, gene_ids):
    """Returns name/symbol/aliases and the taxonomy ID for the requested genes."""
    info = {}
    tax_ids = {}

    with open(path, "r", encoding="utf-8") as f:
        headers = f.readline().rstrip("\n").split("\t")
        gene_id_idx = headers.index("GeneID")
        tax_id_idx = headers.index("#tax_id")
        name_idx = headers.index("Full_name_from_nomenclature_authority")
        description_idx = headers.index("description")
        symbol_idx = headers.index("Symbol")
        synonym_idx = headers.index("Synonyms")

        for line in tqdm(f, desc="Processing gene_info"):
            fields = line.rstrip("\n").split("\t")
            gene_id = fields[gene_id_idx]
            # Keeping only the genes in use is what bounds memory
            if gene_id not in gene_ids:
                continue

            name = fields[name_idx]
            if name in ("", "-"):
                name = fields[description_idx]
            if name not in ("", "-"):
                symbol = fields[symbol_idx]
                aliases = fields[synonym_idx]
                info[gene_id] = {
                    "name": name,
                    "symbol": "" if symbol == "-" else symbol,
                    "aliases": "" if aliases == "-" else aliases,
                }
            tax_ids[gene_id] = fields[tax_id_idx]

    return info, tax_ids


def load_uniprot_ids(path, gene_ids):
    mapping = {}
    with open(path, "r", encoding="utf-8") as f:
        for line in tqdm(f, desc="Processing idmapping_selected.tab"):
            # rstrip("\n") only: strip() would also drop trailing empty columns
            fields = line.rstrip("\n").split("\t")
            gene_id = fields[UNIPROT_GENE_ID_COLUMN]
            if gene_id in gene_ids:
                mapping[gene_id] = fields[UNIPROT_AC_COLUMN]
    return mapping


def gene_rows(gene_ids, info, tax_ids, uniprot_ids):
    for gene_id in gene_ids:
        gene = info.get(gene_id, {})
        values = [
            gene.get("name", ""),
            tax_ids.get(gene_id, ""),
            gene.get("symbol", ""),
            gene.get("aliases", ""),
            uniprot_ids.get(gene_id, ""),
        ]
        # Genes with no information at all are left out
        if any(value not in ("", "-") for value in values):
            yield [gene_id, *values]


def mesh_rows(node_ids, mesh):
    for node_id in node_ids:
        # "MESH:D009369" -> "D009369"
        info = mesh.get(node_id.split(":", 1)[-1])
        if info:
            yield [node_id, info["name"], "|".join(info["terms"])]


def load_species_names(path, tax_ids):
    names = {}
    with open(path, "r", encoding="utf-8") as f:
        for line in tqdm(f, desc="Processing names.dmp"):
            items = [item.strip() for item in line.split("|")]
            if items[0] in tax_ids and items[3] == "scientific name":
                names[items[0]] = items[1]
    return names


def main():
    args = parse_args()
    os.makedirs(args.output_dir, exist_ok=True)

    def resource(name):
        return os.path.join(args.resources_dir, name)

    def output(name):
        return os.path.join(args.output_dir, name)

    nodes_by_type = write_relationships(args.relations, output("relationships.csv"))
    gene_ids = nodes_by_type["Gene"]
    print(f"Collected {len(gene_ids)} unique gene IDs from relationships.")

    mesh = load_mesh(args.resources_dir, args.mesh_year)
    gene_info, gene_tax_ids = load_gene_info(resource("gene_info"), gene_ids)
    uniprot_ids = load_uniprot_ids(resource("idmapping_selected.tab"), gene_ids)

    for node_type in NODE_TYPES:
        node_ids = nodes_by_type.get(node_type)
        if not node_ids:
            continue
        path = output(f"{node_type.lower()}s.csv")
        if node_type == "Gene":
            header = ["id:ID", "name", "tax_id", "symbol", "aliases", "uniprot_id"]
            rows = gene_rows(node_ids, gene_info, gene_tax_ids, uniprot_ids)
        else:
            header = ["id:ID", "name", "aliases"]
            rows = mesh_rows(node_ids, mesh)
        write_csv(path, header, rows)

    species = load_species_names(resource("names.dmp"), set(gene_tax_ids.values()))
    write_csv(output("taxonomy.csv"), ["tax_id:ID", "name"], species.items())
    write_csv(
        output("gene_taxonomy_relationship.csv"),
        [":START_ID", ":END_ID", ":TYPE"],
        (
            [gene_id, tax_id, "BELONGS_TO"]
            for gene_id, tax_id in gene_tax_ids.items()
            if tax_id in species
        ),
    )


if __name__ == "__main__":
    main()
