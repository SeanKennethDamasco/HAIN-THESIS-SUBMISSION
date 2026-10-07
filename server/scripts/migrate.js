/**
 * Apply pending database migrations from server/migrations.
 * The server also does this on startup; this is for running them by hand.
 *
 * Usage: npm run migrate
 */
import { runMigrations } from "../src/utils/migrations.js";

try {
  const applied = await runMigrations();
  console.log(applied.length ? `✓ Applied ${applied.length} migration(s).` : "✓ Database is up to date.");
  process.exit(0);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
