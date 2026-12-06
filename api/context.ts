import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";
import type { User } from "@db/schema";
import { authenticateRequest } from "./kimi/auth";
import { resolveActing } from "./lib/acting";

export type TrpcContext = {
  req: Request;
  resHeaders: Headers;
  /** The client whose records are in use (in the back office, the client staff picked). */
  user?: User;
  /** Set only in the back office: the staff member working on `user`'s file. */
  staff?: User;
};

export async function createContext(
  opts: FetchCreateContextFnOptions,
): Promise<TrpcContext> {
  const ctx: TrpcContext = { req: opts.req, resHeaders: opts.resHeaders };
  try {
    const signedIn = await authenticateRequest(opts.req.headers);
    if (signedIn) Object.assign(ctx, await resolveActing(signedIn, opts.req.headers));
  } catch {
    // Authentication is optional here
  }
  return ctx;
}
