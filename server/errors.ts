import { ZodError } from "zod";
import { DomainError } from "@/domain/performance";

export class AppError extends Error {
  constructor(
    public readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const unauthorized = () => new AppError(401, "unauthorized", "Sign in to continue.");
export const forbidden = (msg = "You do not have permission to perform this action.") =>
  new AppError(403, "forbidden", msg);
export const notFound = (what = "Record") => new AppError(404, "not_found", `${what} not found.`);
export const conflict = (msg: string) => new AppError(409, "conflict", msg);

/** Normalise any thrown value into an HTTP-shaped error body. */
export function toErrorBody(err: unknown): {
  status: number;
  body: { error: string; message: string; issues?: unknown };
} {
  if (err instanceof AppError) return { status: err.status, body: { error: err.code, message: err.message } };
  if (err instanceof DomainError) return { status: 422, body: { error: err.code, message: err.message } };
  if (err instanceof ZodError) {
    return {
      status: 422,
      body: { error: "validation_failed", message: "Some fields are invalid.", issues: err.flatten().fieldErrors },
    };
  }
  const pg = err as { code?: string };
  if (pg?.code === "23505") return { status: 409, body: { error: "duplicate", message: "This record already exists." } };
  if (pg?.code === "23503") {
    return { status: 422, body: { error: "invalid_reference", message: "A referenced record does not exist." } };
  }
  console.error(err);
  return { status: 500, body: { error: "internal_error", message: "Something went wrong." } };
}
