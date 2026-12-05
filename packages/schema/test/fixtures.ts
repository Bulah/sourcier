import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const fixturesDir = fileURLToPath(new URL("../../../fixtures/", import.meta.url));

export function readFixture(relativePath: string): unknown {
  return JSON.parse(readFileSync(fixturesDir + relativePath, "utf8"));
}

export function listRuns(folder: "valid" | "invalid"): string[] {
  return readdirSync(fixturesDir + folder)
    .filter((name) => name.endsWith(".run.json"))
    .sort();
}
