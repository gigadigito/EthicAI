/**
 * Registers a tool with instrumentation around its handler:
 * - "tool_execution_requested" before running;
 * - "tool_execution_succeeded"/"tool_execution_failed" after (JSON-RPC-level
 *   failures never reach the handler and are logged by the route instead);
 * - daily usage counters updated with the outcome and duration.
 * A tool result with isError=true counts as a failure, not a success, even
 * though the HTTP status is 200.
 */
export function registerInstrumentedTool(server, ctx, name, definition, handler) {
    server.registerTool(name, definition, async (args) => {
        const startedAtMs = Date.now();
        const usageDate = ctx.now().toISOString().slice(0, 10);
        ctx.auditor.record({
            ts: ctx.now().toISOString(),
            requestId: ctx.scope.requestId,
            event: "tool_execution_requested",
            jsonrpcMethod: "tools/call",
            toolName: name,
            authKind: ctx.scope.authKind,
            credentialId: ctx.scope.credentialId,
            clientName: ctx.scope.clientName,
            clientVersion: ctx.scope.clientVersion,
            uaCategory: ctx.scope.classification.category,
            uaDeclared: ctx.scope.classification.declaredIdentity
        });
        let result;
        try {
            result = await handler(args);
        }
        catch (error) {
            const durationMs = Date.now() - startedAtMs;
            ctx.scope.toolOutcomeRecorded = true;
            ctx.store.recordToolOutcome({
                credentialId: ctx.scope.credentialId,
                usageDate,
                success: false,
                durationMs
            });
            ctx.auditor.record({
                ts: ctx.now().toISOString(),
                requestId: ctx.scope.requestId,
                event: "tool_execution_failed",
                jsonrpcMethod: "tools/call",
                toolName: name,
                authKind: ctx.scope.authKind,
                credentialId: ctx.scope.credentialId,
                uaCategory: ctx.scope.classification.category,
                mcpResult: "error",
                errorCode: "tool_exception",
                durationMs
            });
            return {
                content: [{ type: "text", text: "Unexpected tool error." }],
                isError: true
            };
        }
        const durationMs = Date.now() - startedAtMs;
        const success = result.isError !== true;
        ctx.scope.toolOutcomeRecorded = true;
        ctx.store.recordToolOutcome({
            credentialId: ctx.scope.credentialId,
            usageDate,
            success,
            durationMs
        });
        ctx.auditor.record({
            ts: ctx.now().toISOString(),
            requestId: ctx.scope.requestId,
            event: success ? "tool_execution_succeeded" : "tool_execution_failed",
            jsonrpcMethod: "tools/call",
            toolName: name,
            authKind: ctx.scope.authKind,
            credentialId: ctx.scope.credentialId,
            clientName: ctx.scope.clientName,
            clientVersion: ctx.scope.clientVersion,
            uaCategory: ctx.scope.classification.category,
            uaDeclared: ctx.scope.classification.declaredIdentity,
            mcpResult: success ? "ok" : "tool_error",
            durationMs
        });
        return result;
    });
}
