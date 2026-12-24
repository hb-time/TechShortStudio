import { describe, expect, it } from "vitest";
import pkg from "../package.json";
import { APP_VERSION } from "../src/version";
import { APP_VERSION as STUDIO_APP_VERSION } from "../studio/src/version";

describe("version consistency", () => {
  it("exposes one version source for package, engine and Studio UI", () => {
    expect(pkg.version).toBe("3.0.0");
    expect(APP_VERSION).toBe(pkg.version);
    expect(STUDIO_APP_VERSION).toBe(pkg.version);
  });
});
