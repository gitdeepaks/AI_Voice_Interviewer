// POST /api/sessions/[id]/end
// Called by the client in onDisconnect: active -> completed (stores duration).
// A session that never connected (still reserved) becomes failed instead, so
// its quota is released at once. Only the owner; anything else is 404.

import { auth } from "@clerk/nextjs/server";
import * as z from "zod";
import { jsonError } from "@/lib/http";
import { markEnded } from "@/lib/sessions.server";

// Runs on the Node.js runtime (the default). Next 16 rejects an explicit
// `export const runtime` when cacheComponents is on.

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { userId } = await auth();
  if (!userId) return jsonError(401, "Sign in first.");

  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return jsonError(400, "Invalid session id.");

  try {
    const result = await markEnded(id.data, userId);
    if (result === "not_found") return jsonError(404, "No open session with this id.");
    return Response.json({ status: result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[sessions/end] unexpected error:", error);
    return jsonError(500, "Something went wrong.");
  }
}
