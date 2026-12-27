import { runMigrations } from "./migrate.js";
import { closePool } from "./pool.js";

try {
  const applied = await runMigrations();
  console.log(
    applied.length ? `Applied migrations: ${applied.join(", ")}` : "Database is already up to date.",
  );
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await closePool();
}
