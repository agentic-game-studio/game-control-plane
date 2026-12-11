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
}

export interface FactoryPublication {
  url: string;
  qrDataUrl: string;
}
