import type { RunRequest, RunResult } from "@webprobe/contracts";
export const BROWSER_QUEUE = "webprobe-browser-runs";
export interface BrowserJobData {
  jobId: string;
  requestId: string;
  clientId: string;
  request: RunRequest;
  enqueuedAt: number;
}
export interface BrowserJobResult {
  result: RunResult;
}
export interface BrowserQueuePort {
  enqueue(data: BrowserJobData): Promise<void>;
  wait(jobId: string, timeoutMs: number): Promise<BrowserJobResult>;
  getResult(jobId: string): Promise<BrowserJobResult | undefined>;
  close(): Promise<void>;
}
