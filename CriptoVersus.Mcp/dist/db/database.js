import fs from "node:fs";
import path from "node:path";
import BetterSqlite3 from "better-sqlite3";
import { migrationStatements } from "./migrations.js";
export class DatabaseStore {
    db;
    constructor(config) {
        const dbPath = path.resolve(config.tokenDbPath);
        fs.mkdirSync(path.dirname(dbPath), { recursive: true });
        cleanupSqliteSidecars(dbPath);
        this.db = new BetterSqlite3(dbPath);
        for (const statement of migrationStatements) {
            this.db.exec(statement);
        }
    }
    createChallenge(input) {
        this.db
            .prepare(`
          INSERT INTO auth_challenges (
            wallet_address,
            nonce,
            message,
            expires_at,
            used_at,
            created_at
          ) VALUES (?, ?, ?, ?, NULL, ?)
        `)
            .run(input.walletAddress, input.nonce, input.message, input.expiresAt, input.createdAt);
    }
    findValidChallenge(walletAddress, message, nowIso) {
        const row = this.db
            .prepare(`
          SELECT *
          FROM auth_challenges
          WHERE wallet_address = ?
            AND message = ?
            AND used_at IS NULL
            AND expires_at > ?
          ORDER BY created_at DESC
          LIMIT 1
        `)
            .get(walletAddress, message, nowIso);
        return row ?? null;
    }
    markChallengeUsed(id, usedAt) {
        this.db.prepare("UPDATE auth_challenges SET used_at = ? WHERE id = ?").run(usedAt, id);
    }
    createSession(input) {
        this.db
            .prepare(`
          INSERT INTO wallet_sessions (
            wallet_address,
            session_token_hash,
            created_at,
            expires_at,
            revoked_at
          ) VALUES (?, ?, ?, ?, NULL)
        `)
            .run(input.walletAddress, input.sessionTokenHash, input.createdAt, input.expiresAt);
    }
    findValidSession(sessionTokenHash, nowIso) {
        const row = this.db
            .prepare(`
          SELECT *
          FROM wallet_sessions
          WHERE session_token_hash = ?
            AND revoked_at IS NULL
            AND expires_at > ?
          LIMIT 1
        `)
            .get(sessionTokenHash, nowIso);
        return row ?? null;
    }
    createMcpToken(input) {
        const result = this.db
            .prepare(`
          INSERT INTO mcp_tokens (
            wallet_address,
            name,
            token_hash,
            token_prefix,
            created_at,
            last_used_at,
            revoked_at,
            daily_limit
          ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?)
        `)
            .run(input.walletAddress, input.name, input.tokenHash, input.tokenPrefix, input.createdAt, input.dailyLimit);
        return Number(result.lastInsertRowid);
    }
    listTokensByWallet(walletAddress) {
        const rows = this.db
            .prepare(`
          SELECT id, wallet_address, name, token_hash, token_prefix, created_at, last_used_at, revoked_at, daily_limit
          FROM mcp_tokens
          WHERE wallet_address = ?
          ORDER BY created_at DESC
        `)
            .all(walletAddress);
        return rows;
    }
    revokeToken(id, walletAddress, revokedAt) {
        const result = this.db
            .prepare(`
          UPDATE mcp_tokens
          SET revoked_at = COALESCE(revoked_at, ?)
          WHERE id = ?
            AND wallet_address = ?
        `)
            .run(revokedAt, id, walletAddress);
        return result.changes > 0;
    }
    findValidMcpToken(tokenHash) {
        const row = this.db
            .prepare(`
          SELECT id, wallet_address, name, token_hash, token_prefix, created_at, last_used_at, revoked_at, daily_limit
          FROM mcp_tokens
          WHERE token_hash = ?
            AND revoked_at IS NULL
          LIMIT 1
        `)
            .get(tokenHash);
        return row ?? null;
    }
    touchMcpToken(id, lastUsedAt) {
        this.db.prepare("UPDATE mcp_tokens SET last_used_at = ? WHERE id = ?").run(lastUsedAt, id);
    }
    purgeExpiredRecords(nowIso) {
        this.db.prepare("DELETE FROM auth_challenges WHERE expires_at <= ? OR used_at IS NOT NULL").run(nowIso);
        this.db.prepare("DELETE FROM wallet_sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL").run(nowIso);
    }
    /**
     * Atomically checks and consumes one tool call against the credential's
     * daily quota. The read-check-update runs in a single SQLite transaction so
     * concurrent calls cannot overshoot the limit (better-sqlite3 is synchronous
     * and the store is used by a single Node process).
     */
    tryConsumeToolQuota(input) {
        const run = this.db.transaction(() => {
            this.db
                .prepare(`
            INSERT OR IGNORE INTO tool_usage_daily (credential_id, usage_date)
            VALUES (?, ?)
          `)
                .run(input.credentialId, input.usageDate);
            const row = this.db
                .prepare("SELECT tool_calls FROM tool_usage_daily WHERE credential_id = ? AND usage_date = ?")
                .get(input.credentialId, input.usageDate);
            if (row.tool_calls >= input.dailyLimit) {
                return { consumed: false, used: row.tool_calls, limit: input.dailyLimit };
            }
            this.db
                .prepare(`
            UPDATE tool_usage_daily
            SET tool_calls = tool_calls + 1
            WHERE credential_id = ? AND usage_date = ?
          `)
                .run(input.credentialId, input.usageDate);
            return { consumed: true, used: row.tool_calls + 1, limit: input.dailyLimit };
        });
        return run();
    }
    recordToolOutcome(input) {
        this.db
            .prepare(`
          INSERT INTO tool_usage_daily (credential_id, usage_date, tool_calls, tool_success, tool_fail, total_duration_ms)
          VALUES (?, ?, 0, ?, ?, ?)
          ON CONFLICT (credential_id, usage_date) DO UPDATE SET
            tool_success = tool_success + excluded.tool_success,
            tool_fail = tool_fail + excluded.tool_fail,
            total_duration_ms = tool_usage_daily.total_duration_ms + excluded.total_duration_ms
        `)
            .run(input.credentialId, input.usageDate, input.success ? 1 : 0, input.success ? 0 : 1, Math.max(0, Math.round(input.durationMs)));
    }
    recordProtocolRequest(input) {
        this.db
            .prepare(`
          INSERT INTO tool_usage_daily (credential_id, usage_date, protocol_requests, rejected_requests)
          VALUES (?, ?, ?, ?)
          ON CONFLICT (credential_id, usage_date) DO UPDATE SET
            protocol_requests = tool_usage_daily.protocol_requests + excluded.protocol_requests,
            rejected_requests = tool_usage_daily.rejected_requests + excluded.rejected_requests
        `)
            .run(input.credentialId, input.usageDate, input.rejected ? 0 : 1, input.rejected ? 1 : 0);
    }
    getDailyUsage(credentialId, usageDate) {
        const row = this.db
            .prepare("SELECT * FROM tool_usage_daily WHERE credential_id = ? AND usage_date = ?")
            .get(credentialId, usageDate);
        return row ?? null;
    }
    insertAuditEvent(input) {
        this.db
            .prepare(`
          INSERT INTO audit_events (
            ts, request_id, event, http_method, endpoint, jsonrpc_method, tool_name,
            auth_kind, credential_id, client_name, client_version, ua_category,
            ua_declared, http_status, mcp_result, error_code, duration_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
            .run(input.ts, input.requestId, input.event, input.httpMethod ?? null, input.endpoint ?? null, input.jsonrpcMethod ?? null, input.toolName ?? null, input.authKind ?? null, input.credentialId ?? null, input.clientName ?? null, input.clientVersion ?? null, input.uaCategory ?? null, input.uaDeclared ?? null, input.httpStatus ?? null, input.mcpResult ?? null, input.errorCode ?? null, input.durationMs ?? null);
    }
    purgeAuditEvents(beforeIso) {
        const result = this.db.prepare("DELETE FROM audit_events WHERE ts < ?").run(beforeIso);
        return result.changes;
    }
    countAuditEvents() {
        const row = this.db.prepare("SELECT COUNT(*) AS total FROM audit_events").get();
        return row.total;
    }
}
function cleanupSqliteSidecars(dbPath) {
    for (const suffix of ["-journal", "-wal", "-shm"]) {
        const sidecarPath = `${dbPath}${suffix}`;
        try {
            if (fs.existsSync(sidecarPath)) {
                fs.rmSync(sidecarPath, { force: true });
            }
        }
        catch {
            // Ignore stale sidecar cleanup failures and let SQLite attempt normal recovery.
        }
    }
}
