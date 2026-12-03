import { createApp } from "./app.js";
import { createAuditor } from "./audit/audit.js";
import { startGa4Telemetry } from "./audit/ga4.js";
import { startAuditMaintenance } from "./audit/maintenance.js";
import { loadConfig } from "./config.js";
import { DatabaseStore } from "./db/database.js";
import { CriptoVersusClient } from "./http/criptoversusClient.js";
import { TtlCache } from "./http/ttlCache.js";
import { createLogger } from "./utils/logger.js";

const config = loadConfig();
const store = new DatabaseStore(config);
const logger = createLogger();
const now = () => new Date();
const ga4 = startGa4Telemetry({ logger });
const auditor = createAuditor({
  store, logger, now, onRecord: ga4?.enqueue,
  credentialRedaction: { tokenPrefix: config.tokenPrefix, adminToken: config.authToken }
});
const cache = new TtlCache(config.cache.maxEntries);
const client = new CriptoVersusClient(config, { logger, cache });

const app = createApp({ config, store, logger, auditor, cache, client, now });

const stopMaintenance = startAuditMaintenance({ store, config, logger, now });

const server = app.listen(config.port, () => {
  const authMode = config.isOpenMode ? "open-development" : "bearer-token";
  logger.log("server_started", {
    port: config.port,
    nodeEnv: config.nodeEnv,
    authMode,
    serverName: config.serverName,
    serverVersion: config.serverVersion
  });
});

let shuttingDown = false;
function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  stopMaintenance();
  server.close(() => {
    store.close();
    void ga4?.close();
  });
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
