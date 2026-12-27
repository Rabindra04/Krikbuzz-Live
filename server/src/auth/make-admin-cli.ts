import { closePool } from "../db/pool.js";
import { runMigrations } from "../db/migrate.js";
import { setRole, type Role } from "./users.js";

// Usage: npm run make-admin -- someone@example.com        (make admin)
//        npm run make-admin -- someone@example.com fan    (back to fan)
const [email, roleArg] = process.argv.slice(2);
const role: Role = roleArg === "fan" ? "fan" : "admin";

if (!email) {
  console.error("Usage: npm run make-admin -- <email> [fan]");
  process.exit(1);
}

try {
  await runMigrations();
  const user = await setRole(email, role);
  if (!user) {
    console.error(`No account with the email ${email}. Sign up first.`);
    process.exitCode = 1;
  } else {
    console.log(`${user.email} is now: ${user.role}`);
  }
} finally {
  await closePool();
}
