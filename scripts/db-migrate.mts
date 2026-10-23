/** Creates / updates the history tables in IRL_DATABASE_URL. Usage: pnpm db:migrate */
import "./env.mts";
import { historyDb, migrate } from "../src/history/db";

const db = historyDb();
const applied = await migrate(db);
console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Already up to date.");
await db.end();
