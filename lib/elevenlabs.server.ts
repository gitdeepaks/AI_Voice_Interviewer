// ElevenLabs API calls. The API key is read here and nowhere else.

import "server-only";

import * as z from "zod";
import { serverEnv } from "./env.server";

const TOKEN_URL = "https://api.elevenlabs.io/v1/convai/conversation/token";
const TIMEOUT_MS = 10_000;

const TokenResponseSchema = z.object({ token: z.string().min(1) });

export class ElevenLabsError extends Error {
  override name = "ElevenLabsError";
}

// A short-lived WebRTC conversation token for the (private) agent.
export async function getConversationToken(): Promise<string> {
  const { ELEVENLABS_API_KEY, ELEVENLABS_AGENT_ID } = serverEnv();
  const url = new URL(TOKEN_URL);
  url.searchParams.set("agent_id", ELEVENLABS_AGENT_ID);

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { "xi-api-key": ELEVENLABS_API_KEY },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    throw new ElevenLabsError("token request failed", { cause: error });
  }
  if (!response.ok) {
    throw new ElevenLabsError(`token request returned HTTP ${response.status}`);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ElevenLabsError("token response is not JSON");
  }
  const parsed = TokenResponseSchema.safeParse(body);
  if (!parsed.success) throw new ElevenLabsError("token response has no token");
  return parsed.data.token;
}
