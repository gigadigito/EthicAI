import crypto from "node:crypto";

import type { AuditEventInput, DatabaseStore } from "../db/database.js";
import type { ClientClassification, ClientFamily, ClientRole } from "./botClassifier.js";
import type { Logger } from "../utils/logger.js";

export type AuditRecord = AuditEventInput & {
  cacheHit?: boolean;
  clientFamily?: ClientFamily;
  clientRole?: ClientRole;
};

export function clientAuditFields(classification: ClientClassification) {
  return {
    uaCategory: classification.category,
    uaDeclared: classification.declaredIdentity,
    clientFamily: classification.clientFamily,
    clientRole: classification.clientRole
  };
}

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
  onRecord?: (event: AuditRecord) => void;
  credentialRedaction?: { tokenPrefix: string; adminToken: string };
}): Auditor {
  const { store, logger, now, credentialRedaction } = dependencies;

  const prefix = (credentialRedaction?.tokenPrefix ?? "cv_mcp_").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const generatedCredential = new RegExp(`(?:${prefix}|cv_session_)[0-9a-f]{48}`, "gi");
  const redact = (value: string | undefined): string | undefined => {
    const adminToken = credentialRedaction?.adminToken;
    const clean = adminToken ? value?.replaceAll(adminToken, "[redacted]") : value;
    return clean?.replace(generatedCredential, "[redacted]");
  };

  return {
    record(event: AuditRecord): void {
      const entry: AuditRecord = {
        ...event,
        ts: event.ts || now().toISOString(),
        requestId: redact(event.requestId) ?? "",
        endpoint: redact(event.endpoint),
        jsonrpcMethod: redact(event.jsonrpcMethod),
        toolName: redact(event.toolName),
        clientName: redact(event.clientName),
        clientVersion: redact(event.clientVersion),
        uaDeclared: redact(event.uaDeclared)
      };

      try {
        store.insertAuditEvent(entry);
      } catch (error) {
        logger.log("audit_persist_failed", {
          auditEvent: entry.event,
          requestId: entry.requestId,
          reason: error instanceof Error ? error.name : "unknown"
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
        clientFamily: entry.clientFamily,
        clientRole: entry.clientRole,
        uaDeclared: entry.uaDeclared,
        ipHash: entry.ipHash,
        httpStatus: entry.httpStatus,
        mcpResult: entry.mcpResult,
        errorCode: entry.errorCode,
        cacheHit: entry.cacheHit,
        durationMs: entry.durationMs
      });

      dependencies.onRecord?.(entry);
    }
  };
}
