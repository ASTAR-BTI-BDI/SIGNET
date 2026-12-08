"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import Select, { type SelectInstance } from "react-select";
import * as Popover from "@radix-ui/react-popover";
import type { AutocompleteResult } from "@/types";
import { autocompleteSearch, getNodesByIds } from "@/app/actions/autocomplete";
import { getNodeTailwindColor } from "@/lib/nodeStyles";
import { MAX_MULTI_NODE_SEARCH_TERMS } from "@/types/graph";
import debounce from "lodash/debounce";

interface NodeOption {
  value: string;
  label: string;
  data: AutocompleteResult;
}

const AUTOCOMPLETE_PAGE_SIZE = 10;

export function SearchForm({
  initialQuery = "",
  initialLimit = 10,
  initialSpecies = [],
  availableSpecies = [],
  initialNodeTypes = [],
  availableNodeTypes = [],
  initialMinScore = "",
  initialMaxScore = "",
}: {
  initialQuery: string;
  initialLimit?: number;
  initialSpecies?: string[];
  availableSpecies?: string[];
  initialNodeTypes?: string[];
  availableNodeTypes?: string[];
  initialMinScore?: string;
  initialMaxScore?: string;
}) {
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState<string>(initialQuery);
  const [selectedNodes, setSelectedNodes] = useState<NodeOption[]>([]);
  const [limitInput, setLimitInput] = useState<string>(initialLimit.toString());
  const [selectedSpecies, setSelectedSpecies] =
    useState<string[]>(initialSpecies);
  const [selectedNodeTypes, setSelectedNodeTypes] =
    useState<string[]>(initialNodeTypes);
  const [minScoreFilter, setMinScoreFilter] = useState<string>(initialMinScore);
  const [maxScoreFilter, setMaxScoreFilter] = useState<string>(initialMaxScore);
  const [isMounted, setIsMounted] = useState(false);
  const atNodeLimit = selectedNodes.length >= MAX_MULTI_NODE_SEARCH_TERMS;
  // loadOptions below is memoized once (debounce should stay stable across
  // renders), so it can't close over the current `atNodeLimit` value -
  // read it from this ref instead, which is always current.
  const atNodeLimitRef = useRef(atNodeLimit);
  useEffect(() => {
    atNodeLimitRef.current = atNodeLimit;
  }, [atNodeLimit]);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const activeFilterCount =
    selectedSpecies.length +
    selectedNodeTypes.length +
    (minScoreFilter !== "" ? 1 : 0) +
    (maxScoreFilter !== "" ? 1 : 0);

  useEffect(() => {
    const loadInitialNodes = async () => {
      if (initialQuery) {
        const nodeIds = initialQuery.split(",").map((q) => q.trim());

        const loadingOptions: NodeOption[] = nodeIds.map((id) => ({
          value: id,
          label: id,
          data: {
            id: id,
            name: id,
            type: "loading",
          },
        }));
        setSelectedNodes(loadingOptions);

        const nodeData = await getNodesByIds(nodeIds);

        if (nodeData.length > 0) {
          const nodeOptions: NodeOption[] = nodeData.map((node) => ({
            value: node.id,
            label: node.name,
            data: node,
          }));
          setSelectedNodes(nodeOptions);
        } else {
          const fallbackOptions: NodeOption[] = nodeIds.map((id) => ({
            value: id,
            label: id,
            data: {
              id: id,
              name: id,
              type: "unknown",
            },
          }));
          setSelectedNodes(fallbackOptions);
        }
      }
    };

    loadInitialNodes();
  }, [initialQuery]);

  // Autocomplete state, paged in AUTOCOMPLETE_PAGE_SIZE chunks as the user
  // scrolls to the bottom of the menu.
  const [inputValue, setInputValue] = useState("");
  const [options, setOptions] = useState<NodeOption[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingOptions, setIsLoadingOptions] = useState(false);
  // Bumped on every new query so responses for stale queries are dropped.
  const requestIdRef = useRef(0);
  const selectRef = useRef<SelectInstance<NodeOption, true>>(null);
  // Scopes autocomplete only (null = all types). Unlike the "Entity Type"
  // filter, which filters graph neighbours. Ref for the memoized debounce.
  const [searchType, setSearchType] = useState<string | null>(null);
  const searchTypeRef = useRef(searchType);
  searchTypeRef.current = searchType;

  const fetchOptions = async (query: string, offset: number) => {
    const requestId = requestIdRef.current;
    setIsLoadingOptions(true);
    try {
      const { results, hasMore: more } = await autocompleteSearch(
        query,
        AUTOCOMPLETE_PAGE_SIZE,
        offset,
        searchTypeRef.current ? [searchTypeRef.current] : [],
      );
      if (requestId !== requestIdRef.current) return;
      const page = results.map((result) => ({
        value: result.id,
        label: result.name,
        data: result,
      }));
      setOptions((prev) => (offset === 0 ? page : [...prev, ...page]));
      // A new query keeps the old scroll position; if that was the bottom,
      // react-select wouldn't fire onMenuScrollToBottom again.
      if (offset === 0) selectRef.current?.menuListRef?.scrollTo(0, 0);
      setHasMore(more);
    } catch (error) {
      console.error("Autocomplete error:", error);
    } finally {
      if (requestId === requestIdRef.current) setIsLoadingOptions(false);
    }
  };

  // Debounced first-page search; memoized once so the debounce stays stable.
  const searchOptions = useMemo(
    () =>
      debounce((query: string) => {
        requestIdRef.current++;
        if (query.trim().length < 2 || atNodeLimitRef.current) {
          setOptions([]);
          setHasMore(false);
          setIsLoadingOptions(false);
          return;
        }
        fetchOptions(query, 0);
      }, 300),
    [],
  );

  const loadMoreOptions = () => {
    if (!hasMore || isLoadingOptions || atNodeLimit) return;
    fetchOptions(inputValue, options.length);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams();

    if (selectedNodes.length > 0) {
      params.set("query", selectedNodes.map((node) => node.value).join(","));
    } else if (searchTerm) {
      params.set("query", searchTerm);
    }

    if (selectedSpecies.length > 0) {
      params.set("species", selectedSpecies.join(","));
    }
    if (selectedNodeTypes.length > 0) {
      params.set("nodeTypes", selectedNodeTypes.join(","));
    }
    if (minScoreFilter !== "") {
      params.set("minScore", minScoreFilter);
    }
    if (maxScoreFilter !== "") {
      params.set("maxScore", maxScoreFilter);
    }

    const parsedLimit = parseInt(limitInput, 10);
    const clampedLimit = Math.max(
      1,
      Math.min(Number.isNaN(parsedLimit) ? 10 : parsedLimit, 100),
    );
    setLimitInput(clampedLimit.toString());
    params.set("limit", clampedLimit.toString());
    router.push(`?${params.toString()}`);
  };

  const clearAllFilters = () => {
    setSelectedSpecies([]);
    setSelectedNodeTypes([]);
    setMinScoreFilter("");
    setMaxScoreFilter("");
  };

  // The confidence score filter is always available, regardless of what
  // species/node-type options the database has, so the Filters
  // button itself is always shown now.
  const hasAnyFilters = true;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {availableNodeTypes.length > 0 && (
        <div
          role="radiogroup"
          aria-label="Search entity type"
          className="flex flex-wrap gap-1.5"
        >
          {[null, ...availableNodeTypes].map((type) => {
            const active = searchType === type;
            const color = type ? getNodeTailwindColor(type) : null;
            return (
              <button
                key={type ?? "all"}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  setSearchType(type);
                  searchTypeRef.current = type;
                  searchOptions(inputValue);
                  searchOptions.flush();
                  if (inputValue) {
                    selectRef.current?.focus();
                    selectRef.current?.openMenu("first");
                  }
                }}
                className={`px-3 py-1 rounded-full text-xs font-medium border transition-all ${
                  active
                    ? color
                      ? `${color.bg} ${color.text} border-transparent`
                      : "bg-slate-700 text-white border-transparent"
                    : "bg-white text-slate-500 border-slate-200 hover:border-blue-300"
                }`}
              >
                {type ?? "All"}
              </button>
            );
          })}
        </div>
      )}
      <div className="flex gap-3 items-center">
        <div className="flex-1">
          <Select
            instanceId="search-nodes"
            ref={selectRef}
            isMulti
            value={selectedNodes}
            onChange={(newValue) => {
              // Clamp defensively in case a selection (e.g. a fast
              // click/paste) lands while stale options are still on
              // screen - the hint below reflects the same cap.
              const nodes = ((newValue as NodeOption[]) ?? []).slice(
                0,
                MAX_MULTI_NODE_SEARCH_TERMS,
              );
              setSelectedNodes(nodes);
              setSearchTerm(nodes.map((n) => n.value).join(","));
            }}
            options={options}
            inputValue={inputValue}
            onInputChange={(value, { action }) => {
              // react-select clears typed text on blur/menu close by default;
              // keep it so a half-typed query survives clicking elsewhere.
              if (action === "input-blur" || action === "menu-close") return;
              setInputValue(value);
              searchOptions(value);
            }}
            // Results are already filtered/ranked server-side.
            filterOption={null}
            isLoading={isLoadingOptions}
            onMenuScrollToBottom={loadMoreOptions}
            loadingMessage={() => "Searching..."}
            // Keep the control enabled (not isDisabled) so existing tags can
            // still be removed to make room - just stop offering new options.
            isSearchable={!atNodeLimit}
            placeholder={
              atNodeLimit
                ? `Maximum of ${MAX_MULTI_NODE_SEARCH_TERMS} entities reached`
                : "Enter entity name or ID (e.g., TP53, caffeine, 7157, MESH:C017251...)"
            }
            noOptionsMessage={({ inputValue }) =>
              atNodeLimit
                ? `Maximum of ${MAX_MULTI_NODE_SEARCH_TERMS} entities reached - remove one to add another`
                : inputValue.length < 2
                  ? "Type at least 2 characters to search..."
                  : "No results found"
            }
            classNamePrefix="select"
            isClearable
            menuPortalTarget={isMounted ? document.body : undefined}
            styles={{
              control: (base, state) => ({
                ...base,
                minHeight: "48px",
                borderRadius: "12px",
                borderColor: state.isFocused ? "#3b82f6" : "#e2e8f0",
                boxShadow: state.isFocused
                  ? "0 0 0 3px rgba(59, 130, 246, 0.1)"
                  : "none",
                "&:hover": {
                  borderColor: "#3b82f6",
                },
                transition: "all 0.2s ease",
              }),
              menuPortal: (base) => ({
                ...base,
                zIndex: 9999,
              }),
              menu: (base) => ({
                ...base,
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
            }}
            formatOptionLabel={(option: NodeOption) => {
              const isLoading = option.data.type === "loading";
              return (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-gray-900 truncate">
                      {isLoading ? (
                        <span className="flex items-center gap-2">
                          {option.data.id}
                          <span className="text-xs text-gray-500 italic">
                            (loading...)
                          </span>
                        </span>
                      ) : (
                        option.data.name
                      )}
                    </div>
                    {option.data.name && !isLoading && (
                      <div className="text-sm text-gray-500 truncate">
                        {option.data.id?.startsWith("MESH:")
                          ? "MeSH ID"
                          : option.data.type.toLowerCase() === "gene"
                            ? "NCBI Gene ID"
                            : "ID"}
                        : {option.data.id}
                        {option.data.symbol && (
                          <span className="ml-2">
                            Symbol: {option.data.symbol}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {isLoading ? (
                      <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                    ) : (
                      <>
                        {option.data.taxon && (
                          <span className="inline-flex px-2 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-600">
                            {option.data.taxon}
                          </span>
                        )}
                        <span
                          className={`inline-flex px-2 py-1 rounded-full text-xs font-medium ${
                            getNodeTailwindColor(option.data.type).bg
                          } ${getNodeTailwindColor(option.data.type).text}`}
                        >
                          {option.data.type}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              );
            }}
          />
          {atNodeLimit && (
            <p className="mt-1.5 text-sm text-amber-600">
              Maximum of {MAX_MULTI_NODE_SEARCH_TERMS} entities reached - remove
              one to add another.
            </p>
          )}
        </div>

        {hasAnyFilters && (
          <Popover.Root
            onOpenChange={(open) => {
              // Radix can dismiss the popover on an outside click without
              // firing a native blur on the input, so clamp here too.
              if (!open) {
                setLimitInput((prev) => {
                  const parsed = parseInt(prev, 10);
                  const clamped = Math.max(
                    1,
                    Math.min(Number.isNaN(parsed) ? 10 : parsed, 100),
                  );
                  return clamped.toString();
                });
              }
            }}
          >
            <Popover.Trigger asChild>
              <button
                type="button"
                className="relative h-[48px] px-5 bg-white border-2 border-slate-200 rounded-xl hover:bg-slate-50 hover:border-blue-300 transition-all flex items-center gap-2 shadow-sm"
              >
                <svg
                  className="w-5 h-5 text-slate-600"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"
                  />
                </svg>
                <span className="text-slate-700 font-medium">Filters</span>
                {activeFilterCount > 0 && (
                  <span className="absolute -top-2 -right-2 inline-flex items-center justify-center w-6 h-6 text-xs font-bold text-white bg-gradient-to-br from-blue-500 to-blue-600 rounded-full shadow-md">
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </Popover.Trigger>

            <Popover.Portal>
              <Popover.Content
                className="bg-white rounded-2xl shadow-xl border border-slate-200 p-6 w-[500px] max-h-[600px] overflow-y-auto z-50"
                sideOffset={8}
                align="end"
              >
                <div className="space-y-5">
                  <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                    <h3 className="font-bold text-slate-800 text-lg">
                      Filters
                    </h3>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={clearAllFilters}
                        className="text-sm text-red-600 hover:text-red-700 font-medium hover:underline"
                      >
                        Clear All
                      </button>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="limit"
                      className="block font-semibold mb-2 text-slate-700"
                    >
                      Relations Limit
                    </label>
                    <input
                      type="number"
                      id="limit"
                      value={limitInput}
                      onWheel={(e) => e.currentTarget.blur()}
                      onChange={(e) => {
                        const raw = e.target.value;
                        // Allow clearing the field, but only whole digits
                        // (no decimals/signs) and never above 100 while typing;
                        // final clamping (e.g. below 1) happens on blur/submit.
                        if (raw !== "" && !/^\d+$/.test(raw)) return;
                        if (raw !== "" && parseInt(raw, 10) > 100) return;
                        setLimitInput(raw);
                      }}
                      onBlur={() => {
                        const parsed = parseInt(limitInput, 10);
                        const clamped = Math.max(
                          1,
                          Math.min(Number.isNaN(parsed) ? 10 : parsed, 100),
                        );
                        setLimitInput(clamped.toString());
                      }}
                      className="border-2 border-slate-200 p-3 rounded-xl w-full focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all"
                      placeholder="Limit"
                      min={1}
                      max={100}
                    />
                  </div>

                  {availableSpecies.length > 0 && (
                    <div>
                      <label className="font-semibold mb-2 block text-slate-700">
                        Species
                        {selectedSpecies.length > 0 && (
                          <span className="ml-2 text-sm text-slate-500 font-normal">
                            ({selectedSpecies.length} selected)
                          </span>
                        )}
                      </label>
                      <p className="text-xs text-slate-500 mb-3 italic">
                        Applies to Gene entities only
                      </p>
                      <Select
                        instanceId="filter-species"
                        isMulti
                        value={selectedSpecies.map((species) => ({
                          value: species,
                          label: species,
                        }))}
                        onChange={(selectedOptions) => {
                          const values = selectedOptions
                            ? selectedOptions.map((option) => option.value)
                            : [];
                          setSelectedSpecies(values);
                        }}
                        options={availableSpecies.map((species) => ({
                          value: species,
                          label: species,
                        }))}
                        placeholder="All species..."
                        classNamePrefix="select"
                        isClearable
                        isSearchable
                        menuPortalTarget={isMounted ? document.body : undefined}
                        styles={{
                          menuPortal: (base) => ({ ...base, zIndex: 9999 }),
                          control: (base) => ({
                            ...base,
                            borderRadius: "12px",
                            borderWidth: "2px",
                            borderColor: "#e2e8f0",
                          }),
                          menu: (base) => ({
                            ...base,
                            borderRadius: "12px",
                          }),
                        }}
                      />
                    </div>
                  )}

                  {availableNodeTypes.length > 0 && (
                    <div>
                      <label className="font-semibold mb-2 block text-slate-700">
                        Entity Type
                        {selectedNodeTypes.length > 0 && (
                          <span className="ml-2 text-sm text-slate-500 font-normal">
                            ({selectedNodeTypes.length} selected)
                          </span>
                        )}
                      </label>
                      <Select
                        instanceId="filter-node-types"
                        isMulti
                        value={selectedNodeTypes.map((nodeType) => ({
                          value: nodeType,
                          label: nodeType,
                        }))}
                        onChange={(selectedOptions) => {
                          const values = selectedOptions
                            ? selectedOptions.map((option) => option.value)
                            : [];
                          setSelectedNodeTypes(values);
                        }}
                        options={availableNodeTypes.map((nodeType) => ({
                          value: nodeType,
                          label: nodeType,
                        }))}
                        placeholder="All entity types..."
                        classNamePrefix="select"
                        isClearable
                        isSearchable
                        menuPortalTarget={isMounted ? document.body : undefined}
                        styles={{
                          menuPortal: (base) => ({ ...base, zIndex: 9999 }),
                          control: (base) => ({
                            ...base,
                            borderRadius: "12px",
                            borderWidth: "2px",
                            borderColor: "#e2e8f0",
                          }),
                          menu: (base) => ({
                            ...base,
                            borderRadius: "12px",
                          }),
                        }}
                      />
                    </div>
                  )}

                  <div>
                    <label className="font-semibold mb-2 block text-slate-700">
                      Confidence Score
                    </label>
                    <p className="text-xs text-slate-500 mb-3 italic">
                      Only relations with at least one supporting document in
                      this range are returned
                    </p>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step="0.001"
                        min="0"
                        max="1"
                        placeholder="Min"
                        value={minScoreFilter}
                        onChange={(e) => setMinScoreFilter(e.target.value)}
                        className="w-full border-2 border-slate-200 p-3 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all"
                      />
                      <span className="text-slate-400">–</span>
                      <input
                        type="number"
                        step="0.001"
                        min="0"
                        max="1"
                        placeholder="Max"
                        value={maxScoreFilter}
                        onChange={(e) => setMaxScoreFilter(e.target.value)}
                        className="w-full border-2 border-slate-200 p-3 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all"
                      />
                    </div>
                  </div>
                </div>

                <Popover.Arrow className="fill-white" />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}

        <button
          type="submit"
          className="bg-gradient-to-r from-blue-600 to-blue-700 text-white px-8 py-3 rounded-xl hover:from-blue-700 hover:to-blue-800 transition-all font-semibold h-[48px] shadow-md shadow-blue-200 hover:shadow-lg hover:shadow-blue-300"
        >
          Search
        </button>
      </div>
    </form>
  );
}
