/** An attempt records the observed Godot result and the edit applied before the next run. */
export interface FactoryAttempt {
  report: {
    passed: boolean;
    attempt: number;
    failureType?: string;
    telemetrySummary: string;
    failedAtCoords?: { x: number; y: number };
    offendingPlatformIds?: string[];
    /** File path relative to the run manifest. */
    screenshotUrl?: string;
    failureCaptureStep?: number;
  };
  patch?: {
    op: "replace";
    path: string;
    before: number;
    value: number;
    description: string;
  };
}

export interface FactoryRunResult {
  projectId: string;
  runId: string;
  passed: boolean;
  /** Absolute directory containing the editable project.godot on the API host. */
  projectPath: string;
  attempts: FactoryAttempt[];
  publication?: FactoryPublication;
  /** Repaired view at the failed attempt's physics step and camera position. */
  repairFrames?: Record<string, string>;
  failureFrames?: Record<string, string>;
}

export interface FactoryPublication {
  url: string;
  qrDataUrl: string;
}

export interface BoothState {
  phase: "idle" | "building" | "publishing" | "ready" | "failed";
  demo: boolean;
  attempts: FactoryAttempt[];
  /** Repaired view at the failed attempt's physics step and camera position. */
  repairFrames?: Record<string, string>;
  failureFrames: Record<string, string>;
  requestId?: string;
  pendingRunId?: string;
  active: (FactoryPublication & { runId: string; requestId?: string }) | null;
  error?: string;
}
