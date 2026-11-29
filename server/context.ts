import type { Role } from "@/lib/roles";

/** The authenticated caller. Every service function takes one. */
export type Ctx = {
  userId: string;
  orgId: string;
  role: Role;
  /** The caller's own employee record in this organization, if linked. */
  employeeId: string | null;
  displayName: string;
  locale: "en" | "ar";
  /** The current session, when the caller came in through one. */
  sessionId?: string;
};
