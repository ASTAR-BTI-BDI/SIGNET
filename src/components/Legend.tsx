import React, { useState } from "react";
import { nodeColors, edgeColors, NodeType, EdgeType } from "@/lib/nodeStyles";

export default function Legend() {
  const [isOpen, setIsOpen] = useState(false);

  const nodeTypes = Object.keys(nodeColors).filter(
    (type) => !["default", "loading", "unknown"].includes(type)
  ) as NodeType[];

  const edgeTypes = Object.keys(edgeColors).filter(
    (type) => type !== "default"
  ) as EdgeType[];

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-700 bg-white/95 backdrop-blur-sm shadow-sm border border-slate-200 hover:bg-slate-100 transition-colors"
        aria-label="Show legend"
        title="Show Legend"
      >
        <svg
          className="w-3.5 h-3.5 flex-shrink-0"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path>
          <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path>
        </svg>
      </button>
    );
  }

  return (
    <div className="bg-white/95 backdrop-blur-sm p-4 rounded-lg shadow-lg border border-slate-200 max-w-[220px] max-h-[60vh] overflow-y-auto text-sm animate-in slide-in-from-bottom-2 duration-200">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-slate-800">Legend</h3>
        <button
          onClick={() => setIsOpen(false)}
          className="text-slate-400 hover:text-slate-600 transition-colors"
          aria-label="Close legend"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>

      <div className="space-y-4">
        <div>
          <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
            Entity Types
          </h4>
          <div className="space-y-1.5">
            {nodeTypes.map((type) => (
              <div key={type} className="flex items-center gap-2">
                <span
                  className="w-3 h-3 rounded-full border flex-shrink-0"
                  style={{
                    backgroundColor: nodeColors[type].fill,
                    borderColor: nodeColors[type].stroke,
                  }}
                />
                <span className="text-slate-700">{type}</span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
            Relationships
          </h4>
          <div className="space-y-1.5">
            {edgeTypes.map((type) => (
              <div key={type} className="flex items-center gap-2">
                <span
                  className="w-4 h-0.5 flex-shrink-0"
                  style={{ backgroundColor: edgeColors[type] }}
                />
                <span className="text-slate-700">
                  {type.replace(/_/g, " ")}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
