"""
Extracts relations from PubTator 3.0 BioCXML archives into JSON.

One JSON file is written per .tar.gz archive, next to the output file, and all
of them are then combined into the output file.

Usage:
    python extract_relations.py --input-dir archives --output output/relations.json
"""

import argparse
import json
import os
import sys
import tarfile
import time
import xml.etree.ElementTree as ET

from tqdm import tqdm


def extract_entity_info(role_value):
    parts = role_value.split("|", 1)
    if len(parts) != 2:
        raise ValueError(f"Unexpected role format: {role_value!r}")
    return {"name": parts[1], "type": parts[0]}


def extract_relations(file_path):
    try:
        tree = ET.parse(file_path)
    except ET.ParseError as e:
        print(f"\nSkipping {file_path}: {e}")
        return [], 0
    except PermissionError as e:
        print(f"\nSkipping {file_path} (permission denied): {e}")
        return [], 0

    root = tree.getroot()
    relations = []

    documents = root.findall(".//document")
    for document in documents:
        doc_id = document.find("./id").text
        for relation in document.findall(".//relation"):
            try:
                role1_value = relation.find("./infon[@key='role1']").text
                role2_value = relation.find("./infon[@key='role2']").text
                relation_type = relation.find("./infon[@key='type']").text
                score_node = relation.find("./infon[@key='score']")
                score = float(score_node.text) if score_node is not None else None

                relations.append(
                    {
                        "entity1": extract_entity_info(role1_value),
                        "entity2": extract_entity_info(role2_value),
                        "relation": relation_type,
                        "score": score,
                        "doc_id": doc_id,
                    }
                )
            except (AttributeError, TypeError, ValueError):
                continue  # skip relations with missing or malformed fields

    return relations, len(documents)


def process_folder(folder_path, output_file):
    """
    Writes one JSON file of relations per .tar.gz archive in the input folder,
    then combines them all into output_file.
    """
    archive_files = sorted(
        entry.path
        for entry in os.scandir(folder_path)
        if entry.name.endswith(".tar.gz")
    )
    if not archive_files:
        print(f"No .tar.gz archives found in {folder_path}")
        return

    output_dir = os.path.dirname(output_file) or "."
    os.makedirs(output_dir, exist_ok=True)
    json_files = []
    skipped = []
    total_docs = 0
    for archive_file in tqdm(archive_files, desc="Archives", unit="archive"):
        archive_name = os.path.basename(archive_file)
        try:
            archive_relations = []

            with open(archive_file, "rb") as fobj, tarfile.open(
                fileobj=fobj, mode="r|gz"
            ) as tar:
                for member in tqdm(tar, desc=f"XML in {archive_name}", unit="file"):
                    if member.isfile() and member.name.endswith(".XML"):
                        try:
                            with tar.extractfile(member) as f:
                                relations, doc_count = extract_relations(f)
                                archive_relations.extend(relations)
                                total_docs += doc_count
                        except (PermissionError, OSError) as e:
                            print(f"\nSkipping {member.name} in {archive_name}: {e}")

            json_file = os.path.join(output_dir, f"{archive_name}_relations.json")
            with open(json_file, "w") as f:
                json.dump(archive_relations, f)
            json_files.append(json_file)

        except (OSError, EOFError, tarfile.TarError) as e:
            print(f"\nSkipping archive {archive_name}: {e}")
            skipped.append(archive_name)

    combine_json_files(json_files, output_file)

    print(
        f"Relation Extraction Complete. Relations Extracted from {total_docs} Documents"
    )
    if skipped:
        print(
            f"WARNING: {output_file} is missing skipped archives: {', '.join(skipped)}"
        )


def combine_json_files(json_files, output_file):
    """Joins the JSON arrays, holding only one input file in memory at a time."""
    temp_file = output_file + ".tmp"
    separator = ""
    with open(temp_file, "w") as out:
        out.write("[")
        for json_file in tqdm(json_files, desc="Combining", unit="file"):
            with open(json_file) as f:
                for relation in json.load(f):
                    out.write(separator + json.dumps(relation))
                    separator = ", "
        out.write("]")
    # Replace only once complete, so an interrupted run leaves no partial file.
    os.replace(temp_file, output_file)


def parse_args():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--input-dir", required=True, help="folder containing the .tar.gz archives"
    )
    parser.add_argument(
        "--output", required=True, help="path of the combined relations JSON file"
    )
    return parser.parse_args()


def main():
    args = parse_args()

    print("Relation Extraction Started")

    try:
        start = time.time()
        process_folder(args.input_dir, args.output)
        end = time.time()
        print(f"Time taken for operation: {end - start:.2f} seconds")
    except KeyboardInterrupt:
        print("\nExecution interrupted by user. Exiting...")
        sys.exit(0)


if __name__ == "__main__":
    main()
