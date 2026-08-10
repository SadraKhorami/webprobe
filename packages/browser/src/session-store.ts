import type { BrowserContext } from "playwright";
export type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
export interface BrowserSessionStore {
  get(clientId: string, name: string): Promise<StorageState | undefined>;
  set(
    clientId: string,
    name: string,
    state: StorageState,
    ttlSeconds: number,
  ): Promise<void>;
}
export class MemoryBrowserSessionStore implements BrowserSessionStore {
  private readonly sessions = new Map<
    string,
    { state: StorageState; expires: number }
  >();
  async get(clientId: string, name: string): Promise<StorageState | undefined> {
    const item = this.sessions.get(`${clientId}:${name}`);
    if (!item || item.expires < Date.now()) return undefined;
    return item.state;
  }
  async set(
    clientId: string,
    name: string,
    state: StorageState,
    ttlSeconds: number,
  ): Promise<void> {
    this.sessions.set(`${clientId}:${name}`, {
      state,
      expires: Date.now() + ttlSeconds * 1000,
    });
  }
}
