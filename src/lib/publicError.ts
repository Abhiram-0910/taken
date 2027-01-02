interface ErrorSignals {
  namesAndCodes: string[];
  messages: string[];
}

function collectErrorSignals(err: unknown): ErrorSignals {
  const namesAndCodes: string[] = [];
  const messages: string[] = [];
  const seen = new Set<unknown>();

  let current: unknown = err;
  let depth = 0;

  while (current !== null && current !== undefined && depth < 4 && !seen.has(current)) {
    seen.add(current);
    depth += 1;

    if (typeof current === "string") {
      messages.push(current);
      break;
    }

    if (typeof current === "object") {
      const record = current as Record<string, unknown>;
      if (typeof record.name === "string" && record.name.length > 0) {
        namesAndCodes.push(record.name);
      }
      if (typeof record.code === "string" && record.code.length > 0) {
        namesAndCodes.push(record.code);
      }
      if (typeof record.message === "string" && record.message.length > 0) {
        messages.push(record.message);
      }
      current = record.cause;
      continue;
    }

    break;
  }

  return { namesAndCodes, messages };
}

/**
 * Map internal/upstream errors to safe, non-leaking public error strings.
 * Never returns raw error messages, hostnames, headers, or credentials.
 */
export function publicError(err: unknown): string {
  const { namesAndCodes, messages } = collectErrorSignals(err);

  for (const signal of namesAndCodes) {
    const upper = signal.toUpperCase();
    if (upper === "ABORTERROR" || upper === "TIMEOUTERROR" || upper === "ETIMEDOUT") {
      return "Timeout";
    }
  }

  for (const msg of messages) {
    const lower = msg.toLowerCase();
    if (
      lower.includes("aborterror") ||
      lower.includes("timeout") ||
      lower.includes("timed out")
    ) {
      return "Timeout";
    }
  }

  for (const signal of namesAndCodes) {
    const upper = signal.toUpperCase();
    if (upper === "ENOTFOUND" || upper === "ECONNREFUSED" || upper === "ECONNRESET") {
      return "Network error";
    }
  }

  for (const msg of messages) {
    const lower = msg.toLowerCase();
    if (
      lower.includes("fetch failed") ||
      lower.includes("enotfound") ||
      lower.includes("econnrefused") ||
      lower.includes("econnreset")
    ) {
      return "Network error";
    }
  }

  return "Upstream error";
}
