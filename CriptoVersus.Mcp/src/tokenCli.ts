import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";

import { createAuditor } from "./audit/audit.js";
import { generateMcpToken, hashProvisionedToken, parseTokenId, sanitizeTokenName } from "./auth/tokenAuth.js";
import { loadConfig } from "./config.js";
import { DatabaseStore, PROVISIONED_TOKEN_OWNER } from "./db/database.js";
import { readTokenReport } from "./db/tokenReports.js";
import { createLogger } from "./utils/logger.js";

const usage = "Usage: token:create --name <name> [--quota <calls>] [--expires-in-days <days>] | token:list | token:usage <id> | token:expiring [--within-days <days>] | token:revoke <id>";

function positiveInteger(value: string, maximum: number): number {
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error("Invalid numeric option.");
  }
  return parsed;
}

function main(): void {
  const [command, ...args] = process.argv.slice(2);
  const config = loadConfig();
  const now = new Date();
  if (command === "usage" || command === "expiring") {
    let result: unknown;
    if (command === "usage") {
      if (args.length !== 1) throw new Error("Token ID required.");
      result = readTokenReport(config.tokenDbPath, now, { id: positiveInteger(args[0], Number.MAX_SAFE_INTEGER) });
    } else {
      const { values } = parseArgs({ args, options: { "within-days": { type: "string" } } });
      result = readTokenReport(config.tokenDbPath, now, {
        withinDays: positiveInteger(values["within-days"] ?? "7", 3650)
      });
    }
    if (result === null) {
      console.error("Provisioned token not found.");
      process.exitCode = 1;
      return;
    }
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  const ts = now.toISOString();
  const store = new DatabaseStore(config);
  const auditor = createAuditor({
    store, now: () => now, logger: createLogger({ sink: (line) => console.error(line) })
  });

  const audit = (event: string, id: number): void => {
    auditor.record({ ts, requestId: randomUUID(), event, authKind: "mcp-admin", credentialId: `token:${id}` });
  };

  try {
    if (command === "create") {
      const { values } = parseArgs({
        args,
        options: { name: { type: "string" }, quota: { type: "string" }, "expires-in-days": { type: "string" } }
      });
      if (!values.name?.trim()) throw new Error("Name required.");
      const dailyLimit = values.quota === undefined
        ? config.tokenDefaultDailyLimit
        : positiveInteger(values.quota, Number.MAX_SAFE_INTEGER);
      const days = positiveInteger(values["expires-in-days"] ?? "90", 3650);
      const expiresAt = new Date(now.getTime() + days * 86_400_000).toISOString();
      const token = generateMcpToken(config.tokenPrefix);
      const id = store.createMcpToken({
        walletAddress: PROVISIONED_TOKEN_OWNER,
        name: sanitizeTokenName(values.name),
        tokenHash: hashProvisionedToken(token),
        tokenPrefix: config.tokenPrefix,
        createdAt: ts,
        dailyLimit,
        expiresAt
      });
      audit("token_created", id);
      console.log(JSON.stringify({ id, token, dailyLimit, expiresAt }));
    } else if (command === "list" && args.length === 0) {
      console.log(JSON.stringify(store.listProvisionedTokens(), null, 2));
    } else if (command === "revoke" && args.length === 1) {
      const id = parseTokenId(args[0]);
      if (!store.revokeToken(id, PROVISIONED_TOKEN_OWNER, ts)) {
        console.error("Provisioned token not found.");
        process.exitCode = 1;
        return;
      }
      audit("token_revoked", id);
      console.log(JSON.stringify({ id, revoked: true }));
    } else {
      throw new Error("Invalid command.");
    }
  } finally {
    store.close();
  }
}

try {
  main();
} catch {
  console.error("Token operation failed. Check arguments, environment and SQLite access.");
  console.error(usage);
  process.exitCode = 1;
}
