// Validates run files from the command line:
//   pnpm validate fixtures/valid/reference.run.json [more files…]
import { readFileSync } from "node:fs";
import { loadRun } from "./run.ts";

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("Usage: pnpm validate <run.json> [more files…]");
  process.exit(2);
}

let failed = false;
for (const file of files) {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    failed = true;
    console.error(`✗ ${file}\n    ${error instanceof Error ? error.message : String(error)}`);
    continue;
  }
  const result = loadRun(json);
  if (result.ok) {
    console.log(`✓ ${file} (${result.run.events.length} events)`);
  } else {
    failed = true;
    console.error(`✗ ${file}`);
    for (const error of result.errors) {
      const where = error.seq === undefined ? "" : ` (seq ${error.seq})`;
      console.error(`    ${error.code}${where}: ${error.message}`);
    }
  }
}
process.exit(failed ? 1 : 0);
