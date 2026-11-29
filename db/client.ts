import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type DB = PostgresJsDatabase<typeof schema>;
/** A transaction handle has the same query surface as the database. */
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Executor = DB | Tx;

const globalForDb = globalThis as unknown as { __talyxSql?: postgres.Sql; __talyxDb?: DB };

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env.local and point it at a Postgres database."
    );
  }
  return url;
}

/** Process-wide connection pool (re-used across hot reloads in development). */
export function getDb(): DB {
  if (!globalForDb.__talyxDb) {
    const sql = postgres(databaseUrl(), { max: Number(process.env.DATABASE_POOL_MAX ?? 10), prepare: false, onnotice: () => {} });
    globalForDb.__talyxSql = sql;
    globalForDb.__talyxDb = drizzle(sql, { schema });
  }
  return globalForDb.__talyxDb;
}

export async function closeDb(): Promise<void> {
  await globalForDb.__talyxSql?.end({ timeout: 5 });
  globalForDb.__talyxSql = undefined;
  globalForDb.__talyxDb = undefined;
}

export { schema };
