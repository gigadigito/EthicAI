import crypto from "node:crypto";

import type { AuditEventInput, DatabaseStore } from "../db/database.js";
import type { Logger } from "../utils/logger.js";

export type AuditRecord = AuditEventInput;

export type Auditor = {
  record: (event: AuditRecord) => void;
};

/**
 * Internal, non-reversible wallet reference for audit records. The full
 * wallet address is never logged; only this truncated hash is stored.
 */
export function walletRef(walletAddress: string): string {
  return `wallet:${crypto.createHash("sha256").update(walletAddress).digest("hex").slice(0, 12)}`;
}

/**
 * Writes audit events both to the structured log stream (stdout) and to the
 * local SQLite audit table. Never accepts token values or wallet addresses;
 * callers must pass internal identifiers only.
 */
export function createAuditor(dependencies: {
  store: DatabaseStore;
  logger: Logger;
  now: () => Date;
}): Auditor {
  const { store, logger, now } = dependencies;

  return {
    record(event: AuditRecord): void {
      const entry: AuditRecord = { ...event, ts: event.ts || now().toISOString() };

      try {
        store.insertAuditEvent(entry);
      } catch (error) {
        logger.log("audit_persist_failed", {
          event: entry.event,
          requestId: entry.requestId,
          reason: error instanceof Error ? error.message : "unknown"
        });
      }

      logger.log(entry.event, {
        requestId: entry.requestId,
        httpMethod: entry.httpMethod,
        endpoint: entry.endpoint,
        jsonrpcMethod: entry.jsonrpcMethod,
        toolName: entry.toolName,
        authKind: entry.authKind,
        credentialId: entry.credentialId,
        clientName: entry.clientName,
        clientVersion: entry.clientVersion,
        uaCategory: entry.uaCategory,
        uaDeclared: entry.uaDeclared,
        ipHash: entry.ipHash,
        httpStatus: entry.httpStatus,
        mcpResult: entry.mcpResult,
        errorCode: entry.errorCode,
        durationMs: entry.durationMs
      });
    }
  };
}
