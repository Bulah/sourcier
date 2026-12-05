export interface SearchResult {
  url: string;
  title: string;
  snippet: string;
}

export interface SearchProvider {
  /** Results in rank order, best first. Throws when the search service fails. */
  search(query: string, signal: AbortSignal): Promise<SearchResult[]>;
}

const TIMEOUT_MS = 15_000;

/**
 * Client for a SearXNG instance. The instance must allow the JSON output
 * format (`search.formats` in its settings.yml): see `searxng/settings.yml`.
 */
export function createSearxngSearch(baseUrl: string, maxResults: number): SearchProvider {
  return {
    async search(query, signal) {
      const url = new URL("search", baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
      url.searchParams.set("q", query);
      url.searchParams.set("format", "json");

      let response: Response;
      try {
        response = await fetch(url, {
          headers: { accept: "application/json" },
          signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
        });
      } catch (error) {
        if (signal.aborted) throw error;
        throw new Error(
          `The search service at ${baseUrl} cannot be reached. Start it with \`docker compose up -d\`.`,
          { cause: error },
        );
      }
      if (response.status === 403) {
        throw new Error(
          "The search service refused the JSON format. Enable it under `search.formats` in its settings.yml.",
        );
      }
      if (!response.ok) throw new Error(`The search service answered HTTP ${response.status}.`);

      const body = (await response.json()) as { results?: unknown };
      const results: SearchResult[] = [];
      for (const item of Array.isArray(body.results) ? body.results : []) {
        if (typeof item !== "object" || item === null) continue;
        const { url: link, title, content } = item as Record<string, unknown>;
        if (typeof link !== "string" || !/^https?:\/\//i.test(link)) continue;
        results.push({
          url: link,
          title: typeof title === "string" && title.trim() ? title.trim() : link,
          snippet: typeof content === "string" ? content.trim() : "",
        });
        if (results.length >= maxResults) break;
      }
      return results;
    },
  };
}
