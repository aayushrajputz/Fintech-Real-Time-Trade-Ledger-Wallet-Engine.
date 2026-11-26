import pg from "pg";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";

// Postgres connection pool for LangGraph checkpointing
const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
});

// Postgres Checkpoint Saver (creates checkpoints, checkpoint_blobs,
// checkpoint_writes tables on first setup)
export const checkpointer = new PostgresSaver(pool);

await checkpointer.setup();
