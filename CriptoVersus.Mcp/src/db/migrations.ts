export const migrationStatements = [
  `
    CREATE TABLE IF NOT EXISTS wallet_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wallet_address TEXT NOT NULL,
      session_token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT NULL
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS auth_challenges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wallet_address TEXT NOT NULL,
      nonce TEXT NOT NULL,
      message TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT NULL,
      created_at TEXT NOT NULL
    )
  `,
  `
    CREATE TABLE IF NOT EXISTS mcp_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wallet_address TEXT NOT NULL,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      token_prefix TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_used_at TEXT NULL,
      revoked_at TEXT NULL,
      daily_limit INTEGER NOT NULL
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS idx_wallet_sessions_hash
    ON wallet_sessions(session_token_hash)
  `,
  `
    CREATE INDEX IF NOT EXISTS idx_wallet_sessions_wallet
    ON wallet_sessions(wallet_address)
  `,
  `
    CREATE INDEX IF NOT EXISTS idx_auth_challenges_wallet
    ON auth_challenges(wallet_address, created_at DESC)
  `,
  `
    CREATE INDEX IF NOT EXISTS idx_mcp_tokens_hash
    ON mcp_tokens(token_hash)
  `,
  `
    CREATE INDEX IF NOT EXISTS idx_mcp_tokens_wallet
    ON mcp_tokens(wallet_address, created_at DESC)
  `,
  // Phase 0: quota accounting. One row per credential per UTC day.
  // credential_id is an internal identifier ("token:<id>", "admin"), never a
  // token value or a wallet address.
  `
    CREATE TABLE IF NOT EXISTS tool_usage_daily (
      credential_id TEXT NOT NULL,
      usage_date TEXT NOT NULL,
      tool_calls INTEGER NOT NULL DEFAULT 0,
      tool_success INTEGER NOT NULL DEFAULT 0,
      tool_fail INTEGER NOT NULL DEFAULT 0,
      protocol_requests INTEGER NOT NULL DEFAULT 0,
      rejected_requests INTEGER NOT NULL DEFAULT 0,
      total_duration_ms INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (credential_id, usage_date)
    )
  `,
  // Phase 0: append-only audit trail with configurable retention.
  // Never stores tokens, signatures, wallet addresses or request bodies.
  `
    CREATE TABLE IF NOT EXISTS audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      request_id TEXT NOT NULL,
      event TEXT NOT NULL,
      http_method TEXT NULL,
      endpoint TEXT NULL,
      jsonrpc_method TEXT NULL,
      tool_name TEXT NULL,
      auth_kind TEXT NULL,
      credential_id TEXT NULL,
      client_name TEXT NULL,
      client_version TEXT NULL,
      ua_category TEXT NULL,
      ua_declared TEXT NULL,
      ip_hash TEXT NULL,
      http_status INTEGER NULL,
      mcp_result TEXT NULL,
      error_code TEXT NULL,
      duration_ms INTEGER NULL
    )
  `,
  `
    CREATE INDEX IF NOT EXISTS idx_audit_events_ts
    ON audit_events(ts)
  `,
  `
    CREATE INDEX IF NOT EXISTS idx_audit_events_credential_ts
    ON audit_events(credential_id, ts)
  `,
  `
    CREATE INDEX IF NOT EXISTS idx_audit_events_tool_ts
    ON audit_events(tool_name, ts)
  `,
  `
    CREATE INDEX IF NOT EXISTS idx_audit_events_event_ts
    ON audit_events(event, ts)
  `
] as const;

// Nullable so existing Solana credentials keep their original lifetime.
export const tokenExpirationMigration =
  "ALTER TABLE mcp_tokens ADD COLUMN expires_at TEXT NULL";
