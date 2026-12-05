import { describe, expect, it } from "vitest";
import { locateQuote } from "../src/agent/quote.ts";
import { normalizeUrl } from "../src/agent/url.ts";
import { extractHtml, extractPlainText } from "../src/reader/extract.ts";
import { ReadError, assertPublicUrl, isForbiddenAddress } from "../src/reader/reader.ts";
import { RunHub, RunRecorder } from "../src/recorder.ts";
import type { RunMessage } from "../src/recorder.ts";
import { Store } from "../src/store.ts";

describe("locateQuote", () => {
  const text =
    "Alpha beta.\n\nThe mill’s wheel — rebuilt in 1902 — turns again.  Gamma delta. Alpha beta.";

  it("finds an exact quote", () => {
    const start = text.indexOf("Gamma delta.");
    expect(locateQuote(text, "Gamma delta.")).toEqual({ start, end: start + 12 });
  });

  it("finds a quote typed with plain quotes, dashes and different spacing", () => {
    const range = locateQuote(text, "The mill's wheel - rebuilt in 1902 - turns\nagain.");
    expect(range).not.toBe("ambiguous");
    expect(range && range !== "ambiguous" && text.slice(range.start, range.end)).toBe(
      "The mill’s wheel — rebuilt in 1902 — turns again.",
    );
  });

  it("spans a paragraph break when the quote does", () => {
    const range = locateQuote(text, "Alpha beta. The mill");
    expect(range && range !== "ambiguous" && text.slice(range.start, range.end)).toBe(
      "Alpha beta.\n\nThe mill",
    );
  });

  it("reports a quote that occurs twice as ambiguous", () => {
    expect(locateQuote(text, "Alpha beta.")).toBe("ambiguous");
    expect(locateQuote(text, "alpha  beta")).toBeUndefined();
  });

  it("returns nothing for a paraphrase or an empty quote", () => {
    expect(locateQuote(text, "The wheel was rebuilt in 1902.")).toBeUndefined();
    expect(locateQuote(text, "")).toBeUndefined();
    expect(locateQuote(text, "   ")).toBeUndefined();
  });
});

describe("normalizeUrl", () => {
  it("drops fragments, tracking parameters, credentials and trailing slashes", () => {
    expect(normalizeUrl("https://Example.org/a/b/?utm_source=x&b=2&a=1#frag")).toBe(
      "https://example.org/a/b?a=1&b=2",
    );
    expect(normalizeUrl("http://user:pw@example.org/")).toBe("http://example.org/");
  });

  it("keeps parameters that identify the page", () => {
    expect(normalizeUrl("https://example.org/watch?v=abc")).toBe("https://example.org/watch?v=abc");
  });

  it("rejects what is not a web address", () => {
    expect(normalizeUrl("ftp://example.org/x")).toBeUndefined();
    expect(normalizeUrl("javascript:alert(1)")).toBeUndefined();
    expect(normalizeUrl("not a url")).toBeUndefined();
  });
});

describe("reading pages", () => {
  it("refuses addresses that are not on the public internet", () => {
    for (const address of [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.1",
      "192.168.1.10",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fe80::1",
      "fd00::1",
      "::ffff:192.168.0.1",
      "not-an-ip",
    ]) {
      expect(isForbiddenAddress(address), address).toBe(true);
    }
    for (const address of ["93.184.216.34", "8.8.8.8", "2606:2800:220:1::1"]) {
      expect(isForbiddenAddress(address), address).toBe(false);
    }
  });

  it("refuses private, loopback and non-web URLs before any request is made", async () => {
    for (const url of [
      "http://127.0.0.1:8080/",
      "http://[::1]/",
      "http://192.168.0.1/admin",
      "http://localhost:8787/api/runs",
      "file:///etc/passwd",
      "nonsense",
    ]) {
      await expect(assertPublicUrl(url), url).rejects.toBeInstanceOf(ReadError);
    }
    await expect(assertPublicUrl("https://93.184.216.34/page")).resolves.toBeInstanceOf(URL);
  });

  it("keeps the main text of an HTML page, with paragraphs apart and chrome removed", () => {
    const filler = "The estuary narrows here and the tide runs fast between the banks. ".repeat(6);
    const html = `<!doctype html><html><head><title>Mill history</title>
      <style>p { color: red }</style><script>track()</script></head>
      <body><nav><a href="/">Home</a> <a href="/shop">Shop</a></nav>
      <article><h1>The mill</h1>
      <p>Built in <b>1687</b> for a grain merchant. ${filler}</p>
      <p>Second paragraph.<br>After a line break. ${filler}</p></article>
      <footer>Cookie settings</footer></body></html>`;
    const { title, text } = extractHtml(html);
    expect(title).toBe("Mill history");
    expect(text).toContain("Built in 1687 for a grain merchant.");
    expect(text).toMatch(/banks\.\n\nSecond paragraph\.\nAfter a line break\./);
    expect(text).not.toContain("track()");
    expect(text).not.toContain("color: red");
    expect(text).not.toContain("Shop");
    expect(extractHtml(html).text).toBe(text);
  });

  it("falls back to the whole body for a page with no article", () => {
    const { text } = extractHtml(
      "<html><body><div>Short note.</div><div>Second.</div></body></html>",
    );
    expect(text).toBe("Short note.\n\nSecond.");
  });

  it("keeps plain text as it is", () => {
    expect(extractPlainText("line one\r\nline two\r\n").text).toBe("line one\nline two");
  });
});

describe("store and recorder", () => {
  const setup = () => {
    const store = new Store(":memory:");
    const hub = new RunHub();
    store.createRun({
      run_id: "run_a",
      question: "Q?",
      provider: "test",
      model: "m",
      created_at: "2026-12-05T10:00:00.000Z",
    });
    return { store, hub, recorder: new RunRecorder("run_a", store, hub) };
  };
  const started = { question_id: "qst_1", question: "Q?", provider: "test", model: "m" };

  it("numbers events from 0 without gaps and stores them in order", () => {
    const { store, recorder } = setup();
    recorder.emit("run.started", started);
    recorder.emit("query.issued", { query_id: "q_1", text: "x" });
    recorder.emit("run.completed", { status: "ok" });
    expect(store.events("run_a").map((e) => [e.seq, e.type])).toEqual([
      [0, "run.started"],
      [1, "query.issued"],
      [2, "run.completed"],
    ]);
    expect(store.events("run_a", 0).map((e) => e.seq)).toEqual([1, 2]);
  });

  it("refuses an event that does not match the schema, and stores nothing", () => {
    const { store, recorder } = setup();
    expect(() => recorder.emit("query.issued", { query_id: "wrong", text: "x" })).toThrow();
    expect(store.events("run_a")).toEqual([]);
  });

  it("cannot overwrite an event: the log is append-only", () => {
    const { store, recorder } = setup();
    const event = recorder.emit("run.started", started);
    expect(() => store.appendEvent(event)).toThrow();
  });

  it("publishes an event to subscribers only once it is stored", () => {
    const { store, hub, recorder } = setup();
    const seen: Array<[string, number]> = [];
    const unsubscribe = hub.subscribe("run_a", (message: RunMessage) => {
      if (message.kind === "event") seen.push([message.event.type, store.events("run_a").length]);
    });
    recorder.emit("run.started", started);
    unsubscribe();
    recorder.emit("run.completed", { status: "ok" });
    expect(seen).toEqual([["run.started", 1]]);
  });

  it("continues the numbering of an existing run", () => {
    const { store, hub, recorder } = setup();
    recorder.emit("run.started", started);
    new RunRecorder("run_a", store, hub).emit("run.completed", { status: "aborted" });
    expect(store.events("run_a").map((e) => e.seq)).toEqual([0, 1]);
  });

  it("lists runs with their status, most recent first", () => {
    const { store, recorder } = setup();
    store.createRun({
      run_id: "run_b",
      question: "Later?",
      provider: "test",
      model: "m",
      created_at: "2026-12-05T11:00:00.000Z",
    });
    recorder.emit("run.started", started);
    recorder.emit("run.completed", { status: "error", error: "boom" });
    expect(store.listRuns().map((r) => [r.run_id, r.status])).toEqual([
      ["run_b", "running"],
      ["run_a", "error"],
    ]);
    expect(store.unfinishedRunIds()).toEqual(["run_b"]);
    expect(store.runFile("run_missing")).toBeUndefined();
  });
});
