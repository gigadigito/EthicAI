import BetterSqlite3 from "better-sqlite3";

import { PROVISIONED_TOKEN_OWNER } from "./database.js";

export function readTokenReport(
  dbPath: string,
  now: Date,
  report: { id: number } | { withinDays: number }
): unknown {
  const db = new BetterSqlite3(dbPath, { readonly: true, fileMustExist: true, timeout: 500 });
  const nowIso = now.toISOString();
  const usageDate = nowIso.slice(0, 10);

  try {
    return db.transaction(() => {
      if ("withinDays" in report) {
        const through = new Date(now.getTime() + report.withinDays * 86_400_000).toISOString();
        return {
          as_of: nowIso,
          through,
          tokens: db.prepare(`
            SELECT id, name, expires_at, daily_limit, last_used_at
            FROM mcp_tokens
            WHERE wallet_address = ? AND revoked_at IS NULL AND expires_at > ? AND expires_at <= ?
            ORDER BY expires_at, id
          `).all(PROVISIONED_TOKEN_OWNER, nowIso, through)
        };
      }

      const credentialId = `token:${report.id}`;
      const token = db.prepare(`
        SELECT t.id, t.name, t.created_at, t.expires_at, t.revoked_at, t.last_used_at, t.daily_limit,
          CASE WHEN t.revoked_at IS NOT NULL THEN 'revoked'
               WHEN t.expires_at <= @nowIso THEN 'expired'
               ELSE 'active' END AS status,
          COALESCE(d.tool_calls, 0) AS used_today,
          MAX(0, t.daily_limit - COALESCE(d.tool_calls, 0)) AS remaining_today
        FROM mcp_tokens t
        LEFT JOIN tool_usage_daily d ON d.credential_id = @credentialId AND d.usage_date = @usageDate
        WHERE t.wallet_address = @owner AND t.id = @id
      `).get({ nowIso, credentialId, usageDate, owner: PROVISIONED_TOKEN_OWNER, id: report.id });
      if (!token) return null;

      const retainedUsage = db.prepare(`
        SELECT MIN(usage_date) AS first_usage_date, MAX(usage_date) AS last_usage_date,
          COUNT(CASE WHEN tool_calls > 0 THEN 1 END) AS active_days,
          COALESCE(SUM(tool_success), 0) AS tool_success,
          COALESCE(SUM(tool_fail), 0) AS tool_fail
        FROM tool_usage_daily WHERE credential_id = ?
      `).get(credentialId);
      const retainedTopTools = db.prepare(`
        SELECT tool_name, COUNT(*) AS executions
        FROM audit_events
        WHERE credential_id = ? AND tool_name IS NOT NULL
          AND event IN ('tool_execution_succeeded', 'tool_execution_failed')
        GROUP BY tool_name ORDER BY executions DESC, tool_name LIMIT 10
      `).all(credentialId);

      return {
        ...token,
        as_of: nowIso,
        usage_date: usageDate,
        retained_usage: retainedUsage,
        retained_top_tools: retainedTopTools
      };
    })();
  } finally {
    db.close();
  }
}
