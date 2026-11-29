// Usage: npm run db:seed            (refuses if the demo tenant exists)
//        npm run db:seed -- --reset (wipes ALL data first; development only)

import { eq } from "drizzle-orm";
import { closeDb, getDb } from "../db/client";
import { organizations } from "../db/schema";
import { DEMO_ORG_SLUG, seedDemo, truncateAll } from "../db/seed-demo";

async function main() {
  const db = getDb();
  const reset = process.argv.includes("--reset");
  if (reset) {
    if (process.env.NODE_ENV === "production") throw new Error("Refusing to reset a production database.");
    await truncateAll(db);
  } else {
    const [existing] = await db.select().from(organizations).where(eq(organizations.slug, DEMO_ORG_SLUG));
    if (existing) {
      console.log("Demo tenant already exists. Use --reset to recreate it.");
      return;
    }
  }
  const password = process.env.SEED_PASSWORD ?? "TalyxDemo!2026";
  const t = Date.now();
  await seedDemo(db, { password });
  console.log(`Demo tenant seeded in ${((Date.now() - t) / 1000).toFixed(1)}s.`);
  console.log(`Sign in with any *@demo.talyx.local account (e.g. admin@, yousef.al.harbi@, layla.hassan@, khalid.mansour@, reem.al.qahtani@) and password: ${password}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
