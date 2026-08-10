import { Agent, fetch as undiciFetch } from "undici";
import type { LookupAddress, LookupAllOptions } from "node:dns";
import type { UrlPolicy } from "./url-policy.js";

export type FetchLike = (
  input: string | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface SafeFetch {
  fetch: FetchLike;
  close(): Promise<void>;
}

export function createSafeFetch(policy: UrlPolicy): SafeFetch {
  let cursor = 0;
  const dispatcher = new Agent({
    connect: {
      lookup(hostname, _options, callback) {
        void policy.resolveHostname(hostname).then(
          (addresses) => {
            if (
              typeof _options === "object" &&
              (_options as LookupAllOptions).all
            ) {
              const allCallback = callback as unknown as (
                error: NodeJS.ErrnoException | null,
                addresses: LookupAddress[],
              ) => void;
              allCallback(
                null,
                addresses.map(({ address, family }) => ({ address, family })),
              );
              return;
            }
            const selected = addresses[cursor++ % addresses.length]!;
            const oneCallback = callback as unknown as (
              error: NodeJS.ErrnoException | null,
              address: string,
              family: number,
            ) => void;
            oneCallback(null, selected.address, selected.family);
          },
          (error: NodeJS.ErrnoException) => {
            const oneCallback = callback as unknown as (
              error: NodeJS.ErrnoException | null,
              address: string,
              family: number,
            ) => void;
            oneCallback(error, "", 4);
          },
        );
      },
    },
  });

  return {
    async fetch(input, init) {
      const url = input instanceof URL ? input : new URL(input);
      await policy.assertAllowed(url.toString());
      return (await undiciFetch(url, {
        ...(init as Parameters<typeof undiciFetch>[1]),
        redirect: "manual",
        dispatcher,
      })) as unknown as Response;
    },
    async close() {
      await dispatcher.close();
    },
  };
}
