import Anthropic from "@anthropic-ai/sdk";
import type { Conversation, LlmAdapter, StopReason, ToolSpec, Turn, TurnInput } from "./adapter.ts";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface AnthropicOptions {
  model: string;
  effort: Effort;
  /** Injected in tests. By default the SDK resolves credentials from the environment. */
  client?: Anthropic;
}

/** Enables `fallbacks`: on a safety decline the API re-runs the request on another model. */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
/** Streaming avoids HTTP timeouts, so the model gets room to finish a turn. */
const MAX_TOKENS = 64_000;
/** A dropped connection or an unparseable tool input: the turn is asked for again. */
const MAX_TURN_RETRIES = 2;

function stopReason(
  message: Anthropic.Beta.Messages.BetaMessage,
  hasToolCalls: boolean,
): StopReason {
  if (message.stop_reason === "refusal") return "refusal";
  if (message.stop_reason === "max_tokens") return "max_tokens";
  return hasToolCalls ? "tool_calls" : "end";
}

class AnthropicConversation implements Conversation {
  private readonly messages: Anthropic.Beta.Messages.BetaMessageParam[] = [];
  private readonly client: Anthropic;
  private readonly options: AnthropicOptions;
  private readonly system: string;
  private readonly tools: Anthropic.Beta.Messages.BetaTool[];

  constructor(client: Anthropic, options: AnthropicOptions, system: string, tools: ToolSpec[]) {
    this.client = client;
    this.options = options;
    this.system = system;
    this.tools = tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: tool.inputSchema as Anthropic.Beta.Messages.BetaTool["input_schema"],
      // Tool inputs stream as they are written. The API no longer validates
      // them, so the agent loop checks every input against its schema.
      eager_input_streaming: true,
    }));
  }

  async send(input: TurnInput, signal: AbortSignal): Promise<Turn> {
    if (input.kind === "user") {
      this.messages.push({ role: "user", content: input.text });
    } else {
      const content: Anthropic.Beta.Messages.BetaContentBlockParam[] = input.results.map(
        (result) => ({
          type: "tool_result",
          tool_use_id: result.callId,
          content: result.content,
          ...(result.isError ? { is_error: true } : {}),
        }),
      );
      if (input.note) content.push({ type: "text", text: input.note });
      this.messages.push({ role: "user", content });
    }

    const message = await this.request(signal);
    // The whole content goes back into the history, reasoning blocks included.
    this.messages.push({ role: "assistant", content: message.content });

    const toolCalls = message.content.flatMap((block) =>
      block.type === "tool_use" ? [{ id: block.id, name: block.name, input: block.input }] : [],
    );
    const text = message.content
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("");
    const usage = message.usage;
    const turn: Turn = {
      text,
      toolCalls,
      stop: stopReason(message, toolCalls.length > 0),
      usage: {
        input_tokens:
          usage.input_tokens +
          (usage.cache_read_input_tokens ?? 0) +
          (usage.cache_creation_input_tokens ?? 0),
        output_tokens: usage.output_tokens,
      },
      model: message.model,
    };
    if (message.stop_reason === "refusal") {
      const details = message.stop_details;
      turn.detail = details?.explanation ?? details?.category ?? "The request was declined.";
    }
    return turn;
  }

  private async request(signal: AbortSignal): Promise<Anthropic.Beta.Messages.BetaMessage> {
    for (let attempt = 0; ; attempt += 1) {
      const stream = this.client.beta.messages.stream(
        {
          model: this.options.model,
          max_tokens: MAX_TOKENS,
          betas: [FALLBACK_BETA],
          fallbacks: "default",
          output_config: { effort: this.options.effort },
          // The system prompt and tools never change within a run, and each
          // request extends the previous one: cache the whole prefix.
          cache_control: { type: "ephemeral" },
          system: this.system,
          tools: this.tools,
          messages: this.messages,
        },
        { signal },
      );
      try {
        return await stream.finalMessage();
      } catch (error) {
        // API errors (bad request, authentication, rate limit after the SDK's
        // own retries) are final. Anything else is a broken stream.
        if (error instanceof Anthropic.APIError || signal.aborted || attempt >= MAX_TURN_RETRIES) {
          throw error;
        }
      }
    }
  }
}

/** The one place in Sourcier that knows about Anthropic. */
export function createAnthropicAdapter(options: AnthropicOptions): LlmAdapter {
  let client = options.client;
  return {
    provider: "anthropic",
    model: options.model,
    start({ system, tools }) {
      // Created on first use, so that a missing credential fails the run with
      // a clear message instead of preventing the server from starting.
      client ??= new Anthropic();
      return new AnthropicConversation(client, options, system, tools);
    },
  };
}

/** Turns a provider error into a sentence fit for `run.completed.error`. */
export function describeAnthropicError(error: unknown): string | undefined {
  if (error instanceof Anthropic.AuthenticationError) {
    return "Anthropic rejected the credentials. Set ANTHROPIC_API_KEY in .env, or run `ant auth login`.";
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return `Anthropic denied access to model "${String(error.message)}".`;
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Anthropic rate limit reached. Try again in a moment.";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "Could not reach the Anthropic API.";
  }
  if (error instanceof Anthropic.APIError) {
    return `Anthropic API error ${error.status ?? ""}: ${error.message}`.trim();
  }
  if (error instanceof Anthropic.AnthropicError) {
    // Raised by the client itself, e.g. when no credential can be found.
    return `${error.message} Set ANTHROPIC_API_KEY in .env, or run \`ant auth login\`.`;
  }
  return undefined;
}
