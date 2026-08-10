import type {
  BrowserJobData,
  BrowserJobResult,
  BrowserQueuePort,
} from "./types.js";
export class MemoryBrowserQueue implements BrowserQueuePort {
  readonly jobs: BrowserJobData[] = [];
  readonly results = new Map<string, BrowserJobResult>();
  handler?: (data: BrowserJobData) => Promise<BrowserJobResult>;
  async enqueue(data: BrowserJobData): Promise<void> {
    this.jobs.push(data);
  }
  async wait(jobId: string): Promise<BrowserJobResult> {
    const existing = this.results.get(jobId);
    if (existing) return existing;
    const data = this.jobs.find((job) => job.jobId === jobId);
    if (!data || !this.handler)
      throw new Error(`No in-memory handler for ${jobId}.`);
    const result = await this.handler(data);
    this.results.set(jobId, result);
    return result;
  }
  async getResult(jobId: string): Promise<BrowserJobResult | undefined> {
    return this.results.get(jobId);
  }
  async close(): Promise<void> {}
}
