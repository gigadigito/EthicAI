import fs from "node:fs";
import path from "node:path";

import BetterSqlite3 from "better-sqlite3";

import type { AppConfig } from "../config.js";
import { migrationStatements, tokenExpirationMigration } from "./migrations.js";

export type WalletSessionRecord = {
  id: number;
  wallet_address: string;
  session_token_hash: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
};

export type AuthChallengeRecord = {
  id: number;
  wallet_address: string;
  nonce: string;
  message: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
};

export type McpTokenRecord = {
  id: number;
  wallet_address: string;
  name: string;
  token_hash: string;
  token_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  daily_limit: number;
};

// This owner cannot pass the Solana address validation used by wallet routes.
export const PROVISIONED_TOKEN_OWNER = "server:provisioned";

export class DatabaseStore {
  private readonly db: BetterSqlite3.Database;

  constructor(config: AppConfig) {
    const dbPath = path.resolve(config.tokenDbPath);
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });

    this.db = new BetterSqlite3(dbPath, { timeout: 500 });

    this.db.transaction(() => {
      for (const statement of migrationStatements) {
        this.db.exec(statement);
      }
      const auditColumns = this.db.pragma("table_info(audit_events)") as { name: string }[];
      if (!auditColumns.some(({ name }) => name === "ip_hash")) {
        this.db.exec("ALTER TABLE audit_events ADD COLUMN ip_hash TEXT NULL");
      }
      const tokenColumns = this.db.pragma("table_info(mcp_tokens)") as { name: string }[];
      if (!tokenColumns.some(({ name }) => name === "expires_at")) {
        this.db.exec(tokenExpirationMigration);
      }
    }).immediate();
  }

  close(): void {
    this.db.close();
  }

  createChallenge(input: {
    walletAddress: string;
    nonce: string;
    message: string;
    createdAt: string;
    expiresAt: string;
  }): void {
    this.db
      .prepare(
        `
          INSERT INTO auth_challenges (
            wallet_address,
            nonce,
            message,
            expires_at,
            used_at,
            created_at
          ) VALUES (?, ?, ?, ?, NULL, ?)
        `
      )
      .run(input.walletAddress, input.nonce, input.message, input.expiresAt, input.createdAt);
  }

  findValidChallenge(walletAddress: string, message: string, nowIso: string): AuthChallengeRecord | null {
    const row = this.db
      .prepare(
        `
          SELECT *
          FROM auth_challenges
          WHERE wallet_address = ?
            AND message = ?
            AND used_at IS NULL
            AND expires_at > ?
          ORDER BY created_at DESC
          LIMIT 1
        `
      )
      .get(walletAddress, message, nowIso);

    return (row as AuthChallengeRecord | undefined) ?? null;
  }

  markChallengeUsed(id: number, usedAt: string): void {
    this.db.prepare("UPDATE auth_challenges SET used_at = ? WHERE id = ?").run(usedAt, id);
  }

  createSession(input: {
    walletAddress: string;
    sessionTokenHash: string;
    createdAt: string;
    expiresAt: string;
  }): void {
    this.db
      .prepare(
        `
          INSERT INTO wallet_sessions (
            wallet_address,
            session_token_hash,
            created_at,
            expires_at,
            revoked_at
          ) VALUES (?, ?, ?, ?, NULL)
        `
      )
      .run(input.walletAddress, input.sessionTokenHash, input.createdAt, input.expiresAt);
  }

  findValidSession(sessionTokenHash: string, nowIso: string): WalletSessionRecord | null {
    const row = this.db
      .prepare(
        `
          SELECT *
          FROM wallet_sessions
          WHERE session_token_hash = ?
            AND revoked_at IS NULL
            AND expires_at > ?
          LIMIT 1
        `
      )
      .get(sessionTokenHash, nowIso);

    return (row as WalletSessionRecord | undefined) ?? null;
  }

  createMcpToken(input: {
    walletAddress: string;
    name: string;
    tokenHash: string;
    tokenPrefix: string;
    createdAt: string;
    dailyLimit: number;
    expiresAt?: string;
  }): number {
    const result = this.db
      .prepare(
        `
          INSERT INTO mcp_tokens (
            wallet_address,
            name,
            token_hash,
            token_prefix,
            created_at,
            last_used_at,
            revoked_at,
            daily_limit, expires_at
          ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?)
        `
      )
      .run(
        input.walletAddress,
        input.name,
        input.tokenHash,
        input.tokenPrefix,
        input.createdAt,
        input.dailyLimit,
        input.expiresAt ?? null
      );

    return Number(result.lastInsertRowid);
  }

  listTokensByWallet(walletAddress: string): McpTokenRecord[] {
    const rows = this.db
      .prepare(
        `
          SELECT id, wallet_address, name, token_hash, token_prefix, created_at, last_used_at, revoked_at, daily_limit
          FROM mcp_tokens
          WHERE wallet_address = ?
          ORDER BY created_at DESC
        `
      )
      .all(walletAddress);

    return rows as McpTokenRecord[];
  }

  revokeToken(id: number, walletAddress: string, revokedAt: string): boolean {
    const result = this.db
      .prepare(
        `
          UPDATE mcp_tokens
          SET revoked_at = COALESCE(revoked_at, ?)
          WHERE id = ?
            AND wallet_address = ?
        `
      )
      .run(revokedAt, id, walletAddress);

    return result.changes > 0;
  }

  listProvisionedTokens(): unknown[] {
    return this.db.prepare(`
      SELECT id, name, created_at, expires_at, last_used_at, revoked_at, daily_limit
      FROM mcp_tokens WHERE wallet_address = ? ORDER BY id DESC
    `).all(PROVISIONED_TOKEN_OWNER);
  }

  findValidMcpToken(tokenHash: string, nowIso = new Date().toISOString()): McpTokenRecord | null {
    const row = this.db
      .prepare(
        `
          SELECT id, wallet_address, name, token_hash, token_prefix, created_at, last_used_at, revoked_at, daily_limit
          FROM mcp_tokens
          WHERE token_hash = ?
            AND revoked_at IS NULL
            AND (expires_at IS NULL OR expires_at > ?)
          LIMIT 1
        `
      )
      .get(tokenHash, nowIso);

    return (row as McpTokenRecord | undefined) ?? null;
  }

  touchMcpToken(id: number, lastUsedAt: string): void {
    this.db.prepare("UPDATE mcp_tokens SET last_used_at = ? WHERE id = ?").run(lastUsedAt, id);
  }

  purgeExpiredRecords(nowIso: string): void {
    this.db.prepare("DELETE FROM auth_challenges WHERE expires_at <= ? OR used_at IS NOT NULL").run(nowIso);
    this.db.prepare("DELETE FROM wallet_sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL").run(nowIso);
  }

  /**
   * Atomically checks and consumes one tool call against the credential's
   * daily quota. The read-check-update runs in a single SQLite transaction so
   * concurrent calls cannot overshoot the limit (better-sqlite3 is synchronous
   * and the store is used by a single Node process).
   */
  tryConsumeToolQuota(input: {
    credentialId: string;
    usageDate: string;
    dailyLimit: number;
  }): { consumed: boolean; used: number; limit: number } {
    const run = this.db.transaction((): { consumed: boolean; used: number; limit: number } => {
      this.db
        .prepare(
          `
            INSERT OR IGNORE INTO tool_usage_daily (credential_id, usage_date)
            VALUES (?, ?)
          `
        )
        .run(input.credentialId, input.usageDate);

      const row = this.db
        .prepare("SELECT tool_calls FROM tool_usage_daily WHERE credential_id = ? AND usage_date = ?")
        .get(input.credentialId, input.usageDate) as { tool_calls: number };

      if (row.tool_calls >= input.dailyLimit) {
        return { consumed: false, used: row.tool_calls, limit: input.dailyLimit };
      }

      this.db
        .prepare(
          `
            UPDATE tool_usage_daily
            SET tool_calls = tool_calls + 1
            WHERE credential_id = ? AND usage_date = ?
          `
        )
        .run(input.credentialId, input.usageDate);

      return { consumed: true, used: row.tool_calls + 1, limit: input.dailyLimit };
    });

    return run.immediate();
  }

  tryConsumePublicQuota(input: {
    credentialId: string;
    usageDate: string;
    dailyLimit: number;
    globalLimit: number;
  }): "consumed" | "origin" | "global" {
    return this.db.transaction(() => {
      const globalId = "public:global";
      const globalUsed = this.getDailyUsage(globalId, input.usageDate)?.tool_calls ?? 0;
      if (globalUsed >= input.globalLimit) return "global";

      if (!this.tryConsumeToolQuota(input).consumed) return "origin";
      this.tryConsumeToolQuota({ ...input, credentialId: globalId, dailyLimit: input.globalLimit });
      return "consumed";
    }).immediate();
  }

  purgeDailyUsage(beforeDate: string): void {
    this.db.prepare("DELETE FROM tool_usage_daily WHERE usage_date < ?").run(beforeDate);
  }

  recordToolOutcome(input: {
    credentialId: string;
    usageDate: string;
    success: boolean;
    durationMs: number;
  }): void {
    this.db
      .prepare(
        `
          INSERT INTO tool_usage_daily (credential_id, usage_date, tool_calls, tool_success, tool_fail, total_duration_ms)
          VALUES (?, ?, 0, ?, ?, ?)
          ON CONFLICT (credential_id, usage_date) DO UPDATE SET
            tool_success = tool_success + excluded.tool_success,
            tool_fail = tool_fail + excluded.tool_fail,
            total_duration_ms = tool_usage_daily.total_duration_ms + excluded.total_duration_ms
        `
      )
      .run(
        input.credentialId,
        input.usageDate,
        input.success ? 1 : 0,
        input.success ? 0 : 1,
        Math.max(0, Math.round(input.durationMs))
      );
  }

  recordProtocolRequest(input: { credentialId: string; usageDate: string; rejected?: boolean }): void {
    this.db
      .prepare(
        `
          INSERT INTO tool_usage_daily (credential_id, usage_date, protocol_requests, rejected_requests)
          VALUES (?, ?, ?, ?)
          ON CONFLICT (credential_id, usage_date) DO UPDATE SET
            protocol_requests = tool_usage_daily.protocol_requests + excluded.protocol_requests,
            rejected_requests = tool_usage_daily.rejected_requests + excluded.rejected_requests
        `
      )
      .run(input.credentialId, input.usageDate, input.rejected ? 0 : 1, input.rejected ? 1 : 0);
  }

  getDailyUsage(credentialId: string, usageDate: string): ToolUsageDailyRecord | null {
    const row = this.db
      .prepare("SELECT * FROM tool_usage_daily WHERE credential_id = ? AND usage_date = ?")
      .get(credentialId, usageDate) as ToolUsageDailyRecord | undefined;

    return row ?? null;
  }

  insertAuditEvent(input: AuditEventInput): void {
    this.db
      .prepare(
        `
          INSERT INTO audit_events (
            ts, request_id, event, http_method, endpoint, jsonrpc_method, tool_name,
            auth_kind, credential_id, client_name, client_version, ua_category,
            ua_declared, ip_hash, http_status, mcp_result, error_code, duration_ms
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `
      )
      .run(
        input.ts,
        input.requestId,
        input.event,
        input.httpMethod ?? null,
        input.endpoint ?? null,
        input.jsonrpcMethod ?? null,
        input.toolName ?? null,
        input.authKind ?? null,
        input.credentialId ?? null,
        input.clientName ?? null,
        input.clientVersion ?? null,
        input.uaCategory ?? null,
        input.uaDeclared ?? null,
        input.ipHash ?? null,
        input.httpStatus ?? null,
        input.mcpResult ?? null,
        input.errorCode ?? null,
        input.durationMs ?? null
      );
  }

  purgeAuditEvents(beforeIso: string): number {
    const result = this.db.prepare("DELETE FROM audit_events WHERE ts < ?").run(beforeIso);
    return result.changes;
  }

  /**
   * Hard cap on the audit table so SQLite growth stays bounded regardless of
   * traffic spikes: keeps the newest `maxRows` events and deletes the rest.
   */
  enforceAuditRowCap(maxRows: number): number {
    const row = this.db.prepare("SELECT COUNT(*) AS total FROM audit_events").get() as { total: number };
    const excess = row.total - maxRows;
    if (excess <= 0) {
      return 0;
    }

    const result = this.db
      .prepare(
        `
          DELETE FROM audit_events
          WHERE id IN (
            SELECT id FROM audit_events
            ORDER BY id ASC
            LIMIT ?
          )
        `
      )
      .run(excess);
    return result.changes;
  }

  countAuditEvents(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS total FROM audit_events").get() as { total: number };
    return row.total;
  }
}

export type ToolUsageDailyRecord = {
  credential_id: string;
  usage_date: string;
  tool_calls: number;
  tool_success: number;
  tool_fail: number;
  protocol_requests: number;
  rejected_requests: number;
  total_duration_ms: number;
};

export type AuditEventInput = {
  ts: string;
  requestId: string;
  event: string;
  httpMethod?: string | undefined;
  endpoint?: string | undefined;
  jsonrpcMethod?: string | undefined;
  toolName?: string | undefined;
  authKind?: string | undefined;
  credentialId?: string | undefined;
  clientName?: string | undefined;
  clientVersion?: string | undefined;
  uaCategory?: string | undefined;
  uaDeclared?: string | undefined;
  /** Truncated SHA-256 of the resolved client IP; never the raw address. */
  ipHash?: string | undefined;
  httpStatus?: number | undefined;
  mcpResult?: string | undefined;
  errorCode?: string | undefined;
  durationMs?: number | undefined;
};
