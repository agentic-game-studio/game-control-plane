import path from "node:path";

// Relative WORKSPACE_DIR values are resolved from the API package.
export const workspaceDir = path.resolve(__dirname, "../../api", process.env.WORKSPACE_DIR || "../../workspace");
