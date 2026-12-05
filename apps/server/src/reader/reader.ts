import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { extractHtml, extractPlainText } from "./extract.ts";

export interface PageRead {
  /** URL after redirects. */
  url: string;
  title: string;
  text: string;
  httpStatus: number;
}

/** A read that failed for a reason worth showing to the user as it is. */
export class ReadError extends Error {}

export interface PageReader {
  /** Throws `ReadError` when the page cannot be read. */
  read(url: string, signal: AbortSignal): Promise<PageRead>;
}

const TIMEOUT_MS = 20_000;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;

// Addresses a page read must never reach: the URLs come from search results
// and from the model, and this server sits inside the user's network.
const forbidden = new BlockList();
forbidden.addSubnet("0.0.0.0", 8, "ipv4");
forbidden.addSubnet("10.0.0.0", 8, "ipv4");
forbidden.addSubnet("100.64.0.0", 10, "ipv4");
forbidden.addSubnet("127.0.0.0", 8, "ipv4");
forbidden.addSubnet("169.254.0.0", 16, "ipv4");
forbidden.addSubnet("172.16.0.0", 12, "ipv4");
forbidden.addSubnet("192.168.0.0", 16, "ipv4");
forbidden.addSubnet("198.18.0.0", 15, "ipv4");
forbidden.addSubnet("224.0.0.0", 3, "ipv4");
forbidden.addAddress("::", "ipv6");
forbidden.addAddress("::1", "ipv6");
forbidden.addSubnet("fc00::", 7, "ipv6");
forbidden.addSubnet("fe80::", 10, "ipv6");
forbidden.addSubnet("ff00::", 8, "ipv6");

export function isForbiddenAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  // IPv4 addresses written as IPv6 (::ffff:10.0.0.1) are judged as IPv4.
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mapped) return forbidden.check(mapped[1]!, "ipv4");
  return forbidden.check(address, family === 4 ? "ipv4" : "ipv6");
}

/**
 * Refuses URLs that are not plain public web addresses. The name is resolved
 * here and again by `fetch`, so a hostile DNS server could still answer
 * differently the second time; this check stops the ordinary cases (a search
 * result or a redirect pointing at localhost or at the local network).
 */
export async function assertPublicUrl(input: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new ReadError("Not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ReadError(`Unsupported URL scheme "${url.protocol}"`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: string[];
  if (isIP(host)) {
    addresses = [host];
  } else {
    try {
      addresses = (await lookup(host, { all: true })).map((entry) => entry.address);
    } catch {
      throw new ReadError(`Host "${host}" cannot be resolved`);
    }
  }
  if (addresses.length === 0 || addresses.some(isForbiddenAddress)) {
    throw new ReadError("The address is not on the public internet");
  }
  return url;
}

async function readBody(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new ReadError("The page is larger than 5 MB");
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks);
  const charset = /charset=["']?([\w-]+)/i.exec(response.headers.get("content-type") ?? "")?.[1];
  try {
    return new TextDecoder(charset ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** Reads pages from the web. `maxChars` caps the text kept as the snapshot. */
export function createWebReader(maxChars: number): PageReader {
  return {
    async read(input, outerSignal) {
      const signal = AbortSignal.any([outerSignal, AbortSignal.timeout(TIMEOUT_MS)]);
      let url = await assertPublicUrl(input);
      let response: Response;
      for (let hop = 0; ; hop += 1) {
        try {
          response = await fetch(url, {
            redirect: "manual",
            signal,
            headers: {
              "user-agent": "Mozilla/5.0 (compatible; Sourcier/0.1; local research tool)",
              accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1",
              "accept-language": "en,fr;q=0.8",
            },
          });
        } catch (error) {
          if (outerSignal.aborted) throw error;
          throw new ReadError(signal.aborted ? "Timed out after 20 s" : "Connection failed");
        }
        const location = response.headers.get("location");
        if (response.status < 300 || response.status >= 400 || !location) break;
        if (hop >= MAX_REDIRECTS) throw new ReadError("Too many redirects");
        // Every hop is checked: a public page may redirect to a private address.
        url = await assertPublicUrl(new URL(location, url).toString());
      }

      if (!response.ok) {
        throw new ReadError(`HTTP ${response.status} ${response.statusText}`.trim());
      }
      const type = (response.headers.get("content-type") ?? "").toLowerCase();
      const isHtml = type.includes("html") || type === "";
      if (!isHtml && !type.startsWith("text/plain")) {
        throw new ReadError(`Unsupported content type "${type.split(";")[0]}"`);
      }

      const body = await readBody(response);
      const extracted = isHtml ? extractHtml(body) : extractPlainText(body);
      if (extracted.text.length === 0) throw new ReadError("No readable text on the page");
      return {
        url: url.toString(),
        title: extracted.title,
        text: extracted.text.slice(0, maxChars),
        httpStatus: response.status,
      };
    },
  };
}
