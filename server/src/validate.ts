import type { z } from "zod";
import { HttpError } from "./middleware/error.js";

/** Checks a request body against a schema. Bad input becomes a 400 with a readable message. */
export function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const issue = result.error.issues[0]!;
    const field = issue.path.join(".");
    const message =
      issue.code === "invalid_type" && field ? `${field} is missing or has the wrong type` : issue.message;
    throw new HttpError(400, message, "invalid_input");
  }
  return result.data;
}
