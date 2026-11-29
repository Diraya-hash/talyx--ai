import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { dispatch } from "@/server/api/router";
import { SESSION_COOKIE } from "@/server/auth/session";

export const dynamic = "force-dynamic";

type Params = { params: { path: string[] } };

const handle = (req: Request, { params }: Params) =>
  dispatch(getDb(), req, params.path, cookies().get(SESSION_COOKIE)?.value);

export { handle as GET, handle as POST, handle as PATCH };
