# SIGNET — Help Guide

## Overview

**SIGNET** is an interactive web application for exploring relationships between **Genes**, **Chemicals**, and **Diseases** in a biological knowledge graph backed by a Neo4j database. You can visualise these relationships as an interactive force-directed network graph, filter by species, entity type, or confidence score, and expand nodes to explore further connections.

---

## Pages

### Home / Network Visualisation (`/`)

The main page renders an interactive network graph centred on one or more query nodes.

#### Search Bar

- Type a gene name, chemical name, disease name, or a database identifier (e.g. `MESH:C017251`) into the search field.
- The **All / Chemical / Disease / Gene** buttons above the field limit the autocomplete suggestions to one entity type. They do not filter the graph.
- Autocomplete suggestions appear once you type at least 2 characters. Select one or more entities from the dropdown — up to **5** can be queried simultaneously. Once the limit is reached, the field stops offering new suggestions until one is removed.
- Press **Search** (or hit Enter) to load the network.

#### Filters

Click the **Filters** button next to the search bar to open a popover with the options below.

> **Note:** these filters, including the Relations Limit, apply only when a **single** entity is queried. With 2 or more entities the graph shows the direct relations between them; if any of them has no direct relation to the others, it shows the shortest paths (up to 6 steps) connecting them.

- **Relations Limit** — maximum number of relations returned, one per neighbour and relationship type (1–100, default 10).
- **Species** — restrict Gene nodes to a taxonomy (e.g. _Homo sapiens_).
- **Entity Type** — restrict adjacent nodes to Gene / Chemical / Disease.
- **Confidence Score** — a min/max range (0–1); only relations with at least one supporting document whose score falls in this range are returned.

A badge on the Filters button shows how many filters are active, and a **Clear All** link resets them all at once.

#### URL Parameters

The network state is fully encoded in the URL, so you can share or bookmark any view:

| Parameter   | Description                                               | Example                             |
| ----------- | --------------------------------------------------------- | ----------------------------------- |
| `query`     | Comma-separated node IDs to centre the graph on (up to 5) | `?query=MESH:C017251`               |
| `limit`     | Maximum number of relations to return (1–100)             | `&limit=20`                         |
| `species`   | Filter gene nodes by taxonomy (repeatable)                | `&species=Homo+sapiens`             |
| `nodeTypes` | Filter adjacent nodes by type (repeatable)                | `&nodeTypes=Gene&nodeTypes=Disease` |
| `minScore`  | Minimum confidence score (0–1) a relation must reach      | `&minScore=0.5`                     |
| `maxScore`  | Maximum confidence score (0–1) a relation must stay under | `&maxScore=0.9`                     |

---

### Search (`/search`)

A text-search page for finding nodes by name before navigating to the network view.

- Enter a name or ID to search across genes, chemicals, and diseases.
- Results can be filtered by **Species** and **Node Type**.
- Click the arrow in a result's **Action** column to open the network graph centred on that entity.
- Results are paginated (up to 50 per page).

---

### Drug Repurposing (`/repurpose`)

Suggests candidates by linking through shared genes. Pick a direction:

- **Disease → drugs** — genes positively correlated with a disease, then chemicals negatively correlated with those genes.
- **Drug → diseases** — genes negatively correlated with a chemical, then diseases positively correlated with those genes.

1. Search for the disease or chemical, choose the **Gene organism** (default _Homo sapiens_) and the number of **Top genes** by supporting documents, then click **Find genes**.
2. Untick any genes you want to leave out, set the minimum number of shared genes per candidate and how many candidates to graph, then click **Find candidate drugs** / **diseases**.
3. Review the candidate table (up to 200, sortable by column header). **View in graph** opens the main graph for the pair, and **Export CSV** downloads the list.
4. Explore the network drawn below the table.

Candidates are not filtered against already-reported uses, so known treatments can appear. Treat results as hypotheses to check against the literature.

---

## Network Graph Controls

### Navigation

| Action             | How                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------- |
| **Pan**            | Click and drag on the background                                                        |
| **Move a node**    | Click and drag the node                                                                 |
| **Zoom**           | Scroll wheel / pinch-to-zoom, or the **−** / **Reset** / **+** buttons in the top-right |
| **Select a node**  | Single-click a node                                                                     |
| **Select an edge** | Single-click an edge (line)                                                             |
| **Deselect**       | Click on empty background                                                               |

### Node Interactions

- **Hover** over a node to see its name and type as a tooltip.
- **Click** a node to select it and show its details in a panel over the graph; the matching row is marked in the Data Tables.
- **Double-click** a node (or use the **Expand Entity** button in its side panel) to open the **Expand Entity** dialog — choose a relations limit, species, entity type, and confidence score for the expansion, or tick **Use queried entity's filters** to reuse the central query's filters. Confirming fetches the node's neighbours and merges them into the current graph; newly expanded nodes get a distinct border.
- **Collapse Entity** (in an expanded node's side panel) removes exactly the nodes and links that node's expansion introduced, as long as nothing else in the graph still depends on them.
- **Highlight** a node or edge independently of selection: hover it and click the **★** button that appears to give it a persistent dashed highlight ring/outline. Right-clicking toggles it too. Click ★ again (or use **Clear Highlights** in the top-left toolbar) to remove it. Highlights persist across zoom/pan and multiple selections.

### Toolbar

**Top-left** (over the graph canvas):

| Control                | Action                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Collapse Relations** | Toggle merging all relationships between the same two entities into a single edge, vs. showing each one separately |
| **Clear Highlights**   | Appears once at least one node/edge is highlighted; clears every highlight at once                                 |

**Top-right** (over the graph canvas): zoom controls (**−** / **Reset** / **+**).

**Bottom-right** (over the graph canvas):

| Control             | Action                                                                                                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Total Relations** | Collapsible summary table, one row per queried (q) / expanded (e) node, showing relations currently **Displayed** in the graph and **Filtered/Total** relations available in the database |
| **Legend**          | Click the book icon to open/close the colour legend                                                                                                                                       |

**Above the graph** (card header):

| Button         | Action                                                                           |
| -------------- | -------------------------------------------------------------------------------- |
| **Fullscreen** | Toggle fullscreen mode for the graph canvas (hides the data tables while active) |
| **Export PNG** | Download the current graph as a high-resolution PNG image                        |

### Legend

Click the book icon in the **bottom-right corner** of the graph to open the Legend panel (closed by default). It shows:

- **Entity Types** — colour-coded circles for Disease, Gene, and Chemical nodes.
- **Relationships** — colour-coded lines for each relationship type.

#### Relationship Types

| Type                     | Description                                     |
| ------------------------ | ----------------------------------------------- |
| **Association**          | General co-occurrence or association            |
| **Bind**                 | Physical binding interaction                    |
| **Comparison**           | Compared in a study context                     |
| **Cotreatment**          | Co-administered in a treatment context          |
| **Drug_Interaction**     | Known drug–drug or drug–target interaction      |
| **Negative_Correlation** | One entity negatively correlates with the other |
| **Positive_Correlation** | One entity positively correlates with the other |

---

## Filters

Filters can be set from the search bar's **Filters** popover (single-entity queries only), and separately per expansion from the **Expand Entity** dialog. The badge on each filter button/dialog shows the number of active filters.

### Species Filter

Limits **Gene** nodes in the results to a specific taxonomy (e.g. _Homo sapiens_, _Mus musculus_). Does not affect Chemical or Disease nodes.

### Entity Type Filter

Restricts which types of adjacent nodes are returned:

- **Gene**
- **Chemical**
- **Disease**

### Confidence Score Filter

A min/max range (0–1). Only relations with at least one supporting document whose score falls within the range are returned. Available in the search Filters popover, the Expand Entity dialog, and above the Data Tables' Relations tab.

### Result Limit

Controls the maximum number of relations returned (1–100, default 10). Higher values show more of the network but may slow rendering.

---

## Data Tables

Beside the graph canvas (below it on narrow screens), two tabs display the raw data for the current network. **Export CSV** downloads every row of the open tab, ignoring the table filters. The Relations tab also has **Export documents (full)**, which writes one row per supporting document.

### Entities Tab

Lists all nodes currently in the graph with columns:

- **Name** — human-readable node name
- **Symbol** — gene symbol, where applicable
- **ID** — database identifier (e.g. `MESH:C017251`, `NCBIGene:1956`), linked out to NCBI Gene or MeSH where applicable
- **Type** — Gene, Chemical, or Disease
- **Taxon** — species (Gene nodes only)
- **Aliases** — alternate names, truncated with a "+N more" toggle
- **UniProt** — linked UniProt accession, where available

Dropdown filters above the table narrow by Name, ID, Type, and Taxon. Clicking a row selects the corresponding node in the graph.

### Relations Tab

Lists all edges in the graph with columns:

- **Source** — source node name and type
- **Target** — target node name and type
- **Type** — relationship type
- **PubMed Article ID** — supporting documents (PubMed IDs and confidence scores), sortable ascending/descending by score via the column header; click "Show more" to reveal additional documents

Filters above the table let you narrow by Source, Target, Type, a document ID substring, and a confidence-score min/max range. Clicking a row selects the corresponding edge in the graph.

---

## Node Colour Reference

| Colour                | Node Type |
| --------------------- | --------- |
| 🔴 Red (`#FF6B6B`)    | Disease   |
| 🟢 Teal (`#4ECDC4`)   | Gene      |
| 🟡 Yellow (`#FFD166`) | Chemical  |

---

## Tips

- **Multiple starting entities**: Add up to 5 to the search field to see how they are connected.
- **Iterative exploration**: Start with a low limit (e.g. 10) and double-click interesting nodes to expand them with their own filters, without re-running the whole query.
- **Declutter with Collapse Relations**: If two entities share many relationship types, toggle **Collapse Relations** to merge them into one edge and reduce visual clutter.
- **Mark what matters**: Hover a node or edge and click its **★** button to give it a persistent highlight while you keep exploring elsewhere in the graph.
- **Shareable URLs**: The URL updates automatically with your query and filters — copy it to share an exact view with a colleague.
- **Export**: Use the Export PNG button to save the current graph as a high-resolution image for use in publications or presentations, or use each Data Table's Export CSV button for the underlying data.

---

## Troubleshooting

| Symptom                                | Likely Cause                                             | Resolution                                                                       |
| -------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Graph shows no nodes                   | Node ID not found in database                            | Check spelling or try the Search page to confirm the node exists                 |
| Very slow rendering                    | Too many nodes loaded                                    | Reduce the **Limit** value and reload                                            |
| Autocomplete returns no suggestions    | Term too short, not in database, or 5-node limit reached | Try a longer/different term, or remove a selected node first                     |
| Expanded node shows no new connections | Node has no further neighbours matching current filters  | Relax species/entity-type/confidence-score filters in the Expand Entity dialog |
