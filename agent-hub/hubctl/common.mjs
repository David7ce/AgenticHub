// Paths shared by the hubctl commands. State (logs, private notes) lives in the panel.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const STATE_DIR = process.env.AGENT_HUB_STATE ? resolve(process.env.AGENT_HUB_STATE) : join(ROOT, "..", "workspaces-panel");
export const INDEX_PATH = process.env.AGENT_HUB_INDEX ? resolve(process.env.AGENT_HUB_INDEX) : join(STATE_DIR, "logs", "index.db");
