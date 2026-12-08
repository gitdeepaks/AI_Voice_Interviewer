import { Suspense } from "react";
import { Show } from "@clerk/nextjs";
import { getCategoryOptions } from "@/lib/questions.server";
import Interview from "./interview";

export default function Home() {
  // Server component: reads the question bank and passes only ids and labels.
  // <Show> reads the session, so it sits in Suspense (cacheComponents).
  return (
    <Suspense>
      <Show when="signed-in">
        <Interview categories={getCategoryOptions()} />
      </Show>
      <Show when="signed-out">
        <main className="mx-auto w-full max-w-xl space-y-4 p-8">
          <h1 className="text-2xl font-semibold">Voice mock interview</h1>
          <p>Sign in to start a practice interview.</p>
        </main>
      </Show>
    </Suspense>
  );
}
