// Small helpers for route handlers. Errors are always `{ error: string }` JSON
// with no stack traces or upstream details.

export function jsonError(
  status: number,
  error: string,
  headers?: Record<string, string>,
): Response {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

// The request body as unknown JSON, or undefined if it isn't valid JSON.
// Callers validate the result with Zod.
export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}
