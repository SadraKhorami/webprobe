import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { WebProbeError } from "./errors.js";

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export interface ResolvedTarget {
  url: URL;
  addresses: ResolvedAddress[];
}

const PUBLIC_RANGES = new Set(["unicast"]);

function normalizeAddress(address: string): string {
  const parsed = ipaddr.parse(address);
  if (parsed.kind() === "ipv6") {
    const ipv6 = parsed as ipaddr.IPv6;
    if (ipv6.isIPv4MappedAddress()) return ipv6.toIPv4Address().toString();
  }
  return parsed.toString();
}

function isPublicAddress(address: string): boolean {
  try {
    return PUBLIC_RANGES.has(ipaddr.parse(normalizeAddress(address)).range());
  } catch {
    return false;
  }
}

export class UrlPolicy {
  constructor(private readonly allowPrivateNetworks: boolean) {}

  async assertAllowed(value: string): Promise<URL> {
    return (await this.resolveAllowed(value)).url;
  }

  async resolveAllowed(value: string): Promise<ResolvedTarget> {
    const url = this.parseUrl(value);
    return { url, addresses: await this.resolveHostname(url.hostname) };
  }

  async resolveHostname(hostname: string): Promise<ResolvedAddress[]> {
    if (hostname === "localhost" || hostname.endsWith(".localhost")) {
      if (this.allowPrivateNetworks)
        return [{ address: "127.0.0.1", family: 4 }];
      throw this.privateTargetError();
    }

    let addresses: ResolvedAddress[];
    try {
      if (isIP(hostname)) {
        const normalized = normalizeAddress(hostname);
        addresses = [
          { address: normalized, family: isIP(normalized) as 4 | 6 },
        ];
      } else {
        addresses = (await lookup(hostname, { all: true, verbatim: true })).map(
          ({ address, family }) => ({
            address: normalizeAddress(address),
            family: family as 4 | 6,
          }),
        );
      }
    } catch (error) {
      if (error instanceof WebProbeError) throw error;
      throw new WebProbeError(
        "UPSTREAM_NETWORK_ERROR",
        "Target hostname could not be resolved.",
        502,
        { hostname },
        { cause: error },
      );
    }

    const unique = [
      ...new Map(addresses.map((entry) => [entry.address, entry])).values(),
    ];
    if (unique.length === 0) {
      throw new WebProbeError(
        "UPSTREAM_NETWORK_ERROR",
        "Target hostname did not resolve to an address.",
        502,
        { hostname },
      );
    }
    if (
      !this.allowPrivateNetworks &&
      unique.some(({ address }) => !isPublicAddress(address))
    ) {
      throw this.privateTargetError();
    }
    return unique;
  }

  private parseUrl(value: string): URL {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new WebProbeError(
        "VALIDATION_ERROR",
        "Target URL is invalid.",
        400,
      );
    }
    if (!["http:", "https:"].includes(url.protocol)) {
      throw new WebProbeError(
        "TARGET_NOT_ALLOWED",
        "Only HTTP and HTTPS targets are supported.",
        400,
      );
    }
    if (url.username || url.password) {
      throw new WebProbeError(
        "TARGET_NOT_ALLOWED",
        "Credentials in target URLs are not allowed.",
        400,
      );
    }
    return url;
  }

  private privateTargetError(): WebProbeError {
    return new WebProbeError(
      "TARGET_NOT_ALLOWED",
      "Private, local, reserved, and non-unicast targets are disabled.",
      403,
    );
  }
}
