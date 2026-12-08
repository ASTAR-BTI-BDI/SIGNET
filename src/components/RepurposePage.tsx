"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Select from "react-select";
import type { StylesConfig } from "react-select";
import debounce from "lodash/debounce";
import { toast } from "sonner";
import type {
  D3GraphData,
  DriverGene,
  RepurposeCandidate,
  RepurposeMode,
} from "@/types";
import { autocompleteSearch } from "@/app/actions/autocomplete";
import {
  findRepurposeGenes,
  findRepurposeCandidates,
  findRepurposeNetwork,
} from "@/app/actions/repurpose";
import NetworkVisualization from "@/components/NetworkVisualization";
import { convertToCSV, downloadCSV } from "@/lib/csv";

interface SeedOption {
  value: string;
  label: string;
}

// Per-workflow wording and defaults (defaults follow the use-case doc).
const MODES: Record<
  RepurposeMode,
  {
    tab: string;
    question: string;
    seedType: string;
    placeholder: string;
    geneHeading: string;
    minLabel: string;
    target: string;
    targets: string;
    docsTitle: string;
    geneLimit: number;
    minShared: number;
  }
> = {
  "disease-to-drug": {
    tab: "Disease → drugs",
    question:
      "Given a disease, which existing drugs could also treat it? Disease → genes → chemical",
    seedType: "Disease",
    placeholder: "Search a disease, e.g. non-small cell lung cancer",
    geneHeading: "Disease-associated genes",
    minLabel: "Min. shared genes per drug",
    target: "drug",
    targets: "drugs",
    docsTitle: "Documents reporting the listed genes",
    geneLimit: 25,
    minShared: 3,
  },
  "drug-to-disease": {
    tab: "Drug → diseases",
    question:
      "Given a drug, which diseases could it potentially treat? Chemical → genes → disease",
    seedType: "Chemical",
    placeholder: "Search a chemical, e.g. SB203580",
    geneHeading: "Genes linked to the chemical",
    minLabel: "Min. genes shared per disease",
    target: "disease",
    targets: "diseases",
    docsTitle: "Documents reporting the listed genes",
    geneLimit: 50,
    minShared: 2,
  },
};

// Class strings and select styles copied from SearchForm so the pages match.
const inputClass =
  "w-full border-2 border-slate-200 p-3 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all";
// Number input that lets you clear the field while typing; commits a clamped
// value when parseable and snaps back to the committed value on blur.
function NumInput({
  value,
  onChange,
  min,
  max,
  className,
}: {
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  className: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={min}
      max={max}
      className={className}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = parseInt(e.target.value, 10);
        if (!isNaN(n)) onChange(Math.max(min, Math.min(n, max)));
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

const buttonClass =
  "bg-gradient-to-r from-blue-600 to-blue-700 text-white px-8 py-3 rounded-xl hover:from-blue-700 hover:to-blue-800 transition-all font-semibold h-[48px] shadow-md shadow-blue-200 hover:shadow-lg hover:shadow-blue-300 disabled:from-gray-400 disabled:to-gray-500 disabled:shadow-none disabled:cursor-not-allowed";
// Secondary button style from DataTables (Export CSV).
const secondaryButtonClass =
  "inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1";
const cardClass =
  "bg-white rounded-2xl shadow-lg border border-slate-200/60 p-8 space-y-5";
const selectStyles: StylesConfig<SeedOption, false> = {
  control: (base, state) => ({
    ...base,
    minHeight: "48px",
    borderRadius: "12px",
    borderColor: state.isFocused ? "#3b82f6" : "#e2e8f0",
    boxShadow: state.isFocused ? "0 0 0 3px rgba(59, 130, 246, 0.1)" : "none",
    "&:hover": { borderColor: "#3b82f6" },
    transition: "all 0.2s ease",
  }),
  menu: (base) => ({
    ...base,
    zIndex: 50,
    borderRadius: "12px",
    boxShadow:
      "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
    border: "1px solid #e2e8f0",
  }),
  option: (base, state) => ({
    ...base,
    backgroundColor: state.isSelected
      ? "#3b82f6"
      : state.isFocused
        ? "#f1f5f9"
        : "white",
    color: state.isSelected ? "white" : "#1e293b",
    cursor: "pointer",
    padding: "12px 16px",
  }),
};

const STORE_KEY = "repurpose-state";

export function RepurposePage({
  availableSpecies,
  availableNodeTypes,
}: {
  availableSpecies: string[];
  availableNodeTypes: string[];
}) {
  const [mode, setMode] = useState<RepurposeMode>("disease-to-drug");
  const m = MODES[mode];
  const [seed, setSeed] = useState<SeedOption | null>(null);
  const [species, setSpecies] = useState(
    availableSpecies.includes("Homo sapiens") ? "Homo sapiens" : "",
  );
  const [geneLimit, setGeneLimit] = useState(m.geneLimit);
  const [minShared, setMinShared] = useState(m.minShared);
  const [genes, setGenes] = useState<DriverGene[] | null>(null);
  const [selectedGenes, setSelectedGenes] = useState<Set<string>>(new Set());
  const [candidates, setCandidates] = useState<RepurposeCandidate[] | null>(
    null,
  );
  // Graph only the top N candidates; all 200 against a handful of genes is
  // up to ~1000 edges, unreadable. The table still lists every candidate.
  const [graphTop, setGraphTop] = useState(20);
  const [network, setNetwork] = useState<D3GraphData | null>(null);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState<{
    key: "name" | "genes" | "evidence";
    dir: 1 | -1;
  } | null>(null);
  const sortedCandidates = useMemo(() => {
    if (!candidates || !sort) return candidates;
    const val = (c: RepurposeCandidate) =>
      sort.key === "genes" ? c.genes.length : c[sort.key];
    return [...candidates].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (
        sort.dir *
        (typeof x === "string"
          ? x.localeCompare(y as string)
          : (x as number) - (y as number))
      );
    });
  }, [candidates, sort]);
  const toggleSort = (key: "name" | "genes" | "evidence") =>
    setSort((s) =>
      s?.key === key
        ? { key, dir: s.dir === 1 ? -1 : 1 }
        : { key, dir: key === "name" ? 1 : -1 },
    );
  const sortHeader = (key: "name" | "genes" | "evidence") =>
    sort?.key === key ? (sort.dir === 1 ? " ▲" : " ▼") : "";

  // Keep results across page switches (per tab). Restore after mount so SSR
  // markup matches; `restored` stops the save effect clobbering it first.
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    try {
      const s = JSON.parse(sessionStorage.getItem(STORE_KEY) ?? "null");
      if (s) {
        setMode(s.mode);
        setSeed(s.seed);
        setSpecies(s.species);
        setGeneLimit(s.geneLimit);
        setMinShared(s.minShared);
        setGenes(s.genes);
        setSelectedGenes(new Set(s.selectedGenes));
        setCandidates(s.candidates);
        setGraphTop(s.graphTop);
        setNetwork(s.network);
        setSort(s.sort);
      }
    } catch {}
    setRestored(true);
  }, []);
  useEffect(() => {
    if (!restored) return;
    try {
      sessionStorage.setItem(
        STORE_KEY,
        JSON.stringify({
          mode,
          seed,
          species,
          geneLimit,
          minShared,
          genes,
          selectedGenes: [...selectedGenes],
          candidates,
          graphTop,
          network,
          sort,
        }),
      );
    } catch {} // quota exceeded: just don't persist
  }, [
    restored,
    mode,
    seed,
    species,
    geneLimit,
    minShared,
    genes,
    selectedGenes,
    candidates,
    graphTop,
    network,
    sort,
  ]);

  // Seed dropdown options, paged in as the menu is scrolled to the bottom.
  const [inputValue, setInputValue] = useState("");
  const [options, setOptions] = useState<SeedOption[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOptions, setLoadingOptions] = useState(false);
  // Bumped per new query so stale responses are dropped.
  const requestId = useRef(0);
  const seedType = useRef(m.seedType);
  seedType.current = m.seedType;

  const fetchOptions = async (query: string, offset: number) => {
    const id = requestId.current;
    setLoadingOptions(true);
    try {
      const { results, hasMore: more } = await autocompleteSearch(
        query,
        20,
        offset,
        [seedType.current],
      );
      if (id !== requestId.current) return;
      const page = results.map((r) => ({
        value: r.id,
        label: `${r.name} (${r.id})`,
      }));
      setOptions((prev) => (offset === 0 ? page : [...prev, ...page]));
      setHasMore(more);
    } catch {
      if (id === requestId.current) setHasMore(false);
    } finally {
      if (id === requestId.current) setLoadingOptions(false);
    }
  };

  const searchOptions = useMemo(
    () =>
      debounce((query: string) => {
        requestId.current++;
        if (query.trim().length < 2) {
          setOptions([]);
          setHasMore(false);
          setLoadingOptions(false);
          return;
        }
        fetchOptions(query, 0);
      }, 300),
    [],
  );

  const loadMoreOptions = () => {
    if (!hasMore || loadingOptions) return;
    fetchOptions(inputValue, options.length);
  };

  const switchMode = (next: RepurposeMode) => {
    if (next === mode) return;
    setMode(next);
    setSeed(null);
    setInputValue("");
    setOptions([]);
    setHasMore(false);
    requestId.current++;
    setGenes(null);
    setCandidates(null);
    setNetwork(null);
    setGeneLimit(MODES[next].geneLimit);
    setMinShared(MODES[next].minShared);
  };

  const runGenes = async () => {
    if (!seed) return;
    setLoading(true);
    setCandidates(null);
    setNetwork(null);
    try {
      const result = await findRepurposeGenes(
        mode,
        seed.value,
        species || null,
        geneLimit,
      );
      setGenes(result);
      setSelectedGenes(new Set(result.map((g) => g.id)));
      if (result.length === 0)
        toast.info(
          `No matching genes found for this ${m.seedType.toLowerCase()}.`,
        );
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const runCandidates = async () => {
    if (!seed) return;
    setLoading(true);
    setNetwork(null);
    try {
      const geneIds = [...selectedGenes];
      const result = await findRepurposeCandidates(
        mode,
        geneIds,
        effMinShared,
        null,
      );
      setCandidates(result);
      if (result.length > 0) {
        setNetwork(
          await findRepurposeNetwork(
            mode,
            seed.value,
            geneIds,
            result.slice(0, graphTop).map((c) => c.id),
          ),
        );
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  // Min. can't exceed the selected gene count; clamp when the selection shrinks.
  const maxShared = Math.max(1, selectedGenes.size);
  const effMinShared = Math.min(minShared, maxShared);

  const toggleGene = (id: string) =>
    setSelectedGenes((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const exportCSV = () => {
    if (!candidates || !seed || candidates.length === 0) return;
    const rows = candidates.map((c) => ({
      [m.target]: c.name,
      id: c.id,
      shared_gene_count: c.genes.length,
      supporting_documents: c.evidence,
      genes: c.genes.join("; "),
    }));
    downloadCSV(
      convertToCSV(rows, Object.keys(rows[0])),
      `${m.target}_candidates_${seed.value}.csv`,
    );
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/30 to-slate-50">
      <div className="max-w-[1920px] mx-auto px-6 py-8 space-y-8">
        <div className="bg-white rounded-2xl shadow-lg border border-slate-200/60 p-8 backdrop-blur-sm">
          <h1 className="text-2xl font-bold text-slate-800 mb-2">
            Drug Repurposing
          </h1>
          <p className="text-slate-600">{m.question}</p>
          <div className="flex flex-wrap gap-2 mt-5">
            {(Object.keys(MODES) as RepurposeMode[]).map((key) => (
              <button
                key={key}
                onClick={() => switchMode(key)}
                className={`px-5 py-2.5 rounded-xl font-medium border-2 transition-all ${
                  mode === key
                    ? "bg-blue-600 border-blue-600 text-white shadow-md shadow-blue-200"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-blue-300"
                }`}
              >
                {MODES[key].tab}
              </button>
            ))}
          </div>
        </div>

        <section className={cardClass}>
          <h2 className="text-xl font-bold text-slate-800">
            1. {m.seedType} of interest
          </h2>
          <Select
            key={mode}
            instanceId="repurpose-seed"
            options={options}
            // Results are already filtered/ranked server-side.
            filterOption={null}
            isLoading={loadingOptions}
            onMenuScrollToBottom={loadMoreOptions}
            inputValue={inputValue}
            onInputChange={(v, meta) => {
              // react-select clears typed text on blur/menu close; keep it so a
              // half-typed query survives clicking elsewhere (as in SearchForm).
              if (meta.action === "input-blur" || meta.action === "menu-close")
                return;
              setInputValue(v);
              if (meta.action === "input-change") searchOptions(v);
            }}
            value={seed}
            onChange={(o) => setSeed(o)}
            placeholder={m.placeholder}
            styles={selectStyles}
            noOptionsMessage={({ inputValue }) =>
              inputValue.length < 2
                ? "Type to search"
                : `No ${m.seedType.toLowerCase()}s found`
            }
          />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-2">
              <span className="block font-semibold text-slate-700">
                Gene organism
              </span>
              <select
                className={inputClass}
                value={species}
                onChange={(e) => setSpecies(e.target.value)}
              >
                <option value="">Any</option>
                {availableSpecies.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-2">
              <span className="block font-semibold text-slate-700">
                Top genes (by supporting documents)
              </span>
              <NumInput
                min={1}
                max={100}
                className={inputClass}
                value={geneLimit}
                onChange={setGeneLimit}
              />
            </label>
            <div className="flex items-end">
              <button
                className={buttonClass}
                onClick={runGenes}
                disabled={!seed || loading}
              >
                {loading && !genes ? "Loading…" : "Find genes"}
              </button>
            </div>
          </div>
        </section>

        {genes && genes.length > 0 && (
          <section className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold text-slate-800">
                2. {m.geneHeading} ({selectedGenes.size}/{genes.length}{" "}
                selected)
              </h2>
              <div className="flex gap-3">
                <button
                  className="text-sm text-blue-600 hover:text-blue-700 font-medium hover:underline"
                  onClick={() =>
                    setSelectedGenes(new Set(genes.map((g) => g.id)))
                  }
                >
                  Select all
                </button>
                <button
                  className="text-sm text-blue-600 hover:text-blue-700 font-medium hover:underline"
                  onClick={() => setSelectedGenes(new Set())}
                >
                  Deselect all
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {genes.map((g) => (
                <label
                  key={g.id}
                  title={`${g.name ?? ""} — ${g.evidence} supporting document(s)`}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-sm cursor-pointer ${
                    selectedGenes.has(g.id)
                      ? "bg-blue-50 border-blue-300 text-blue-800"
                      : "bg-slate-50 border-slate-200 text-slate-500"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={selectedGenes.has(g.id)}
                    onChange={() => toggleGene(g.id)}
                  />
                  {g.symbol ?? g.name ?? g.id}
                  <span className="text-xs opacity-60">{g.evidence}</span>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-4">
              <label className="block space-y-2">
                <span className="block font-semibold text-slate-700">
                  {m.minLabel}
                </span>
                <NumInput
                  min={1}
                  max={maxShared}
                  className={`${inputClass} w-32`}
                  value={effMinShared}
                  onChange={setMinShared}
                />
              </label>
              <label className="block space-y-2">
                <span className="block font-semibold text-slate-700">
                  Top {m.targets} to graph
                </span>
                <NumInput
                  min={1}
                  max={100}
                  className={`${inputClass} w-32`}
                  value={graphTop}
                  onChange={setGraphTop}
                />
              </label>
              <button
                className={buttonClass}
                onClick={runCandidates}
                disabled={selectedGenes.size === 0 || loading}
              >
                {loading ? "Loading…" : `Find candidate ${m.targets}`}
              </button>
            </div>
          </section>
        )}

        {candidates && seed && (
          <section className={cardClass}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold text-slate-800">
                3. Candidate {m.targets} (
                {candidates.length >= 200 ? "top 200" : candidates.length})
              </h2>
              {candidates.length > 0 && (
                <button className={secondaryButtonClass} onClick={exportCSV}>
                  <svg
                    className="w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                    />
                  </svg>
                  Export CSV
                </button>
              )}
            </div>
            {candidates.length === 0 ? (
              <p className="text-sm text-slate-500">
                No {m.targets} are linked to {effMinShared} or more of the
                selected genes. Try lowering the minimum or selecting more
                genes.
              </p>
            ) : (
              <div className="overflow-auto max-h-[32rem]">
                <table className="w-full text-sm">
                  <thead className="text-left text-slate-700 border-b border-slate-200 sticky top-0 bg-gradient-to-r from-slate-50 to-blue-50">
                    <tr>
                      <th
                        className="py-2 pr-4 capitalize cursor-pointer select-none"
                        onClick={() => toggleSort("name")}
                      >
                        {m.target}
                        {sortHeader("name")}
                      </th>
                      <th
                        className="py-2 pr-4 cursor-pointer select-none"
                        onClick={() => toggleSort("genes")}
                      >
                        Genes{sortHeader("genes")}
                      </th>
                      <th
                        className="py-2 pr-4 cursor-pointer select-none"
                        title={m.docsTitle}
                        onClick={() => toggleSort("evidence")}
                      >
                        Supporting documents{sortHeader("evidence")}
                      </th>
                      <th className="py-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedCandidates!.map((c) => (
                      <tr key={c.id} className="border-b border-slate-100">
                        <td className="py-2 pr-4">
                          <div className="font-medium text-slate-900">
                            {c.name}
                          </div>
                          <div className="text-xs text-slate-500">{c.id}</div>
                        </td>
                        <td className="py-2 pr-4">
                          <span className="font-semibold">
                            {c.genes.length}
                          </span>{" "}
                          <span className="text-slate-600">
                            {c.genes.join(", ")}
                          </span>
                        </td>
                        <td className="py-2 pr-4">{c.evidence}</td>
                        <td className="py-2 text-right">
                          <Link
                            href={`/?query=${encodeURIComponent(`${seed.value},${c.id}`)}`}
                            className="text-blue-600 hover:underline whitespace-nowrap"
                          >
                            View in graph
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {network && seed && (
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-slate-800">
              4. Network ({m.seedType.toLowerCase()}, selected genes, top{" "}
              {graphTop} {m.targets})
            </h2>
            <NetworkVisualization
              data={network}
              queriedNodeIds={[seed.value]}
              availableSpecies={availableSpecies}
              availableNodeTypes={availableNodeTypes}
            />
          </section>
        )}
      </div>
    </div>
  );
}
