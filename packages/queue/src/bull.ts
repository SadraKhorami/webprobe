import { Queue, QueueEvents, type ConnectionOptions } from "bullmq";
import type {
  BrowserJobData,
  BrowserJobResult,
  BrowserQueuePort,
} from "./types.js";
import { BROWSER_QUEUE } from "./types.js";

export function connectionFromUrl(url: string): ConnectionOptions {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 6379),
    ...(parsed.password ? { password: parsed.password } : {}),
    ...(parsed.username ? { username: parsed.username } : {}),
    ...(parsed.protocol === "rediss:" ? { tls: {} } : {}),
  };
}
export class BullBrowserQueue implements BrowserQueuePort {
  private readonly queue: Queue<BrowserJobData, BrowserJobResult>;
  private readonly events: QueueEvents;
  constructor(connection: ConnectionOptions) {
    this.queue = new Queue(BROWSER_QUEUE, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 500 },
        removeOnComplete: { age: 86_400 },
        removeOnFail: { age: 604_800 },
      },
    });
    this.events = new QueueEvents(BROWSER_QUEUE, { connection });
  }
  async enqueue(data: BrowserJobData): Promise<void> {
    await this.queue.add("browser-run", data, { jobId: data.jobId });
  }
  async wait(jobId: string, timeoutMs: number): Promise<BrowserJobResult> {
    const job = await this.queue.getJob(jobId);
    if (!job) throw new Error(`Queue job ${jobId} not found.`);
    return job.waitUntilFinished(this.events, timeoutMs);
  }
  async getResult(jobId: string): Promise<BrowserJobResult | undefined> {
    const job = await this.queue.getJob(jobId);
    return job?.returnvalue ?? undefined;
  }
  async close(): Promise<void> {
    await Promise.all([this.events.close(), this.queue.close()]);
  }
}
