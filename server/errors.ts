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
  console.error(redactForLog(err));
  return { status: 500, body: { error: "internal_error", message: "Something went wrong." } };
}

/**
 * A loggable summary of an unexpected error. Database errors from the ORM
 * carry the SQL and its bound parameters (which can include password or token
 * hashes and personal data), so only the error class, driver code and the
 * driver's own message are kept, plus the stack outside production.
 */
export function redactForLog(err: unknown): Record<string, unknown> {
  if (!(err instanceof Error)) return { error: typeof err };
  const cause = (err as { cause?: { code?: string; message?: string } }).cause;
  const isQuery = err.message.startsWith("Failed query");
  return {
    error: err.name,
    code: cause?.code ?? (err as { code?: string }).code,
    message: isQuery ? (cause?.message ?? "database error") : err.message,
    ...(process.env.NODE_ENV !== "production" && !isQuery ? { stack: err.stack } : {}),
  };
}
