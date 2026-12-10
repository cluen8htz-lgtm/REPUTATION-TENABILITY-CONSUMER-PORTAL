/**
 * Creates (or resets) the throwaway account the vitest integration suite signs in as:
 * username `scantest`, password `Scan-Test-Pass-1`. Prints the user id, which the suite
 * reads from RT_TEST_USER. Also clears the sign-in rate-limit counters, which now persist in the
 * database, so earlier test runs can't lock the suite out. Used by CI; refuses to run against a
 * production database.
 *
 *   RT_TEST_USER=$(npx tsx --tsconfig tsconfig.server.json tests/integration/seed-test-user.ts)
 */
import "dotenv/config";
import { eq } from "drizzle-orm";

if (process.env.NODE_ENV === "production" || /railway|rlwy|planetscale|psdb/i.test(process.env.DATABASE_URL ?? "")) {
  console.error("Refusing to seed a test account in what looks like a production database.");
  process.exit(1);
}

const { getDb } = await import("../../api/queries/connection");
const { users, rateLimits } = await import("../../db/schema");
const { hashPassword } = await import("../../api/lib/password");

const db = getDb();
const unionId = "local:scantest@example.test";
const fields = {
  name: "Vitest User",
  username: "scantest",
  email: "scantest@example.test",
  role: "user" as const,
  passwordHash: await hashPassword("Scan-Test-Pass-1"),
  totpSecret: null,
  totpEnabledAt: null,
  totpLastStep: null,
  totpRecoveryCodes: null,
};
const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.unionId, unionId)).limit(1);
if (existing) await db.update(users).set(fields).where(eq(users.id, existing.id));
else await db.insert(users).values({ unionId, ...fields });
await db.delete(rateLimits);
const [row] = await db.select({ id: users.id }).from(users).where(eq(users.unionId, unionId)).limit(1);
process.stdout.write(String(row.id));
process.exit(0);
