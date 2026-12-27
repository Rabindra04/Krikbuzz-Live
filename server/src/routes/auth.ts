import { Router } from "express";
import { z } from "zod";
import { dummyHash, hashPassword, verifyPassword } from "../auth/password.js";
import { signToken } from "../auth/token.js";
import { createUser, findUserByEmail, toPublicUser } from "../auth/users.js";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { parse } from "../validate.js";

export const authRouter = Router();

const signupSchema = z.object({
  email: z.string().trim().email("Enter a valid email address").max(254),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(200, "Password is too long"),
  name: z.string().trim().min(1, "Enter your name").max(50, "Name is too long"),
});

const loginSchema = z.object({
  email: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(200),
});

// POST /api/auth/signup {email,password,name} -> 201 { token, user }
// A new account is always a fan. A "role" sent by the client is ignored.
authRouter.post("/auth/signup", async (req, res) => {
  const input = parse(signupSchema, req.body);
  const user = await createUser({
    email: input.email,
    passwordHash: await hashPassword(input.password),
    name: input.name,
  });
  if (!user) throw new HttpError(409, "An account with this email already exists", "email_taken");
  res.status(201).json({ token: signToken(user.id), user: toPublicUser(user) });
});

// POST /api/auth/login {email,password} -> 200 { token, user }
authRouter.post("/auth/login", async (req, res) => {
  const input = parse(loginSchema, req.body);
  const user = await findUserByEmail(input.email);
  // Check a hash even when the email is unknown, so the answer takes the same
  // time and gives the same message. That way nobody can find out which emails exist.
  const ok = await verifyPassword(input.password, user?.password_hash ?? (await dummyHash));
  if (!user || !ok) throw new HttpError(401, "Wrong email or password", "invalid_credentials");
  res.json({ token: signToken(user.id), user: toPublicUser(user) });
});

// GET /api/auth/me (Bearer token) -> { user }
authRouter.get("/auth/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});
