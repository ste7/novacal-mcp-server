import { jsonText } from "./api";
import type { JsonValue } from "./types";

type ToolResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: { result: JsonValue };
  isError?: boolean;
};

/** Successful tool result: JSON text content plus a structured mirror. */
export function okResult(data: JsonValue): ToolResult {
  return {
    content: [{ type: "text", text: jsonText(data) }],
    structuredContent: { result: data },
  };
}

/** Failed tool result: an `isError` envelope carrying a human-readable message. */
export function failedResult(error: unknown): ToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: describeError(error) }],
  };
}

/**
 * Turn a thrown value into an actionable message for the model.
 *
 * The API client currently throws `Error`s of the form
 * `NovaCal API request failed (401): {..raw json..}`. Rather than surface that
 * raw JSON dump, extract the HTTP status and map it to a short hint. (Once the
 * client grows a typed error class in task 2, this can read `error.status`
 * directly.)
 */
function describeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);

  const statusMatch = raw.match(/\((\d{3})\)/);
  const status = statusMatch ? Number(statusMatch[1]) : undefined;

  const hint = status ? statusHint(status) : undefined;
  if (hint) {
    return `${status} — ${hint}`;
  }

  return raw || "Unknown error calling the NovaCal API.";
}

function statusHint(status: number): string | undefined {
  switch (status) {
    case 401:
    case 403:
      return "NovaCal API key is invalid or revoked. Re-authorize at /authorize.";
    case 404:
      return "The requested NovaCal resource was not found. Check the ID and try again.";
    case 422:
      return "NovaCal rejected the request as invalid. Check the arguments and try again.";
    case 429:
      return "Rate limited by the NovaCal API. Wait a moment before retrying.";
    default:
      if (status >= 500) {
        return "The NovaCal API is temporarily unavailable. Try again shortly.";
      }
      return undefined;
  }
}
