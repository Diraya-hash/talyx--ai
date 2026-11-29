"use client";

// Session context for client components. The role comes from the signed-in
// user's membership (resolved on the server for every request); it can no
// longer be switched in the browser. `useRole` keeps its original shape so
// existing pages keep working.

import * as React from "react";
import type { Role } from "@/lib/roles";
import type { Dictionary, Locale } from "@/lib/i18n";

export type ClientSession = {
  role: Role;
  displayName: string;
  employeeId: string | null;
  locale: Locale;
};

type SessionValue = { session: ClientSession | null; t: Dictionary; locale: Locale };

const SessionContext = React.createContext<SessionValue | undefined>(undefined);

export function RoleProvider({
  session,
  dictionary,
  locale,
  children,
}: {
  session: ClientSession | null;
  dictionary: Dictionary;
  locale: Locale;
  children: React.ReactNode;
}) {
  const value = React.useMemo(() => ({ session, t: dictionary, locale }), [session, dictionary, locale]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

function useSessionValue(): SessionValue {
  const ctx = React.useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used within a RoleProvider");
  return ctx;
}

export function useSession() {
  return useSessionValue().session;
}

/** The UI dictionary for the active locale. */
export function useT(): Dictionary {
  return useSessionValue().t;
}

export function useLocale(): Locale {
  return useSessionValue().locale;
}

export function useRole() {
  const session = useSession();
  return { role: (session?.role ?? "employee") as Role, ready: true };
}
