import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { dispatch } from "@/server/api/router";
import { SESSION_COOKIE } from "@/server/auth/session";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ path: string[] }> };

const handle = async (req: Request, props: Params) =>
  dispatch(getDb(), req, (await props.params).path, (await cookies()).get(SESSION_COOKIE)?.value);

export { handle as GET, handle as POST, handle as PATCH };
