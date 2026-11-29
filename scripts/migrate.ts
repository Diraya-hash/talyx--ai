import { migrate } from "drizzle-orm/postgres-js/migrator";
import { closeDb, getDb } from "../db/client";

async function main() {
  await migrate(getDb(), { migrationsFolder: "./db/migrations" });
  console.log("Migrations applied.");
  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
