export type RunState =
  | "queued"
  | "assigned"
  | "running"
  | "completed"
  | "failed"
  | "cancelled"
  | "expired";
const transitions: Record<RunState, readonly RunState[]> = {
  queued: ["assigned", "cancelled", "expired"],
  assigned: ["running", "queued", "failed"],
  running: ["completed", "failed", "queued"],
  completed: [],
  failed: [],
  cancelled: [],
  expired: [],
};
export function canTransition(from: RunState, to: RunState): boolean {
  return transitions[from].includes(to);
}
export function assertTransition(from: RunState, to: RunState): void {
  if (!canTransition(from, to))
    throw new WebProbeError(
      "INTERNAL_ERROR",
      `Invalid run transition: ${from} -> ${to}`,
    );
}
import { WebProbeError } from "./errors.js";
