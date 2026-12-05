import { describe, expect, it } from "vitest";
import { IR_VERSION } from "./version";

describe("scaffold", () => {
  it("exposes an IR schema version", () => {
    expect(IR_VERSION).toBeGreaterThanOrEqual(1);
  });
});
