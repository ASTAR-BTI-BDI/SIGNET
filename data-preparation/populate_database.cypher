CREATE CONSTRAINT IF NOT EXISTS FOR (n:Disease) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT IF NOT EXISTS FOR (n:Gene) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT IF NOT EXISTS FOR (n:Chemical) REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT IF NOT EXISTS FOR (n:Taxonomy) REQUIRE n.tax_id IS UNIQUE;


// Load Genes
LOAD CSV WITH HEADERS FROM 'file:///genes.csv' AS row
MERGE (n:Gene {id: row['id:ID']})
SET n.name = CASE WHEN row['name'] <> '' THEN row['name'] ELSE null END,
    n.tax_id = CASE WHEN row['tax_id'] <> '' THEN row['tax_id'] ELSE null END,
    n.symbol = CASE WHEN row['symbol'] <> '' THEN row['symbol'] ELSE null END,
    n.uniprot_id = CASE WHEN row['uniprot_id'] <> '' THEN row['uniprot_id'] ELSE null END,
    n.aliases = CASE 
        WHEN row['aliases'] IS NOT NULL AND row['aliases'] <> '' 
        THEN split(row['aliases'], '|') 
        ELSE [] 
    END;

// Load Diseases
LOAD CSV WITH HEADERS FROM 'file:///diseases.csv' AS row
MERGE (n:Disease {id: row['id:ID']})
SET n.name = CASE WHEN row['name'] <> '' THEN row['name'] ELSE null END,
    n.aliases = CASE 
        WHEN row['aliases'] IS NOT NULL AND row['aliases'] <> '' 
        THEN split(row['aliases'], '|') 
        ELSE [] 
    END;

// Load Chemicals
LOAD CSV WITH HEADERS FROM 'file:///chemicals.csv' AS row
MERGE (n:Chemical {id: row['id:ID']})
SET n.name = CASE WHEN row['name'] <> '' THEN row['name'] ELSE null END,
    n.aliases = CASE 
        WHEN row['aliases'] IS NOT NULL AND row['aliases'] <> '' 
        THEN split(row['aliases'], '|') 
        ELSE [] 
    END;

MATCH (n)
WITH n.id AS nodeId, collect(n) AS nodes
WHERE size(nodes) = 1
UNWIND nodes AS n
SET n:UniversalNode;

DROP CONSTRAINT universal_name_unique IF EXISTS;

MATCH (n)
WITH n.id AS id, collect(n) AS nodes
WHERE size(nodes) > 1
WITH nodes[1..] AS duplicates // Keeps the first node, removes the rest
FOREACH (n IN duplicates | DELETE n);


CREATE CONSTRAINT universal_id_unique IF NOT EXISTS
FOR (n:UniversalNode)
REQUIRE n.id IS UNIQUE;


CALL apoc.periodic.iterate(
  "
  LOAD CSV WITH HEADERS FROM 'file:///relationships.csv' AS row
  RETURN row
  ",
  "
  MATCH (start:UniversalNode {id: row[':START_ID']})
  MATCH (end:UniversalNode {id: row[':END_ID']})
  CALL apoc.create.relationship(
    start,
    row[':TYPE'],
    {score: toFloat(row[':SCORE']), doc_id: row[':DOC_ID']},
    end
  ) YIELD rel
  RETURN count(*) AS batchCount
  ",
  {batchSize: 1000, parallel: false}
) YIELD batches, total, errorMessages
RETURN batches, total, errorMessages;


MATCH (n:UniversalNode)
REMOVE n:UniversalNode;


// Load Taxonomy
LOAD CSV WITH HEADERS FROM 'file:///taxonomy.csv' AS row
MERGE (n:Taxonomy {tax_id: row['tax_id:ID']})
SET n.name = row['name'];


// Load Gene-Taxonomy relationships
CALL apoc.periodic.iterate(
  "
  LOAD CSV WITH HEADERS FROM 'file:///gene_taxonomy_relationship.csv' AS row
  RETURN row
  ",
  "
  MATCH (g:Gene {id: row[':START_ID']})
  MATCH (t:Taxonomy {tax_id: row[':END_ID']})
  MERGE (g)-[:BELONGS_TO]->(t)
  ",
  {batchSize: 1000, parallel: false}
) YIELD batches, total, errorMessages
RETURN batches, total, errorMessages;


CREATE FULLTEXT INDEX entitySearch IF NOT EXISTS 
FOR (n:Gene | Chemical | Disease) 
ON EACH [
    n.symbol,    // Exists on Gene
    n.name,  // Exists on Gene
    n.aliases    // Exists on all three
]