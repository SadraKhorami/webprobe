import { mkdir, stat, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ArtifactReference } from "@webprobe/contracts";
import { createArtifactId, WebProbeError } from "@webprobe/core";

export interface ArtifactStore {
  put(
    runId: string,
    type: ArtifactReference["type"],
    extension: string,
    content: Uint8Array,
    mimeType: string,
  ): Promise<ArtifactReference>;
  path(runId: string, name: string): Promise<string>;
}
export class FileArtifactStore implements ArtifactStore {
  private readonly root: string;
  constructor(
    root: string,
    private readonly retentionMs = 7 * 86_400_000,
  ) {
    this.root = resolve(root);
  }
  async path(runId: string, name: string): Promise<string> {
    const directory = join(this.root, safeSegment(runId));
    await mkdir(directory, { recursive: true });
    return join(directory, safeSegment(name));
  }
  async put(
    runId: string,
    type: ArtifactReference["type"],
    extension: string,
    content: Uint8Array,
    mimeType: string,
  ): Promise<ArtifactReference> {
    const id = createArtifactId();
    const output = await this.path(runId, `${id}.${safeSegment(extension)}`);
    try {
      await writeFile(output, content, { flag: "wx" });
      const info = await stat(output);
      return {
        id,
        type,
        path: output,
        mime_type: mimeType,
        size: info.size,
        expires_at: new Date(Date.now() + this.retentionMs).toISOString(),
      };
    } catch (error) {
      throw new WebProbeError(
        "ARTIFACT_ERROR",
        "Artifact storage failed.",
        500,
        { type },
        { cause: error },
      );
    }
  }
}
function safeSegment(value: string): string {
  if (!/^[a-zA-Z0-9_.-]+$/.test(value))
    throw new WebProbeError("ARTIFACT_ERROR", "Unsafe artifact path segment.");
  return value;
}
