import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isKnownEvent, kindOfId, loadRun, parseRun, validateRun } from "../src/index.ts";
import type { RunErrorCode, RunFile } from "../src/index.ts";
import { listRuns, readFixture } from "./fixtures.ts";

function parsed(relativePath: string): RunFile {
  const result = parseRun(readFixture(relativePath));
  if (!result.ok) throw new Error(`${relativePath}: ${JSON.stringify(result.errors)}`);
  return result.run;
}

describe("valid fixtures", () => {
  it.each(listRuns("valid"))("%s parses and satisfies every invariant", (name) => {
    expect(validateRun(parsed(`valid/${name}`))).toEqual([]);
  });

  it("the reference run has the shape the brief asks for", () => {
    const run = parsed("valid/reference.run.json");
    const count = (type: string) => run.events.filter((event) => event.type === type).length;
    expect(count("run.started")).toBe(1);
    expect(count("query.issued")).toBe(3);
    expect(count("source.listed")).toBe(5);
    expect(count("source.opened")).toBe(3);
    expect(count("source.failed")).toBe(1);
    expect(count("passage.retained")).toBe(4);
    expect(count("claim.emitted")).toBe(5);
    expect(run.events.at(-1)?.type).toBe("run.completed");

    const links = run.events.flatMap((event) =>
      isKnownEvent(event) && event.type === "link.created" ? [event.payload] : [],
    );
    expect(links.filter((link) => link.relation === "contradicts")).toHaveLength(1);
    // In v1 the model declares its own citations; nothing is verified.
    for (const link of links) {
      expect(link.origin).toBe(link.relation === "derived_from" ? "pipeline" : "model");
    }
    const cited = new Set(links.filter((l) => l.relation !== "derived_from").map((l) => l.to));
    const claims = run.events.flatMap((event) =>
      isKnownEvent(event) && event.type === "claim.emitted" ? [event.payload.claim_id] : [],
    );
    expect(claims.filter((id) => !cited.has(id))).toHaveLength(1);
  });

  it("snapshot hashes are the sha256 of the snapshot text", () => {
    for (const name of listRuns("valid")) {
      for (const snapshot of Object.values(parsed(`valid/${name}`).snapshots)) {
        const hash = createHash("sha256").update(snapshot.text, "utf8").digest("hex");
        expect(snapshot.content_hash).toBe(hash);
      }
    }
  });

  it("an event of unknown type is kept in the log and ignored (invariant 6)", () => {
    const run = parsed("valid/unknown-event-type.run.json");
    const unknown = run.events.filter((event) => !isKnownEvent(event));
    expect(unknown.map((event) => event.type)).toEqual(["model.note"]);
    expect(validateRun(run)).toEqual([]);
  });
});

describe("invalid fixtures", () => {
  const manifest = readFixture("invalid/manifest.json") as Record<
    string,
    { expect: RunErrorCode[]; about: string }
  >;

  it("every invalid run is listed in the manifest, and only those", () => {
    expect(Object.keys(manifest).sort()).toEqual(listRuns("invalid"));
  });

  it.each(Object.entries(manifest))("%s is rejected", (name, { expect: expected }) => {
    const errors = validateRun(parsed(`invalid/${name}`));
    expect(errors.map((error) => error.code)).toEqual(expected);
    expect(loadRun(readFixture(`invalid/${name}`)).ok).toBe(false);
  });
});

describe("validateRun, beyond the fixtures", () => {
  const base = () => structuredClone(parsed("valid/minimal.run.json"));
  const codes = (run: RunFile) => validateRun(run).map((error) => error.code);
  const payloadOf = (run: RunFile, type: string) =>
    run.events.find((event) => event.type === type)?.payload as Record<string, unknown>;

  it("rejects an empty log", () => {
    expect(codes({ ...base(), events: [] })).toEqual(["run.started_not_first"]);
  });

  it("rejects an event from another run", () => {
    const run = base();
    run.events[2]!.run_id = "run_other";
    expect(codes(run)).toEqual(["run.id_mismatch"]);
  });

  it("rejects an identifier introduced twice", () => {
    const run = base();
    payloadOf(run, "claim.emitted").claim_id = "p_1";
    expect(codes(run)).toContain("id.duplicate");
  });

  it("rejects a link between kinds its relation cannot join", () => {
    const run = base();
    const link = run.events.find(
      (event) => isKnownEvent(event) && event.type === "link.created" && event.payload.to === "c_1",
    );
    (link!.payload as Record<string, unknown>).from = "src_1";
    expect(codes(run)).toEqual(["link.invalid_endpoints"]);
  });

  it("rejects a source opened without its snapshot", () => {
    const run = base();
    run.snapshots = {};
    expect(codes(run)).toEqual(["snapshot.missing"]);
  });

  it("rejects a snapshot whose text no longer matches source.opened", () => {
    const run = base();
    payloadOf(run, "source.opened").char_count = 3;
    expect(codes(run)).toEqual(["snapshot.mismatch"]);
  });

  it("rejects a passage that runs past the end of its snapshot", () => {
    const run = base();
    payloadOf(run, "passage.retained").end = 10_000;
    expect(codes(run)).toEqual(["passage.range_invalid"]);
  });
});

describe("parseRun", () => {
  it("rejects a document that is not a run file", () => {
    const result = parseRun({ format: "something-else", v: 1, events: [], snapshots: {} });
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors[0]).toMatchObject({ code: "file.malformed", path: "format" });
  });

  it("rejects a known event with a malformed payload, and says where", () => {
    const json = readFixture("valid/minimal.run.json") as { events: { payload: object }[] };
    json.events[1]!.payload = { query_id: "q_1" };
    const result = parseRun(json);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.map((e) => e.path)).toEqual(["events.1.payload.text"]);
  });

  it("rejects an identifier with the wrong prefix", () => {
    const json = readFixture("valid/minimal.run.json") as { events: { payload: object }[] };
    json.events[1]!.payload = { query_id: "query-1", text: "x" };
    expect(parseRun(json).ok).toBe(false);
  });
});

describe("kindOfId", () => {
  it("reads the kind from the prefix", () => {
    expect(kindOfId("qst_1")).toBe("question");
    expect(kindOfId("q_1")).toBe("query");
    expect(kindOfId("snap_1")).toBe("snapshot");
    expect(kindOfId("src_1")).toBe("source");
    expect(kindOfId("nope")).toBeUndefined();
  });
});
