const CONTROL_CHARS = /[\u0000-\u001F\u007F]/g;

// Keys that must never reach the logs, regardless of call-site mistakes.
const SENSITIVE_KEY_PATTERN =
  /^(authorization|bearer|token|session_token|sessiontoken|api[-_]?key|apikey|secret|password|signature|cookie|private|seed)/i;

const MAX_TEXT_LENGTH = 200;

export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogFields = Record<string, unknown>;

export type LogSink = (line: string) => void;

export type Logger = {
  log: (event: string, fields?: LogFields) => void;
  error: (event: string, fields?: LogFields) => void;
  child: (boundFields: LogFields) => Logger;
};

export function sanitizeText(value: unknown, maxLength = MAX_TEXT_LENGTH): string {
  if (typeof value !== "string") {
    return "";
  }

  return value.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export function sanitizeUserAgent(value: unknown): string {
  return sanitizeText(value, MAX_TEXT_LENGTH);
}

function sanitizeFields(fields: LogFields): LogFields {
  const output: LogFields = {};

  for (const [key, value] of Object.entries(fields)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = "[redacted]";
      continue;
    }

    if (typeof value === "string") {
      output[key] = sanitizeText(value);
    } else if (value instanceof Error) {
      output[key] = sanitizeText(value.message);
    } else if (value === null || value === undefined || typeof value === "number" || typeof value === "boolean") {
      output[key] = value;
    } else {
      output[key] = sanitizeText(JSON.stringify(value), 2000);
    }
  }

  return output;
}

function defaultSink(line: string): void {
  // Structured, single-line JSON on stdout so `docker logs` captures everything.
  console.log(line);
}

export function createLogger(options: { sink?: LogSink; now?: () => Date } = {}): Logger {
  const sink = options.sink ?? defaultSink;
  const now = options.now ?? (() => new Date());

  const build = (boundFields: LogFields): Logger => ({
    log(event: string, fields: LogFields = {}): void {
      const entry = {
        ts: now().toISOString(),
        event,
        ...sanitizeFields({ ...boundFields, ...fields })
      };

      try {
        sink(JSON.stringify(entry));
      } catch {
        // Logging must never break request handling.
      }
    },
    error(event: string, fields: LogFields = {}): void {
      build(boundFields).log(event, { level: "error", ...fields });
    },
    child(extraFields: LogFields): Logger {
      return build({ ...boundFields, ...extraFields });
    }
  });

  return build({});
}
