/**
 * Offline sanity checks for the GCE deployment scripts.
 * No network, no VM. Spawns check.sh and asserts it exits 0.
 */
import { spawnSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));
const checkSh = resolve(__dirname, "check.sh");

describe("deploy/gce/check.sh", () => {
  it("exits 0 (all offline checks pass)", () => {
    const result = spawnSync("bash", [checkSh], {
      encoding: "utf8",
      timeout: 30_000,
    });
    if (result.status !== 0) {
      // Print output so CI shows what failed
      console.error(result.stdout);
      console.error(result.stderr);
    }
    expect(result.status).toBe(0);
  });
});
