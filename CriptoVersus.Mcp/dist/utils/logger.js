const CONTROL_CHARS = /[\u0000-\u001F\u007F]/g;
// Keys that must never reach the logs, regardless of call-site mistakes.
const SENSITIVE_KEY_PATTERN = /^(authorization|bearer|token|session_token|sessiontoken|api[-_]?key|apikey|secret|password|signature|cookie|private|seed)/i;
const MAX_TEXT_LENGTH = 200;
export function sanitizeText(value, maxLength = MAX_TEXT_LENGTH) {
    if (typeof value !== "string") {
        return "";
    }
    return value.replace(CONTROL_CHARS, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}
export function sanitizeUserAgent(value) {
    return sanitizeText(value, MAX_TEXT_LENGTH);
}
function sanitizeFields(fields) {
    const output = {};
    for (const [key, value] of Object.entries(fields)) {
        if (SENSITIVE_KEY_PATTERN.test(key)) {
            output[key] = "[redacted]";
            continue;
        }
        if (typeof value === "string") {
            output[key] = sanitizeText(value);
        }
        else if (value instanceof Error) {
            output[key] = sanitizeText(value.message);
        }
        else if (value === null || value === undefined || typeof value === "number" || typeof value === "boolean") {
            output[key] = value;
        }
        else {
            output[key] = sanitizeText(JSON.stringify(value), 2000);
        }
    }
    return output;
}
function defaultSink(line) {
    // Structured, single-line JSON on stdout so `docker logs` captures everything.
    console.log(line);
}
export function createLogger(options = {}) {
    const sink = options.sink ?? defaultSink;
    const now = options.now ?? (() => new Date());
    const build = (boundFields) => ({
        log(event, fields = {}) {
            const entry = {
                ts: now().toISOString(),
                event,
                ...sanitizeFields({ ...boundFields, ...fields })
            };
            try {
                sink(JSON.stringify(entry));
            }
            catch {
                // Logging must never break request handling.
            }
        },
        error(event, fields = {}) {
            build(boundFields).log(event, { level: "error", ...fields });
        },
        child(extraFields) {
            return build({ ...boundFields, ...extraFields });
        }
    });
    return build({});
}
