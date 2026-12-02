/**
 * Keeps the append-only audit table bounded: purges rows older than the
 * configured retention on startup and on a periodic timer (unref'd so it
 * never keeps the process alive).
 */
export function startAuditMaintenance(dependencies) {
    const { store, config, logger } = dependencies;
    const now = dependencies.now ?? (() => new Date());
    const purge = () => {
        try {
            const cutoff = new Date(now().getTime() - config.audit.retentionDays * 24 * 60 * 60 * 1000);
            const removed = store.purgeAuditEvents(cutoff.toISOString());
            if (removed > 0) {
                logger.log("audit_purged", { removed, cutoffIso: cutoff.toISOString() });
            }
        }
        catch (error) {
            logger.log("audit_purge_failed", {
                reason: error instanceof Error ? error.message : "unknown"
            });
        }
    };
    purge();
    const timer = setInterval(purge, config.audit.cleanupIntervalMs);
    timer.unref();
    return () => clearInterval(timer);
}
