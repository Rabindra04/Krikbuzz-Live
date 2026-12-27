import { config } from "../config.js";
import { hashPassword } from "./password.js";
import { createUser, findUserByEmail } from "./users.js";

/**
 * Creates the first admin from ADMIN_EMAIL / ADMIN_PASSWORD when that account
 * does not exist yet. An existing account is never changed here: to turn an
 * existing fan into an admin use `npm run make-admin -- <email>`.
 */
export async function seedAdmin(): Promise<void> {
  if (!config.adminEmail || !config.adminPassword) return;
  if (config.adminPassword.length < 8) {
    console.warn("[auth] ADMIN_PASSWORD is shorter than 8 characters, admin account not created.");
    return;
  }
  if (config.isProduction && config.adminPassword === "change-me-admin") {
    console.warn("[auth] ADMIN_PASSWORD is still the example value, admin account not created.");
    return;
  }
  const existing = await findUserByEmail(config.adminEmail);
  if (existing) {
    if (existing.role !== "admin") {
      console.warn(
        `[auth] ${config.adminEmail} already exists as a fan and was left unchanged. ` +
          `Run "npm run make-admin -- ${config.adminEmail}" to make it an admin.`,
      );
    }
    return;
  }
  const created = await createUser({
    email: config.adminEmail,
    passwordHash: await hashPassword(config.adminPassword),
    name: config.adminName,
    role: "admin",
  });
  if (created) console.log(`[auth] admin account created: ${config.adminEmail}`);
}
