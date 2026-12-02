/**
 * Writes audit events both to the structured log stream (stdout) and to the
 * local SQLite audit table. Never accepts token values or wallet addresses;
 * callers must pass internal identifiers only.
 */
export function createAuditor(dependencies) {
    const { store, logger, now } = dependencies;
    return {
        record(event) {
            const entry = { ...event, ts: event.ts || now().toISOString() };
            try {
                store.insertAuditEvent(entry);
            }
            catch (error) {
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
                httpStatus: entry.httpStatus,
                mcpResult: entry.mcpResult,
                errorCode: entry.errorCode,
                durationMs: entry.durationMs
            });
        }
    };
}
