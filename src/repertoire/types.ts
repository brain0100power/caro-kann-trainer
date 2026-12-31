import type { EngineMoves } from './engine';

export type VariationId =
  | 'advance'
  | 'classical'
  | 'exchange'
  | 'panov'
  | 'fantasy'
  | 'two-knights'
  | 'sidelines';

export interface MoveNote {
  /** Exact SAN. */
  move: string;
  note: string;
}

/** Authored content for one position in which Black has to decide. */
export interface PositionSpec {
  /** Stable identifier. Learning data refers to it: never rename or reuse it. */
  id: string;
  /** SAN moves from the initial position. FENs are derived, never typed by hand. */
  after: string;
  /** Preferred repertoire move. */
  play: string;
  /** Other moves accepted as correct in training. */
  also?: MoveNote[];
  why: string;
  tactics?: string[];
  /** Sound or playable moves that this repertoire does not use. Not errors in chess terms. */
  outside?: MoveNote[];
  /** Moves that are objectively clearly worse. */
  mistakes?: MoveNote[];
  themes?: string[];
}

export interface VariationSpec {
  id: VariationId;
  name: string;
  eco: string;
  /** Moves that lead to the start of the variation. */
  start: string;
  summary: string;
  structure: string;
  blackPlans: string[];
  whitePlans: string[];
  positions: PositionSpec[];
  /** Additional move orders that reach positions defined elsewhere. */
  transpositions?: string[];
}

export interface RepertoireSpec {
  version: string;
  variations: VariationSpec[];
}

export interface GraphEdge {
  san: string;
  uci: string;
  to: string;
}

export interface GraphNode {
  key: string;
  fen: string;
  /** Shortest authored move order that reaches the position. */
  line: string[];
  variation: VariationId;
  /** Present when Black is to move. */
  decision?: PositionSpec;
  edges: GraphEdge[];
  /** Engine ratings of the legal Black moves without a comment. */
  engine?: EngineMoves;
}

export interface RepertoireGraph {
  version: string;
  rootKey: string;
  nodes: Map<string, GraphNode>;
  decisionsById: Map<string, GraphNode>;
  variations: VariationSpec[];
}
