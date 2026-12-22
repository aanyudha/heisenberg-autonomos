import type { MermaidStatus, Decision } from "../src/mermaid.js";
import type { Mt5Health } from "../src/health.js";
import type { WorkspaceState } from "./Workspace.js";

export type EventRow = {
  id: number;
  at: number;
  kind: string;
  body: { message?: string; action?: string; [key: string]: unknown };
};

export type MemoryRow = {
  id: string;
  category: string;
  source: string;
  status: string;
  title?: string;
  content: string;
  evidence?: string;
  updated?: number;
  quality?: string;
};

export type MarketView = {
  at: number;
  bid: number;
  ask: number;
  closes: number[];
  indicators?: {
    key: string;
    fast: number;
    slow: number;
    rsi: number;
    atr: number;
    regime?: string;
  }[];
};

export type PaperState = {
  balance?: number;
  equity?: number;
  streak?: number;
  peak?: number;
  day?: number;
  week?: number;
  lastBar?: number;
  position?: {
    side?: number;
    volume?: number;
    entry?: number;
    stop?: number;
    target?: number;
    opened?: number;
  } | null;
};

export type DemoAccount = Record<string, number>;

export type RiskConfig = {
  trade: number;
  day: number;
  week: number;
  draw: number;
  max: number;
  streak: number;
  rr: number;
};

export type AppState = {
  autonomy: ReturnType<import("../src/runtime.js").Runtime["panel"]>;
  clockRecovery: { status: string; retryAt?: number };
  mermaid: MermaidStatus;
  observedMermaid: Decision | null;
  workspace: WorkspaceState;
  ack: number;
  reliability?: ReturnType<typeof import("../src/incidents.js").reliability>;
  armed: boolean;
  control: string;
  mode: string;
  symbol: string;
  nextSymbol?: string;
  feed?: ReturnType<import("../src/feed.js").Feed["status"]>;
  mt5Health?: Mt5Health;
  brokerConnected?: boolean | null;
  terminalAvailable?: boolean | null;
  stateMs?: number;
  streamMs?: number;
  connected: boolean;
  // Browser only: this tab lost the application stream.
  offline?: boolean;
  ai: boolean;
  chat: boolean;
  events: EventRow[];
  market?: MarketView | null;
  realized: { dayPnl: number | null; weekPnl: number | null };
  paper?: PaperState | null;
  demo?: DemoAccount | null;
  health: {
    cpu: number;
    ram: number;
    diskGB: number;
    uptime: number;
  };
  risk: RiskConfig;
  stats: unknown;
  usage: unknown;
};

export type ConfigRow = {
  group: string;
  label: string;
  value: string;
  description: string;
  impact: string;
  defaultValue?: string;
  restartRequired: boolean;
  editing: string;
};

export type ConfigView = {
  generatedAt: number;
  note: string;
  rows: ConfigRow[];
};

export type ReportMetrics = {
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  breakEvenTrades: number;
  winRate: number | null;
  grossProfit: number | null;
  grossLoss: number | null;
  netProfit: number | null;
  averageProfit: number | null;
  averageLoss: number | null;
  maxDrawdown: number | null;
  profitFactor: number | null;
  expectancy: number | null;
  consecutiveWins: number | null;
  consecutiveLosses: number | null;
  totalCosts: number | null;
};

export type ReportSummary = {
  generatedAt: number;
  filters: { from: number; to: number; channel: string };
  metrics: ReportMetrics;
  daily: Record<string, { pnl: number; trades: number }>;
  byStrategy: Record<string, { trades: number; wins: number; net: number }>;
  trades: {
    id: number;
    at: number;
    pnl: number;
    reason: string;
    channel: string;
    strategy: string;
    symbol: string;
    costs: number | null;
  }[];
  decisions: { id: number; at: number; body: Record<string, unknown> }[];
};

export type Tone = "success" | "danger" | "warning" | "info" | "neutral";
