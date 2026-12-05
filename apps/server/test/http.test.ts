import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { buildGraph, loadRun } from "@sourcier/schema";
import type { RunEvent } from "@sourcier/schema";
import { DEFAULT_LIMITS } from "../src/agent/run.ts";
import { createDemoWorld } from "../src/demo/world.ts";
import { createHttpServer } from "../src/http/server.ts";
import { RunHub } from "../src/recorder.ts";
import { RunManager } from "../src/runs.ts";
import { Store } from "../src/store.ts";
import { referenceRun } from "./helpers.ts";

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

async function start(delayMs = 0, store = new Store(":memory:")) {
  const hub = new RunHub();
  const world = createDemoWorld(referenceRun(), delayMs);
  const runs = new RunManager({
    store,
    hub,
    adapter: world.adapter,
    search: world.search,
    reader: world.reader,
    limits: { ...DEFAULT_LIMITS, maxTurns: 40 },
  });
  const server = createHttpServer({ store, hub, runs, provider: "demo", model: "scripted replay" });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  closers.push(async () => {
    await runs.shutdown();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
  const ask = async (question = "When was the mill built?") => {
    const response = await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question }),
    });
    return { response, body: (await response.json()) as { run_id: string; error?: string } };
  };
  return { base, store, runs, ask };
}

/** Reads a whole SSE stream and returns its messages as [event name, id, data]. */
async function readStream(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, { headers });
  const text = await response.text();
  const messages = text
    .split("\n\n")
    .filter((block) => block.trim() !== "" && !block.startsWith(":"))
    .map((block) => {
      const field = (name: string) =>
        block
          .split("\n")
          .find((line) => line.startsWith(`${name}: `))
          ?.slice(name.length + 2);
      return { name: field("event") ?? "message", id: field("id"), data: field("data") ?? "" };
    });
  return { response, messages };
}

describe("HTTP API", () => {
  it("reports which provider and model are configured", async () => {
    const { base } = await start();
    const health = await (await fetch(`${base}/api/health`)).json();
    expect(health).toEqual({ ok: true, provider: "demo", model: "scripted replay" });
  });

  it("runs a question, streams it live, and exports a file that replays to the same graph", async () => {
    const { base, ask } = await start(5);
    const { response, body } = await ask();
    expect(response.status).toBe(201);
    expect(body.run_id).toMatch(/^run_/);

    // Connected while the run is in flight: the stream ends by itself.
    const live = await readStream(`${base}/api/runs/${body.run_id}/events`);
    expect(live.response.headers.get("content-type")).toContain("text/event-stream");
    const events = live.messages
      .filter((m) => m.name === "message")
      .map((m) => JSON.parse(m.data) as RunEvent);
    expect(events.map((e) => e.seq)).toEqual(events.map((_, index) => index));
    expect(live.messages.filter((m) => m.name === "message").map((m) => m.id)).toEqual(
      events.map((e) => String(e.seq)),
    );
    expect(events.at(-1)?.type).toBe("run.completed");
    expect(live.messages.at(-1)?.name).toBe("end");

    // A snapshot always arrives before the event that refers to it.
    const order = live.messages.map((m) =>
      m.name === "snapshot"
        ? `snapshot:${(JSON.parse(m.data) as { id: string }).id}`
        : m.name === "message"
          ? (JSON.parse(m.data) as RunEvent).type
          : m.name,
    );
    for (const event of events.filter((e) => e.type === "source.opened")) {
      const id = (event.payload as { snapshot_id: string }).snapshot_id;
      expect(order.indexOf(`snapshot:${id}`)).toBeGreaterThanOrEqual(0);
      expect(order.indexOf(`snapshot:${id}`)).toBeLessThan(
        live.messages.findIndex((m) => m.id === String(event.seq)),
      );
    }

    const exported = await fetch(`${base}/api/runs/${body.run_id}/export`);
    expect(exported.headers.get("content-disposition")).toContain(`${body.run_id}.run.json`);
    const file = loadRun(await exported.json());
    expect(file.ok).toBe(true);
    if (!file.ok) return;
    expect(file.run.events).toEqual(events);
    const graph = buildGraph(file.run.events);
    expect(graph.status).toBe("ok");
    expect(graph.nodes.filter((n) => n.kind === "claim")).toHaveLength(5);
    expect(graph.nodes.filter((n) => n.kind === "passage")).toHaveLength(4);
  });

  it("replays a finished run to a late subscriber, and resumes after Last-Event-ID", async () => {
    const { base, ask, runs } = await start();
    const { body } = await ask();
    await runs.settled(body.run_id);

    const all = await readStream(`${base}/api/runs/${body.run_id}/events`);
    const total = all.messages.filter((m) => m.name === "message").length;
    expect(total).toBeGreaterThan(30);

    const resumed = await readStream(`${base}/api/runs/${body.run_id}/events`, {
      "last-event-id": String(total - 3),
    });
    expect(resumed.messages.filter((m) => m.name === "message").map((m) => m.id)).toEqual([
      String(total - 2),
      String(total - 1),
    ]);
    expect(resumed.messages.at(-1)?.name).toBe("end");
  });

  it("lists runs and aborts one in flight", async () => {
    const { base, ask, runs } = await start(200);
    const { body } = await ask("A slow question?");
    const aborted = await fetch(`${base}/api/runs/${body.run_id}/abort`, { method: "POST" });
    expect(await aborted.json()).toEqual({ aborted: true });
    await runs.settled(body.run_id);

    const list = (await (await fetch(`${base}/api/runs`)).json()) as {
      runs: { run_id: string; question: string; status: string }[];
    };
    expect(list.runs).toMatchObject([
      { run_id: body.run_id, question: "A slow question?", status: "aborted" },
    ]);
    const again = await fetch(`${base}/api/runs/${body.run_id}/abort`, { method: "POST" });
    expect(await again.json()).toEqual({ aborted: false });
  });

  it("rejects bad requests", async () => {
    const { base, ask } = await start();
    expect((await ask("   ")).response.status).toBe(400);
    expect((await ask("x".repeat(2001))).response.status).toBe(400);
    const form = await fetch(`${base}/api/runs`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ question: "Sent as a simple cross-site request?" }),
    });
    expect(form.status).toBe(415);
    expect((await fetch(`${base}/api/runs/run_nope/events`)).status).toBe(404);
    expect((await fetch(`${base}/api/runs/run_nope/export`)).status).toBe(404);
    expect((await fetch(`${base}/api/nothing`)).status).toBe(404);
  });

  it("answers only pages served from this machine", async () => {
    const { base } = await start();
    const post = (headers: Record<string, string>) =>
      fetch(`${base}/api/runs`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ question: "Who is asking?" }),
      });
    expect((await post({ origin: "https://evil.example" })).status).toBe(403);
    expect((await post({ origin: "http://localhost:5173" })).status).toBe(201);
    // A hostile DNS name that resolves to 127.0.0.1 still shows up in Host.
    // (fetch does not let a caller set Host, hence the plain HTTP request.)
    const status = await new Promise<number | undefined>((resolve, reject) => {
      request(`${base}/api/health`, { headers: { host: "evil.example" } }, (response) => {
        response.resume();
        resolve(response.statusCode);
      })
        .on("error", reject)
        .end();
    });
    expect(status).toBe(403);
  });

  it("closes the log of a run that a restart cut off", async () => {
    const store = new Store(":memory:");
    store.createRun({
      run_id: "run_cut",
      question: "Interrupted?",
      provider: "demo",
      model: "m",
      created_at: "2026-12-05T10:00:00.000Z",
    });
    store.appendEvent({
      v: 1,
      run_id: "run_cut",
      seq: 0,
      ts: "2026-12-05T10:00:00.000Z",
      type: "run.started",
      payload: { question_id: "qst_1", question: "Interrupted?", provider: "demo", model: "m" },
    });
    const { base } = await start(0, store);
    const file = loadRun(await (await fetch(`${base}/api/runs/run_cut/export`)).json());
    expect(file.ok).toBe(true);
    if (file.ok) {
      expect(file.run.events.at(-1)).toMatchObject({
        seq: 1,
        type: "run.completed",
        payload: { status: "aborted" },
      });
    }
  });
});
