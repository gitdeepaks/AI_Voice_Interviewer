"use client";

import { useRef, useState } from "react";
import { ConversationProvider, useConversation } from "@elevenlabs/react";
import * as z from "zod";
// Type-only import, erased at build time. Never import data/questions.json or
// lib/questions.server here: only category ids and labels reach the client.
import type { CategoryOption } from "@/lib/questions";

type InterviewProps = { categories: CategoryOption[] };

export default function Interview({ categories }: InterviewProps) {
  return (
    <ConversationProvider>
      <InterviewInner categories={categories} />
    </ConversationProvider>
  );
}

const TokenResponseSchema = z.object({ token: z.string().min(1), sessionId: z.string().min(1) });
const ErrorResponseSchema = z.object({ error: z.string() });

const TOKEN_ERRORS: Record<number, string> = {
  401: "Sign in to start an interview.",
  403: "You've reached today's interview limit. Try again later.",
  409: "You already have an interview in progress. End it in the other tab first.",
  429: "Too many attempts. Wait a minute and try again.",
  502: "The voice service is unavailable right now. Try again in a moment.",
};

async function requestToken(category: string): Promise<z.infer<typeof TokenResponseSchema>> {
  const response = await fetch("/api/conversation-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ category }),
  });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const serverMessage = ErrorResponseSchema.safeParse(body);
    throw new Error(
      TOKEN_ERRORS[response.status] ??
        (serverMessage.success ? serverMessage.data.error : "Could not start the interview."),
    );
  }
  const parsed = TokenResponseSchema.safeParse(body);
  if (!parsed.success) throw new Error("Could not start the interview.");
  return parsed.data;
}

// Fire-and-forget session bookkeeping. keepalive lets /end finish even if the
// tab is closing. A failure only affects stats: the server expires stale rows.
function postSession(sessionId: string, action: "start" | "end", body?: unknown) {
  fetch(`/api/sessions/${encodeURIComponent(sessionId)}/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    keepalive: action === "end",
  }).catch((error: unknown) => console.error(`[session ${action}]`, error));
}

function InterviewInner({ categories }: InterviewProps) {
  const [selected, setSelected] = useState(categories[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  // The server-side session for the current call, and whether it connected.
  const sessionIdRef = useRef<string | null>(null);
  const connectedRef = useRef(false);

  // Ends the server session once: completed if it connected, failed (quota
  // released) if it never did.
  const releaseSession = () => {
    const sessionId = sessionIdRef.current;
    sessionIdRef.current = null;
    connectedRef.current = false;
    if (sessionId) postSession(sessionId, "end");
  };

  const conversation = useConversation({
    onConnect: ({ conversationId }) => {
      setError(null);
      connectedRef.current = true;
      const sessionId = sessionIdRef.current;
      if (sessionId) postSession(sessionId, "start", { conversationId });
    },
    onDisconnect: () => releaseSession(),
    onError: (message) => {
      setError(message);
      // A failed connect may not fire onDisconnect: release the reservation.
      if (!connectedRef.current) releaseSession();
    },
  });

  const idle =
    !requesting && (conversation.status === "disconnected" || conversation.status === "error");

  const start = async () => {
    setError(null);
    // Send only an id from the server-provided list, never free text: the
    // value is inserted into the agent's system prompt.
    const category = categories.find((c) => c.id === selected);
    if (!category) {
      setError("Pick a category first.");
      return;
    }
    // Mic first, so a denied permission doesn't use up a session.
    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError("Microphone access is needed for the interview. Allow it in your browser and try again.");
      return;
    }

    setRequesting(true);
    try {
      const { token, sessionId } = await requestToken(category.id);
      sessionIdRef.current = sessionId;
      connectedRef.current = false;
      conversation.startSession({
        conversationToken: token,
        connectionType: "webrtc",
        dynamicVariables: { category: category.id },
      });
    } catch (e) {
      releaseSession();
      setError(e instanceof Error ? e.message : "Could not start the interview.");
    } finally {
      setRequesting(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-xl space-y-6 p-8">
      <h1 className="text-2xl font-semibold">Voice mock interview</h1>

      <fieldset disabled={!idle} className="space-y-2 disabled:opacity-60">
        <legend className="mb-2 font-medium">Pick a category</legend>
        {categories.map((c) => (
          <label key={c.id} className="flex items-center gap-2">
            <input
              type="radio"
              name="category"
              value={c.id}
              checked={selected === c.id}
              onChange={() => setSelected(c.id)}
            />
            {c.label}
          </label>
        ))}
      </fieldset>

      <div className="space-y-1">
        <p>Status: {requesting ? "requesting token" : conversation.status}</p>
        <p>Agent speaking: {conversation.isSpeaking ? "yes 🗣️" : "no 👂"}</p>
      </div>

      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button onClick={start} disabled={!idle} className="border px-4 py-2 disabled:opacity-50">
          Start interview
        </button>
        <button
          onClick={() => conversation.endSession()}
          disabled={idle || requesting}
          className="border px-4 py-2 disabled:opacity-50"
        >
          End
        </button>
      </div>
    </main>
  );
}
