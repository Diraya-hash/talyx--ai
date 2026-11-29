// Scheduled housekeeping: expired / idle sessions, old login attempts and
// spent tokens. Run from a scheduler, e.g. every 15 minutes:
//   npm run db:maintenance
// (or `tsx scripts/maintenance.ts` with DATABASE_URL set in the environment).

import { closeDb, getDb } from "../db/client";
import { purgeExpired } from "../server/auth/session";

async function main() {
  const removed = await purgeExpired(getDb());
  console.log(`Maintenance complete: removed ${removed.sessions} sessions, ${removed.loginAttempts} login attempts, ${removed.tokens} tokens.`);
  await closeDb();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
