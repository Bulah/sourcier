// The only contract between Sourcier and a language model provider.
// Nothing outside `src/llm/<provider>.ts` may import a provider SDK.

/** A tool the model may call. `inputSchema` is a JSON Schema object. */
export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  /** Parsed arguments, not yet validated: the caller checks them against the tool's schema. */
  input: unknown;
}

export interface ToolResult {
  callId: string;
  content: string;
  isError?: boolean;
}

export type StopReason =
  /** The model asked for tools to be run. */
  | "tool_calls"
  /** The model ended its turn without calling a tool. */
  | "end"
  /** The output limit cut the turn short: its tool calls must not be run. */
  | "max_tokens"
  /** The provider or the model declined the request. */
  | "refusal";

export interface Usage {
  input_tokens: number;
  output_tokens: number;
}

export interface Turn {
  text: string;
  toolCalls: ToolCall[];
  stop: StopReason;
  usage: Usage;
  /** Model that actually produced the turn, when the provider reports one. */
  model?: string;
  /** Human-readable detail for a `refusal`. */
  detail?: string;
}

export type TurnInput =
  | { kind: "user"; text: string }
  /** Results for every tool call of the previous turn, with an optional note for the model. */
  | { kind: "tool_results"; results: ToolResult[]; note?: string };

/**
 * One conversation with the model. The implementation keeps the history in the
 * provider's own format, since some of it (reasoning blocks, for instance) must
 * be sent back untouched and has no provider-neutral form.
 */
export interface Conversation {
  send(input: TurnInput, signal: AbortSignal): Promise<Turn>;
}

export interface LlmAdapter {
  /** Recorded in `run.started`, e.g. "anthropic". */
  readonly provider: string;
  readonly model: string;
  start(options: { system: string; tools: ToolSpec[] }): Conversation;
}
