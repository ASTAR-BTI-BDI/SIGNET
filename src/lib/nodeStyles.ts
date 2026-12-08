export type NodeType = "Disease" | "Gene" | "Chemical" | "loading" | "unknown";

export type EdgeType =
  | "Association"
  | "Bind"
  | "Comparison"
  | "Cotreatment"
  | "Drug_Interaction"
  | "Negative_Correlation"
  | "Positive_Correlation";

export interface NodeColorConfig {
  fill: string;
  stroke: string;
}

export interface TailwindColorConfig {
  bg: string;
  text: string;
}

export const nodeColors: Record<NodeType | "default", NodeColorConfig> = {
  Disease: { fill: "#FF6B6B", stroke: "#D14545" },
  Gene: { fill: "#4ECDC4", stroke: "#2A9D8F" },
  Chemical: { fill: "#FFD166", stroke: "#EAB543" },
  loading: { fill: "#A0AEC0", stroke: "#718096" },
  unknown: { fill: "#E5E5E5", stroke: "#888888" },
  default: { fill: "#E5E5E5", stroke: "#888888" },
};

export const nodeTailwindColors: Record<
  NodeType | "default",
  TailwindColorConfig
> = {
  Disease: { bg: "bg-red-100", text: "text-red-800" },
  Gene: { bg: "bg-teal-100", text: "text-teal-800" },
  Chemical: { bg: "bg-yellow-100", text: "text-yellow-800" },
  loading: { bg: "bg-blue-100", text: "text-blue-800" },
  unknown: { bg: "bg-gray-100", text: "text-gray-800" },
  default: { bg: "bg-gray-100", text: "text-gray-800" },
};

export const edgeColors: Record<EdgeType | "default", string> = {
  Association: "#3498DB",
  Bind: "#2ECC71",
  Comparison: "#F39C12",
  Cotreatment: "#9B59B6",
  Drug_Interaction: "#E67E22",
  Negative_Correlation: "#C0392B",
  Positive_Correlation: "#27AE60",
  default: "#6C757D",
};

export const getNodeColor = (type: string | undefined): NodeColorConfig => {
  return nodeColors[type as NodeType] || nodeColors.default;
};

export const getNodeTailwindColor = (
  type: string | undefined
): TailwindColorConfig => {
  return nodeTailwindColors[type as NodeType] || nodeTailwindColors.default;
};

export const getEdgeColor = (type: string | undefined): string => {
  return edgeColors[type as EdgeType] || edgeColors.default;
};
