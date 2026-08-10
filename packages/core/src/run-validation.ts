import {
  PLATFORM_LIMITS,
  requiresBrowser,
  type RunRequest,
} from "@webprobe/contracts";
import { WebProbeError } from "./errors.js";

export function validateRunSemantics(request: RunRequest): void {
  if (request.body !== undefined && request.form !== undefined)
    throw new WebProbeError(
      "VALIDATION_ERROR",
      "Use either body or form, not both.",
      400,
    );
  if (
    (request.body !== undefined || request.form !== undefined) &&
    (!request.method || request.method === "GET")
  )
    throw new WebProbeError(
      "VALIDATION_ERROR",
      "A request body requires POST, PUT, PATCH, or DELETE.",
      400,
    );
  if (request.webhook && request.mode !== "async")
    throw new WebProbeError(
      "VALIDATION_ERROR",
      "Webhooks require async mode.",
      400,
    );
  if (request.crawl && requiresBrowser(request))
    throw new WebProbeError(
      "VALIDATION_ERROR",
      "Crawler runs cannot combine browser-only capabilities in V1.",
      400,
    );
  if (request.browser === false && requiresBrowser(request))
    throw new WebProbeError(
      "VALIDATION_ERROR",
      "The selected capabilities require browser execution, but browser is false.",
      400,
    );
  const viewport =
    typeof request.browser === "object"
      ? request.browser.profile?.viewport
      : undefined;
  if (
    viewport &&
    viewport.width * viewport.height > PLATFORM_LIMITS.maxScreenshotPixels
  )
    throw new WebProbeError(
      "VALIDATION_ERROR",
      `Viewport exceeds ${PLATFORM_LIMITS.maxScreenshotPixels} pixels.`,
      400,
    );
}
