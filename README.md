# SIGNET

An interactive visual platform driving hypothesis generation through exploration of NLP-curated biological relation networks. Search for genes, chemicals, or diseases and explore their relationships as an interactive force-directed graph, backed by a Neo4j knowledge graph database.

- **Web app:** <https://signet-bti.netlify.app/> (hosts a subset of the full knowledge graph)
- **User guide:** [HELP.md](HELP.md)

## Features

- **Interactive graph visualisation** — D3-powered force-directed network graph with zoom, pan, and drag
- **Multi-entity search** — Query up to 5 entities by ID or name with autocomplete, and see the relations or shortest paths connecting them
- **Node expansion** — Double-click any node to choose filters and expand its neighbourhood on the fly; collapse an expanded node again to undo just its additions
- **Filtering** — Filter single-entity queries and node expansions by species, entity type (Gene / Chemical / Disease), and confidence score range
- **Configurable limit** — Control the number of relations returned per query or expansion
- **Drug repurposing** — Find candidate drugs for a disease, or candidate diseases for a drug, through shared genes
- **Relation collapsing** — Merge all relationships between two entities into a single edge, or view each one separately
- **Highlighting** — Persistently highlight specific nodes and edges (independent of selection) to keep them visually distinct while exploring
- **Connection counts** — See displayed, filtered, and total relation counts per queried/expanded node in a collapsible summary panel
- **Fullscreen mode & PNG export** — Expand the graph to fullscreen or export the current view as a high-resolution PNG
- **Sortable, filterable data tables** — Browse nodes and relations in tabular form, with confidence-score sorting/filtering and CSV export

## Tech Stack

| Layer         | Technology                 |
| ------------- | -------------------------- |
| Framework     | Next.js 16 (App Router)    |
| Language      | TypeScript                 |
| Styling       | Tailwind CSS v4, Radix UI  |
| Visualisation | D3.js v7                   |
| Database      | Neo4j (via `neo4j-driver`) |

## Prerequisites

- Node.js 24 (tested with 24.22.1)
- A running Neo4j instance (5.26.8 or later) containing the cell signalling knowledge graph (see [data preparation](data-preparation/README.md) to load the prebuilt database or build it from source)

## Getting Started

1. **Clone the repository**

   ```bash
   git clone https://github.com/ASTAR-BTI-BDI/SIGNET.git
   cd SIGNET
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Configure environment variables**

   Create a `.env.local` file in the project root:

   ```env
   NEO4J_URI=bolt://localhost:7687
   NEO4J_USER=neo4j
   NEO4J_PASSWORD=your-password
   NEO4J_DATABASE=neo4j
   ```

4. **Run the development server**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000) in your browser.

## Available Scripts

| Command         | Description              |
| --------------- | ------------------------ |
| `npm run dev`   | Start development server |
| `npm run build` | Build for production     |
| `npm run start` | Start production server  |
| `npm run lint`  | Run ESLint               |

## Project Structure

```
src/
├── app/
│   ├── actions/          # Server actions (autocomplete, node expansion, repurposing)
│   ├── repurpose/        # Drug repurposing page
│   └── search/           # Search results page
├── components/
│   ├── NetworkGraph.tsx           # D3 graph rendering (highlighting, relation collapsing, PNG export)
│   ├── NetworkVisualization.tsx   # Graph state management (expand/collapse, fullscreen)
│   ├── ExpandNodeFilterModal.tsx  # Per-node filter dialog shown when expanding a node
│   ├── SearchForm.tsx             # Search & filter controls
│   ├── RepurposePage.tsx          # Drug repurposing workflow
│   ├── DataTables.tsx             # Sortable/filterable node & link tables, CSV export
│   ├── Legend.tsx                 # Node/edge colour legend
│   └── ...
├── lib/
│   ├── search.ts         # Neo4j query functions
│   ├── csv.ts            # CSV export helpers
│   └── nodeStyles.ts     # Node colour/style helpers
└── types/                # Shared TypeScript types
```
