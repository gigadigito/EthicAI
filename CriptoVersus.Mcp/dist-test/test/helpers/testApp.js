import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../../src/app.js";
import { createAuditor } from "../../src/audit/audit.js";
import { loadConfig } from "../../src/config.js";
import { DatabaseStore } from "../../src/db/database.js";
import { CriptoVersusClient } from "../../src/http/criptoversusClient.js";
import { TtlCache } from "../../src/http/ttlCache.js";
import { createLogger } from "../../src/utils/logger.js";
export const TEST_ADMIN_TOKEN = "test-admin-token-123456";
function tempBaseDir() {
    const preferred = path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), "Temp", "opencode");
    try {
        fs.mkdirSync(preferred, { recursive: true });
        return preferred;
    }
    catch {
        return os.tmpdir();
    }
}
export function createTestClock(startIso = "2026-12-01T12:00:00.000Z") {
    let current = new Date(startIso).getTime();
    return {
        now: () => new Date(current),
        advanceMs: (ms) => {
            current += ms;
        },
        setTo: (date) => {
            current = date.getTime();
        }
    };
}
export async function startTestApp(options) {
    const clock = createTestClock(options.startIso);
    const logLines = [];
    const dbDir = path.join(tempBaseDir(), "criptoversus-mcp-tests");
    fs.mkdirSync(dbDir, { recursive: true });
    const dbPath = path.join(dbDir, `test-${crypto.randomUUID()}.sqlite`);
    const env = {
        NODE_ENV: "production",
        CRIPTO_VERSUS_API_BASE_URL: options.apiBaseUrl,
        CRIPTO_VERSUS_WEB_BASE_URL: "https://www.criptoversus.example",
        MCP_AUTH_TOKEN: TEST_ADMIN_TOKEN,
        MCP_TOKEN_DB_PATH: dbPath,
        MCP_API_TIMEOUT_MS: "2000",
        MCP_API_ACQUIRE_TIMEOUT_MS: "1000",
        MCP_RATE_LIMIT_WINDOW_MS: "60000",
        MCP_RATE_LIMIT_MCP_PER_IP: "1000",
        MCP_RATE_LIMIT_MCP_PER_TOKEN: "1000",
        MCP_RATE_LIMIT_AUTH_PER_IP: "1000",
        MCP_RATE_LIMIT_TOKENS_PER_IP: "1000",
        MCP_RATE_LIMIT_GLOBAL: "5000",
        MCP_AUDIT_RETENTION_DAYS: "30",
        ...options.env
    };
    const config = loadConfig(env);
    const store = new DatabaseStore(config);
    const logger = createLogger({
        sink: (line) => logLines.push(line),
        now: () => clock.now()
    });
    const now = () => clock.now();
    const auditor = createAuditor({ store, logger, now });
    const cache = new TtlCache(config.cache.maxEntries, () => clock.now().getTime());
    const client = new CriptoVersusClient(config, { logger, cache });
    const app = createApp({ config, store, logger, auditor, cache, client, now });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", () => resolve()));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const request = async (route, init = {}) => {
        const headers = {
            accept: "application/json, text/event-stream",
            ...init.headers
        };
        if (init.token) {
            headers.authorization = `Bearer ${init.token}`;
        }
        let body;
        if (init.body !== undefined) {
            headers["content-type"] = "application/json";
            body = JSON.stringify(init.body);
        }
        const response = await fetch(`${baseUrl}${route}`, {
            method: init.method ?? (body ? "POST" : "GET"),
            headers,
            body
        });
        const text = await response.text();
        let json;
        try {
            json = JSON.parse(text);
        }
        catch {
            json = undefined;
        }
        return { status: response.status, headers: response.headers, json, text };
    };
    const createWalletToken = (opts = {}) => {
        const token = opts.token ?? `cv_mcp_${crypto.randomBytes(24).toString("hex")}`;
        const id = store.createMcpToken({
            walletAddress: opts.wallet ?? "TestWallet1111111111111111111111111111111",
            name: "test token",
            tokenHash: sha256Hex(token),
            tokenPrefix: "cv_mcp_",
            createdAt: clock.now().toISOString(),
            dailyLimit: opts.dailyLimit ?? config.tokenDefaultDailyLimit
        });
        testApp.lastCredentialId = `token:${id}`;
        return token;
    };
    const createRevokedToken = () => {
        const token = `cv_mcp_${crypto.randomBytes(24).toString("hex")}`;
        const id = store.createMcpToken({
            walletAddress: "TestWallet1111111111111111111111111111111",
            name: "revoked token",
            tokenHash: sha256Hex(token),
            tokenPrefix: "cv_mcp_",
            createdAt: clock.now().toISOString(),
            dailyLimit: config.tokenDefaultDailyLimit
        });
        store.revokeToken(id, "TestWallet1111111111111111111111111111111", clock.now().toISOString());
        return token;
    };
    const testApp = {
        baseUrl,
        config,
        store,
        clock,
        logLines,
        parsedLogs: () => logLines
            .map((line) => {
            try {
                return JSON.parse(line);
            }
            catch {
                return { event: "unparseable", raw: line };
            }
        })
            .filter((entry) => entry.event !== "unparseable"),
        request,
        createWalletToken,
        createRevokedToken,
        lastCredentialId: "",
        close: async () => {
            await new Promise((resolve) => server.close(() => resolve()));
            for (const suffix of ["", "-journal", "-wal", "-shm"]) {
                try {
                    fs.rmSync(`${dbPath}${suffix}`, { force: true });
                }
                catch {
                    // best-effort cleanup
                }
            }
        }
    };
    return testApp;
}
export function sha256Hex(value) {
    return crypto.createHash("sha256").update(value).digest("hex");
}
export const MCP_HEADERS = {
    accept: "application/json, text/event-stream",
    "content-type": "application/json"
};
export function mcpRequest(method, params) {
    return {
        jsonrpc: "2.0",
        id: 1,
        method,
        params: params ?? {}
    };
}
