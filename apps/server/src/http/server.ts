import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { validateRun } from "@sourcier/schema";
import type { RunHub, RunMessage } from "../recorder.ts";
import type { RunManager } from "../runs.ts";
import type { Store } from "../store.ts";

export interface HttpDeps {
  store: Store;
  hub: RunHub;
  runs: RunManager;
  provider: string;
  model: string;
  /** Built viewer to serve at `/`, if the directory exists. */
  staticDir?: string;
}

const MAX_QUESTION_CHARS = 2_000;
const MAX_BODY_BYTES = 16 * 1024;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".map": "application/json; charset=utf-8",
};

function hostname(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value.includes("://") ? value : `http://${value}`).hostname;
  } catch {
    return undefined;
  }
}

/**
 * This server spends the user's API credits and reads the web on request, so
 * it only answers a browser page that it served itself or that runs on this
 * machine. A `Host` that is not local means DNS rebinding; an `Origin` that is
 * not local means another website is calling.
 */
function isLocalRequest(request: IncomingMessage): boolean {
  const host = hostname(request.headers.host);
  if (!host || !LOCAL_HOSTS.has(host)) return false;
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  const originHost = hostname(origin);
  return originHost !== undefined && LOCAL_HOSTS.has(originHost);
}

function json(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).byteLength;
    if (size > MAX_BODY_BYTES) throw new Error("Body too large");
    chunks.push(chunk as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/**
 * Streams a run as Server-Sent Events: what is stored first, then what
 * arrives. Messages named `snapshot` carry the text of a page that was read;
 * unnamed messages carry one event of the log, with its `seq` as SSE id, so a
 * client that reconnects resumes where it stopped. `end` closes the stream.
 */
function streamRun(
  request: IncomingMessage,
  response: ServerResponse,
  deps: HttpDeps,
  runId: string,
) {
  const lastId = Number(request.headers["last-event-id"]);
  const afterSeq = Number.isInteger(lastId) ? lastId : -1;

  response.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });

  let closed = false;
  const send = (message: RunMessage) => {
    if (closed) return;
    if (message.kind === "snapshot") {
      const data = JSON.stringify({ id: message.id, snapshot: message.snapshot });
      response.write(`event: snapshot\ndata: ${data}\n\n`);
      return;
    }
    response.write(`id: ${message.event.seq}\ndata: ${JSON.stringify(message.event)}\n\n`);
    if (message.event.type === "run.completed") finish();
  };
  const finish = () => {
    if (closed) return;
    response.write("event: end\ndata: {}\n\n");
    closed = true;
    unsubscribe();
    clearInterval(heartbeat);
    response.end();
  };

  // Backlog and subscription happen in the same tick: nothing is missed or repeated.
  for (const [id, snapshot] of Object.entries(deps.store.snapshots(runId))) {
    send({ kind: "snapshot", id, snapshot });
  }
  let unsubscribe = () => {};
  const backlog = deps.store.events(runId, afterSeq);
  unsubscribe = deps.hub.subscribe(runId, send);
  const heartbeat = setInterval(() => response.write(": keep-alive\n\n"), 20_000);
  for (const event of backlog) send({ kind: "event", event });

  // A stored run that already ended, asked for again from its last event.
  if (!closed && !deps.runs.isActive(runId)) finish();

  request.on("close", () => {
    closed = true;
    unsubscribe();
    clearInterval(heartbeat);
  });
}

function serveStatic(response: ServerResponse, root: string, pathname: string): boolean {
  const relative = normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, "");
  const file = join(root, relative === "" ? "index.html" : relative);
  if (file !== root && !file.startsWith(root + sep)) return false;
  if (!existsSync(file) || !statSync(file).isFile()) return false;
  response.writeHead(200, {
    "content-type": MIME[extname(file)] ?? "application/octet-stream",
  });
  createReadStream(file).pipe(response);
  return true;
}

export function createHttpServer(deps: HttpDeps): Server {
  return createServer((request, response) => {
    void handle(request, response).catch((error: unknown) => {
      console.error(error);
      if (!response.headersSent) json(response, 500, { error: "Internal error" });
      else response.end();
    });
  });

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!isLocalRequest(request)) return json(response, 403, { error: "Local requests only" });

    const url = new URL(request.url ?? "/", "http://localhost");
    const path = url.pathname;
    const method = request.method ?? "GET";

    if (path === "/api/health" && method === "GET") {
      return json(response, 200, { ok: true, provider: deps.provider, model: deps.model });
    }

    if (path === "/api/runs" && method === "GET") {
      return json(response, 200, { runs: deps.store.listRuns() });
    }

    if (path === "/api/runs" && method === "POST") {
      // A JSON content type cannot be sent cross-site without a preflight.
      if (!(request.headers["content-type"] ?? "").startsWith("application/json")) {
        return json(response, 415, { error: "Send JSON" });
      }
      let body: unknown;
      try {
        body = await readJson(request);
      } catch {
        return json(response, 400, { error: "Invalid JSON body" });
      }
      const question =
        typeof body === "object" && body !== null && "question" in body
          ? String((body as { question: unknown }).question).trim()
          : "";
      if (question.length === 0 || question.length > MAX_QUESTION_CHARS) {
        return json(response, 400, {
          error: `A question of 1 to ${MAX_QUESTION_CHARS} characters is required`,
        });
      }
      return json(response, 201, { run_id: deps.runs.start(question) });
    }

    const match = /^\/api\/runs\/(run_[\w-]+)(?:\/(events|export|abort))?$/.exec(path);
    if (match) {
      const [, runId, action] = match as unknown as [string, string, string | undefined];
      if (!deps.store.hasRun(runId)) return json(response, 404, { error: "Unknown run" });

      if (action === "events" && method === "GET") {
        return streamRun(request, response, deps, runId);
      }
      if (action === "export" && method === "GET") {
        const file = deps.store.runFile(runId)!;
        const errors = validateRun(file);
        if (errors.length > 0) {
          // Should not happen: the recorder is the only writer. Refuse rather
          // than hand out a file other tools would reject.
          return json(response, 500, { error: "The stored run is not valid", errors });
        }
        response.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": `attachment; filename="${runId}.run.json"`,
          "cache-control": "no-store",
        });
        return void response.end(`${JSON.stringify(file, null, 2)}\n`);
      }
      if (action === "abort" && method === "POST") {
        return json(response, 200, { aborted: deps.runs.abort(runId) });
      }
      return json(response, 405, { error: "Method not allowed" });
    }

    if (path.startsWith("/api/")) return json(response, 404, { error: "Not found" });

    if (method === "GET" && deps.staticDir && existsSync(deps.staticDir)) {
      if (serveStatic(response, deps.staticDir, path)) return;
      if (serveStatic(response, deps.staticDir, "/index.html")) return;
    }
    json(response, 404, { error: "Not found" });
  }
}
