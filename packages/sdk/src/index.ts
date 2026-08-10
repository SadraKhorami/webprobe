import type {
  AsyncJobResponse,
  JobStatusResponse,
  RunRequest,
  RunResult,
} from "@webprobe/contracts";
export type {
  AsyncJobResponse,
  JobStatusResponse,
  RunRequest,
  RunResult,
} from "@webprobe/contracts";

export interface WebProbeOptions {
  apiKey: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}
export class WebProbeApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = "WebProbeApiError";
  }
}
export class WebProbe {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  constructor(private readonly options: WebProbeOptions) {
    this.baseUrl = (options.baseUrl ?? "http://127.0.0.1:3100").replace(
      /\/$/,
      "",
    );
    this.fetchImpl = options.fetch ?? fetch;
  }
  async run(
    request: RunRequest,
    options?: { idempotencyKey?: string },
  ): Promise<RunResult | AsyncJobResponse> {
    return this.call("/v1/run", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(options?.idempotencyKey
          ? { "idempotency-key": options.idempotencyKey }
          : {}),
      },
      body: JSON.stringify(request),
    });
  }
  async job(id: string): Promise<JobStatusResponse> {
    return this.call(`/v1/jobs/${encodeURIComponent(id)}`);
  }
  async wait(
    id: string,
    options: { intervalMs?: number; timeoutMs?: number } = {},
  ): Promise<JobStatusResponse> {
    const deadline = Date.now() + (options.timeoutMs ?? 60_000);
    for (;;) {
      const job = await this.job(id);
      if (["completed", "failed", "cancelled", "expired"].includes(job.status))
        return job;
      if (Date.now() >= deadline)
        throw new Error(`Timed out waiting for ${id}.`);
      await new Promise((resolve) =>
        setTimeout(resolve, options.intervalMs ?? 500),
      );
    }
  }
  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.options.apiKey}`,
        ...Object.fromEntries(new Headers(init?.headers).entries()),
      },
    });
    const body = (await response.json()) as {
      error?: { code: string; message: string; request_id?: string };
    };
    if (!response.ok)
      throw new WebProbeApiError(
        response.status,
        body.error?.code ?? "UNKNOWN_ERROR",
        body.error?.message ?? response.statusText,
        body.error?.request_id,
      );
    return body as T;
  }
}
