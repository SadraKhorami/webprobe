import { describe, expect, it } from "vitest";
import { canTransition } from "./state-machine.js";
describe("run state transitions", () => {
  it("permits the worker lifecycle and rejects terminal transitions", () => {
    expect(canTransition("queued", "assigned")).toBe(true);
    expect(canTransition("running", "completed")).toBe(true);
    expect(canTransition("completed", "running")).toBe(false);
  });
});
