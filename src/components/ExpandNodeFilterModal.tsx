"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import Select from "react-select";

export interface ExpandFilters {
  limit: number;
  species?: string[];
  nodeTypes?: string[];
  minScore?: number;
  maxScore?: number;
}

interface ExpandNodeFilterModalProps {
  nodeLabel: string;
  centralFilters: ExpandFilters;
  availableSpecies: string[];
  availableNodeTypes: string[];
  onCancel: () => void;
  onConfirm: (filters: ExpandFilters) => void;
}

const DEFAULT_LIMIT = 10;

export default function ExpandNodeFilterModal({
  nodeLabel,
  centralFilters,
  availableSpecies,
  availableNodeTypes,
  onCancel,
  onConfirm,
}: ExpandNodeFilterModalProps) {
  const [useCentralFilters, setUseCentralFilters] = useState(false);
  const [limitInput, setLimitInput] = useState(DEFAULT_LIMIT.toString());
  const [selectedSpecies, setSelectedSpecies] = useState<string[]>([]);
  const [selectedNodeTypes, setSelectedNodeTypes] = useState<string[]>([]);
  const [minScoreInput, setMinScoreInput] = useState("");
  const [maxScoreInput, setMaxScoreInput] = useState("");

  // Ticking the checkbox copies the queried central node's filters in and
  // disables the fields; unticking just re-enables the fields, leaving the
  // copied-in values in place so they can be tweaked rather than re-entered.
  // Done in the event handler (not a useEffect keyed on the centralFilters
  // prop) since that prop is a fresh object literal every parent render.
  const handleUseCentralFiltersChange = (checked: boolean) => {
    setUseCentralFilters(checked);
    if (checked) {
      setLimitInput(centralFilters.limit.toString());
      setSelectedSpecies(centralFilters.species ?? []);
      setSelectedNodeTypes(centralFilters.nodeTypes ?? []);
      setMinScoreInput(
        centralFilters.minScore !== undefined
          ? centralFilters.minScore.toString()
          : "",
      );
      setMaxScoreInput(
        centralFilters.maxScore !== undefined
          ? centralFilters.maxScore.toString()
          : "",
      );
    }
  };

  const activeFilterCount =
    selectedSpecies.length +
    selectedNodeTypes.length +
    (minScoreInput !== "" ? 1 : 0) +
    (maxScoreInput !== "" ? 1 : 0);

  const clearAllFilters = () => {
    setUseCentralFilters(false);
    setLimitInput(DEFAULT_LIMIT.toString());
    setSelectedSpecies([]);
    setSelectedNodeTypes([]);
    setMinScoreInput("");
    setMaxScoreInput("");
  };

  const buildFilterValues = (): Omit<ExpandFilters, "limit"> => {
    const parsedMinScore =
      minScoreInput !== "" ? parseFloat(minScoreInput) : undefined;
    const parsedMaxScore =
      maxScoreInput !== "" ? parseFloat(maxScoreInput) : undefined;

    return {
      species: selectedSpecies.length > 0 ? selectedSpecies : undefined,
      nodeTypes: selectedNodeTypes.length > 0 ? selectedNodeTypes : undefined,
      minScore:
        parsedMinScore !== undefined && !Number.isNaN(parsedMinScore)
          ? parsedMinScore
          : undefined,
      maxScore:
        parsedMaxScore !== undefined && !Number.isNaN(parsedMaxScore)
          ? parsedMaxScore
          : undefined,
    };
  };

  const handleConfirm = () => {
    const parsedLimit = parseInt(limitInput, 10);
    const clampedLimit = Math.max(
      1,
      Math.min(Number.isNaN(parsedLimit) ? DEFAULT_LIMIT : parsedLimit, 100),
    );

    onConfirm({ limit: clampedLimit, ...buildFilterValues() });
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onCancel()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/40 z-50" />
        {/* No transform here: a transform on this ancestor would create a
            new containing block for react-select's menuPosition="fixed"
            menus, clipping them against this box's overflow instead of
            positioning them against the real viewport. Center with flex
            on a plain wrapper instead. */}
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-none">
          <Dialog.Content className="pointer-events-auto bg-white rounded-2xl shadow-xl border border-slate-200 p-6 w-[500px] max-w-full max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-1">
              <Dialog.Title className="font-bold text-slate-800 text-lg">
                Expand Entity
              </Dialog.Title>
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
            <p className="text-sm text-slate-500 mb-4">
              Choose filters for expanding <strong>{nodeLabel}</strong>.
            </p>

            <label className="flex items-center gap-2 mb-5 p-3 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={useCentralFilters}
                onChange={(e) =>
                  handleUseCentralFiltersChange(e.target.checked)
                }
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-sm font-medium text-slate-700">
                Use queried entity&apos;s filters
              </span>
            </label>

            <fieldset
              disabled={useCentralFilters}
              className={
                useCentralFilters ? "space-y-5 opacity-50" : "space-y-5"
              }
            >
              <div>
                <label
                  htmlFor="expand-limit"
                  className="block font-semibold mb-2 text-slate-700"
                >
                  Relations Limit
                </label>
                <input
                  type="number"
                  id="expand-limit"
                  value={limitInput}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw !== "" && !/^\d+$/.test(raw)) return;
                    if (raw !== "" && parseInt(raw, 10) > 100) return;
                    setLimitInput(raw);
                  }}
                  onBlur={() => {
                    const parsed = parseInt(limitInput, 10);
                    const clamped = Math.max(
                      1,
                      Math.min(
                        Number.isNaN(parsed) ? DEFAULT_LIMIT : parsed,
                        100,
                      ),
                    );
                    setLimitInput(clamped.toString());
                  }}
                  className="border-2 border-slate-200 p-3 rounded-xl w-full focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all disabled:bg-slate-100"
                  min={1}
                  max={100}
                />
              </div>

              {availableSpecies.length > 0 && (
                <div>
                  <label className="font-semibold mb-2 block text-slate-700">
                    Species
                  </label>
                  <Select
                    instanceId="expand-species"
                    isMulti
                    isDisabled={useCentralFilters}
                    value={selectedSpecies.map((species) => ({
                      value: species,
                      label: species,
                    }))}
                    onChange={(selectedOptions) =>
                      setSelectedSpecies(
                        selectedOptions
                          ? selectedOptions.map((option) => option.value)
                          : [],
                      )
                    }
                    options={availableSpecies.map((species) => ({
                      value: species,
                      label: species,
                    }))}
                    placeholder="All species..."
                    classNamePrefix="select"
                    isClearable
                    isSearchable
                    menuPosition="fixed"
                    styles={{
                      control: (base) => ({
                        ...base,
                        borderRadius: "12px",
                        borderWidth: "2px",
                        borderColor: "#e2e8f0",
                      }),
                      menu: (base) => ({ ...base, borderRadius: "12px" }),
                    }}
                  />
                </div>
              )}

              {availableNodeTypes.length > 0 && (
                <div>
                  <label className="font-semibold mb-2 block text-slate-700">
                    Entity Type
                  </label>
                  <Select
                    instanceId="expand-node-types"
                    isMulti
                    isDisabled={useCentralFilters}
                    value={selectedNodeTypes.map((nodeType) => ({
                      value: nodeType,
                      label: nodeType,
                    }))}
                    onChange={(selectedOptions) =>
                      setSelectedNodeTypes(
                        selectedOptions
                          ? selectedOptions.map((option) => option.value)
                          : [],
                      )
                    }
                    options={availableNodeTypes.map((nodeType) => ({
                      value: nodeType,
                      label: nodeType,
                    }))}
                    placeholder="All entity types..."
                    classNamePrefix="select"
                    isClearable
                    isSearchable
                    menuPosition="fixed"
                    styles={{
                      control: (base) => ({
                        ...base,
                        borderRadius: "12px",
                        borderWidth: "2px",
                        borderColor: "#e2e8f0",
                      }),
                      menu: (base) => ({ ...base, borderRadius: "12px" }),
                    }}
                  />
                </div>
              )}

              <div>
                <label className="font-semibold mb-2 block text-slate-700">
                  Confidence Score
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    max="1"
                    placeholder="Min"
                    disabled={useCentralFilters}
                    value={minScoreInput}
                    onChange={(e) => setMinScoreInput(e.target.value)}
                    className="w-full border-2 border-slate-200 p-3 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all disabled:bg-slate-100"
                  />
                  <span className="text-slate-400">–</span>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    max="1"
                    placeholder="Max"
                    disabled={useCentralFilters}
                    value={maxScoreInput}
                    onChange={(e) => setMaxScoreInput(e.target.value)}
                    className="w-full border-2 border-slate-200 p-3 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all disabled:bg-slate-100"
                  />
                </div>
              </div>
            </fieldset>

            <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-slate-200">
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-4 py-2 rounded-lg font-medium text-sm text-slate-600 hover:bg-slate-100 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="px-4 py-2 rounded-lg font-medium text-sm bg-purple-600 hover:bg-purple-700 text-white transition-colors"
                >
                  Expand
                </button>
              </div>
            </div>
          </Dialog.Content>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
