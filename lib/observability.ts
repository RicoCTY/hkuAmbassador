import crypto from "node:crypto";

export type LogLevel = "info" | "warn" | "error";

export function requestIdFrom(request?: Request): string {
  const incoming = request?.headers.get("x-request-id")?.trim() || request?.headers.get("x-vercel-id")?.trim();
  return incoming || crypto.randomUUID();
}

/**
 * Scrubs common PII (emails, HK/international phone numbers, HKID-like tokens, student IDs)
 * before persisting visitor questions into analytics or FAQ candidate queues.
 */
export function scrubPii(input: string): string {
  return input
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/(?:\+?852[\s-]?)?\b[235689]\d{3}[\s-]?\d{4}\b/g, "[phone]")
    .replace(/\b[A-Z]{1,2}\d{6}\(?[0-9A]\)?\b/g, "[id]")
    .replace(/\b303\d{7}\b/g, "[uid]")
    .trim();
}

export function logEvent(level: LogLevel, event: string, fields: Record<string, unknown> = {}) {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...fields,
  };
  const line = JSON.stringify(payload);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}
