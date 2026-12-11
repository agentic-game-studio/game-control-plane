import type { AgentRole } from "./agent.js";
import type { SessionState, SessionConfig } from "./session.js";
import type { GateResult, GateStatus, ReviewMode } from "./gate.js";
import type { WorkflowStage } from "./tickets.js";
import type { DocumentCategory, DocumentEntry, DocumentDetail, CategoryMeta, GraphData } from "./document.js";
import type { Project } from "./dashboard.js";
import type { Ticket, TicketStatus } from "./tickets.js";
import type { GameAsset } from "./assets.js";
import type { SettingsConfig } from "./settings.js";
import type { ChatSession, ChatMessage, ContextUsage } from "./chat.js";
import type { GameBuild } from "./builds.js";
import type { AutonomousRunMetrics } from "./metrics.js";
import type { SkillName } from "./skill.js";
import type { GateMode, LifecyclePhase } from "./pipeline.js";

/** WebSocket event types for real-time frontend updates */
export type WSEvent =
  | { type: "booth:attempt" }
  | { type: "agent:spawned"; agentId: string; agent: AgentRole; sessionId: string; projectId?: string | null }
  | { type: "agent:completed"; agentId: string; output: string; sessionId: string }
  | { type: "agent:failed"; agentId: string; error: string; sessionId: string }
  | { type: "gate:verdict"; result: GateResult; sessionId: string }
  | { type: "skill:phase:complete"; skillId: string; phase: number; output: string; sessionId: string }
  | { type: "checkpoint:saved"; checkpointId: string; sessionId: string }
  | { type: "session:status"; sessionId: string; status: string }
  | { type: "log:entry"; sessionId: string; level: string; message: string; timestamp: string; agent?: string }
  | { type: "document:created"; documentId: string; category: DocumentCategory; title: string }
  | { type: "document:updated"; documentId: string; category: DocumentCategory; title: string }
  | { type: "documents:bulk-updated"; count: number }
  | { type: "project:created"; project: Project }
  | { type: "project:updated"; project: Project }
  | { type: "project:deleted"; projectId: string }
  | { type: "ticket:created"; ticket: Ticket; projectId?: string | null }
  | { type: "ticket:updated"; ticket: Ticket; projectId?: string | null }
  | { type: "ticket:deleted"; ticketId: string; projectId?: string | null }
  | { type: "ticket:moved"; ticket: Ticket; fromColumn: string; toColumn: string; projectId?: string | null }
  | { type: "ticket:verified"; ticketId: string; projectId?: string | null; verdict: string; passed: boolean; verifier: AgentRole }
  | { type: "ticket:deadletter"; ticketId: string; projectId?: string | null; reason: string; attempts: number }
  | { type: "asset:created"; asset: GameAsset; projectId?: string | null }
  | { type: "asset:updated"; asset: GameAsset; projectId?: string | null }
  | { type: "asset:deleted"; assetId: string; projectId?: string | null }
  | { type: "asset:generated"; asset: GameAsset; projectId?: string | null }
  | { type: "settings:updated"; settings: SettingsConfig }
  | { type: "team:started"; teamId: string; sessionId: string }
  | { type: "team:completed"; teamId: string; sessionId: string; output: string }
  | { type: "chat:message"; sessionId: string; message: ChatMessage }
  | { type: "chat:progress"; sessionId: string; progressMsgId: string; progress: number; content: string; thinking?: string }
  | { type: "agent:loop:detected"; sessionId: string; toolName: string; iterations: number; message: string }
  | { type: "chat:session:created"; session: ChatSession }
  | { type: "chat:session:updated"; sessionId: string; session: { id: string; role?: string; progress?: number; status?: string } }
  | { type: "chat:persona:switched"; sessionId: string; persona: AgentRole }
  | { type: "chat:session:deleted"; sessionId: string }
  | { type: "chat:context"; sessionId: string; contextUsage: ContextUsage }
  | { type: "chat:context-pressure"; sessionId: string; fillPercent: number }
  | { type: "chat:session:compacted"; oldSessionId: string; newSession: ChatSession }
  | { type: "workflow:stage"; sessionId: string; workflowId: string; stage: WorkflowStage; ticketId?: string; agentRole?: string }
  | { type: "workflow:complete"; sessionId: string; workflowId: string; success: boolean }
  | { type: "workflow:cleared"; sessionId: string; projectId: string }
  | { type: "quest:linked"; sessionId: string; ticketId: string; agentRole: string }
  | { type: "subagent:spawned"; agentRole: AgentRole; parentSessionId: string; ticketId: string; task: string }
  | { type: "subagent:completed"; agentRole: AgentRole; parentSessionId: string; ticketId: string; output: string }
  | { type: "subagent:failed"; agentRole: AgentRole; parentSessionId: string; ticketId: string; error: string }
  | { type: "error"; error: string; sessionId?: string }
  // Autonomous loop events
  | { type: "autonomous:started"; sessionId: string; projectId: string; gameType?: string }
  | { type: "autonomous:milestone"; sessionId: string; projectId: string; milestone: string; index: number; summary: string }
  | { type: "autonomous:iteration:started"; sessionId: string; ticketId: string; agentRole: string; title: string; iteration: number }
  | { type: "autonomous:iteration:completed"; sessionId: string; ticketId: string; agentRole: string; iteration: number; completedCount: number }
  | { type: "autonomous:iteration:failed"; sessionId: string; ticketId: string; agentRole: string; iteration: number; error: string }
  | { type: "autonomous:iteration:boot_check_failed"; sessionId: string; ticketId: string; iteration: number; errors: string[] }
  | { type: "autonomous:error"; sessionId: string; error: string }
  | { type: "autonomous:completed"; sessionId: string; completedCount: number; failedCount: number; totalIterations: number }
  | { type: "autonomous:stopped"; sessionId: string; completedCount: number; failedCount: number }
  // GDD ingestion
  | { type: "gdd:ingested"; sessionId: string; projectId: string; total: number; created: number; skipped: number; errors: number }
  // Builds
  | { type: "build:created"; build: GameBuild }
  | { type: "build:updated"; build: GameBuild }
  // Run metrics
  | { type: "autonomous:metrics"; sessionId: string; metrics: AutonomousRunMetrics }
  // Deep research events (MiroMind)
  | { type: "autonomous:research"; phase: "started" | "completed"; projectId: string; concept?: string; sections?: number }
  | { type: "research:completed"; projectId: string; concept?: string; sections: number }
  // Lifecycle pipeline events (Phase 0). Consumed by PlanMessage/ProgressSummary.
  | { type: "pipeline:started"; runId: string; sessionId: string; projectId?: string; skillName: SkillName; lifecyclePhase?: LifecyclePhase; gateMode: GateMode }
  | { type: "pipeline:phase:started"; runId: string; sessionId: string; phaseIndex: number; phaseName: string; createsTickets?: boolean }
  | { type: "pipeline:phase:completed"; runId: string; sessionId: string; phaseIndex: number; phaseName: string; agentResults?: { agent: AgentRole; ok: boolean; summary?: string }[] }
  | { type: "pipeline:gate:pending"; runId: string; sessionId: string; gateId: string; phaseIndex: number }
  | { type: "pipeline:gate:verdict"; runId: string; sessionId: string; gateId: string; verdict: string; passing: boolean; details?: string }
  | { type: "pipeline:completed"; runId: string; sessionId: string; finalPhaseIndex: number }
  | { type: "pipeline:error"; runId: string; sessionId: string; message: string; lastError?: string; failedPhaseIndex?: number }
  | { type: "pipeline:cancelled"; runId: string; sessionId: string; cancelledAt: string; atPhaseIndex: number };

/** API request/response types */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

// Sessions
export interface CreateSessionRequest {
  name: string;
  config?: SessionConfig;
}

export interface CreateSessionResponse {
  session: SessionState;
}

// Agents
export interface SpawnAgentRequest {
  sessionId: string;
  agent: AgentRole;
  context?: string;
  parentAgent?: AgentRole;
}

// Skills
export interface InvokeSkillRequest {
  sessionId: string;
  skillId: SkillName;
  args?: Record<string, string>;
  reviewMode?: ReviewMode;
}

// Teams
export interface RunTeamRequest {
  sessionId: string;
  teamId: string;
  input?: string;
  reviewMode?: ReviewMode;
}

// Gates
export interface RunGateRequest {
  sessionId: string;
  gateId: string;
  targetPhase?: string;
  reviewMode?: ReviewMode;
}

export interface GetGatesResponse {
  gates: GateStatus[];
}

// Documents
export interface ListDocumentsResponse {
  documents: DocumentEntry[];
  categories: CategoryMeta[];
}

export interface GetDocumentResponse {
  document: DocumentDetail;
}

export interface GetGraphResponse {
  graph: GraphData;
}
