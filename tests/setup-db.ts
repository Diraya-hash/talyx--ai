// Shared integration-test database: migrated and seeded with the demo tenant.
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import type { DB } from "@/db/client";
import { seedDemo, truncateAll } from "@/db/seed-demo";
import { contextForUser } from "@/server/auth/session";

export const PASSWORD = "Test-Password-1";
const url = process.env.TEST_DATABASE_URL ?? "postgres://talyx:talyx@localhost:5432/talyx_test";

let sql: postgres.Sql | null = null;
let db: DB | null = null;

export async function setupDb(): Promise<DB> {
  if (db) return db;
  sql = postgres(url, { max: 5, onnotice: () => {} });
  db = drizzle(sql, { schema });
  await migrate(db, { migrationsFolder: "./db/migrations" });
  await truncateAll(db);
  await seedDemo(db, { password: PASSWORD });
  return db;
}

export async function teardownDb() {
  await sql?.end({ timeout: 5 });
  sql = null;
  db = null;
}

/** Caller context for a demo user by email. */
export async function as(d: DB, email: string) {
  const [u] = await d.select().from(schema.users).where(eq(schema.users.email, email));
  if (!u) throw new Error(`no user ${email}`);
  return contextForUser(d, u.id);
}

export async function employeeByNo(d: DB, no: string) {
  const [e] = await d.select().from(schema.employees).where(eq(schema.employees.employeeNo, no));
  return e;
}

export const EMAIL = {
  admin: "admin@demo.talyx.local",
  hr: "yousef.al.harbi@demo.talyx.local",
  vpops: "layla.hassan@demo.talyx.local",
  opsmgr: "khalid.mansour@demo.talyx.local",
  sup1: "reem.al.qahtani@demo.talyx.local",
  sup2: "omar.al.dosari@demo.talyx.local",
  cto: "tariq.al.mutairi@demo.talyx.local",
  englead: "mohammed.al.saud@demo.talyx.local",
  analyst: "abdulaziz.bin.salman@demo.talyx.local",
};
