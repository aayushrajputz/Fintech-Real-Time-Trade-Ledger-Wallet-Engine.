import { prisma } from "../config/db.js";
import { logger } from "../utils/logger.js";

const RETENTION_DAYS = 30;
const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000; // daily

// Deletes LangGraph checkpoint threads whose newest checkpoint is older
// than RETENTION_DAYS. Whole threads are removed (not individual
// checkpoints) so parent_checkpoint_id chains never dangle.
export const pruneOldCheckpoints = async () => {
    try {
        const staleThreads = await prisma.$queryRaw<{ thread_id: string; checkpoint_ns: string }[]>`
            SELECT thread_id, checkpoint_ns
            FROM checkpoints
            GROUP BY thread_id, checkpoint_ns
            HAVING MAX((checkpoint->>'ts')::timestamptz) < NOW() - (${RETENTION_DAYS} || ' days')::interval
        `;

        if (staleThreads.length === 0) return;

        for (const t of staleThreads) {
            await prisma.$executeRaw`
                DELETE FROM checkpoint_writes
                WHERE thread_id = ${t.thread_id} AND checkpoint_ns = ${t.checkpoint_ns}
            `;
            await prisma.$executeRaw`
                DELETE FROM checkpoint_blobs
                WHERE thread_id = ${t.thread_id} AND checkpoint_ns = ${t.checkpoint_ns}
            `;
            await prisma.$executeRaw`
                DELETE FROM checkpoints
                WHERE thread_id = ${t.thread_id} AND checkpoint_ns = ${t.checkpoint_ns}
            `;
        }

        logger.info(`Pruned ${staleThreads.length} stale LangGraph checkpoint thread(s)`);
    } catch (err) {
        logger.error("Checkpoint pruning failed", err);
    }
};

export const startCheckpointPruner = () => {
    // Run once shortly after boot, then daily
    setTimeout(() => pruneOldCheckpoints(), 60_000).unref();
    setInterval(() => pruneOldCheckpoints(), PRUNE_INTERVAL_MS).unref();
};
