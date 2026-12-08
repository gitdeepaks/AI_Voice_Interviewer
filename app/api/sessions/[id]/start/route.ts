// POST /api/sessions/[id]/start  { conversationId }
// Called by the client in onConnect: reserved -> active. Only the owner, only
// from a fresh reservation. Anything else is 404, so ids can't be probed.

import { auth } from "@clerk/nextjs/server";
import * as z from "zod";
import { jsonError, readJson } from "@/lib/http";
import { markStarted } from "@/lib/sessions.server";

// Runs on the Node.js runtime (the default). Next 16 rejects an explicit
// `export const runtime` when cacheComponents is on.

const BodySchema = z.strictObject({ conversationId: z.string().trim().min(1).max(200) });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { userId } = await auth();
  if (!userId) return jsonError(401, "Sign in first.");

  const id = z.uuid().safeParse((await params).id);
  const body = BodySchema.safeParse(await readJson(request));
  if (!id.success || !body.success) return jsonError(400, "Invalid session id or body.");

  try {
    const started = await markStarted(id.data, userId, body.data.conversationId);
    if (!started) return jsonError(404, "No startable session with this id.");
    return Response.json({ status: "active" }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[sessions/start] unexpected error:", error);
    return jsonError(500, "Something went wrong.");
  }
}
