import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { configure } from "@testing-library/react";
import { convexTest, type TestConvex } from "convex-test";
import { type FunctionReference, getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { vi } from "vitest";
import schema from "../../convex/schema";

/**
 * Runs the real Convex functions behind the real screens. Tests replace `convex/react`
 * with the two hooks below, so several "phones" can share one Family.
 */
const modules = import.meta.glob(["../../convex/**/*.{ts,js}", "!../../convex/**/*.{test,d}.ts"]);

// Waits end as soon as the screen is ready. This only gives a busy computer more time.
configure({ asyncUtilTimeout: 5_000 });

type Args = Record<string, unknown>;

function newBackend(): TestConvex<typeof schema> {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  return t;
}

export class SharedBackend {
  private readonly t = newBackend();
  private readonly listeners = new Set<() => Promise<void>>();
  queryFailure: Error | null = null;
  /** While true, phones hear nothing new. */
  isAsleep = false;

  async query(fn: FunctionReference<"query">, args: Args): Promise<unknown> {
    if (this.queryFailure) throw this.queryFailure;
    return await this.t.query(fn, args);
  }

  async mutation(fn: FunctionReference<"mutation">, args: Args): Promise<unknown> {
    try {
      return await this.t.mutation(fn, args);
    } catch (error) {
      // convex-test hands error data back as JSON text; the real client parses it.
      if (error instanceof ConvexError && typeof error.data === "string") {
        throw new ConvexError(JSON.parse(error.data));
      }
      throw error;
    } finally {
      // Like the real client: screens show the change before the caller hears it worked.
      await this.push();
    }
  }

  /** Turns every Proposal into one from before Gap Objects were kept. */
  async forgetGaps(): Promise<void> {
    await this.t.run(async (ctx) => {
      for (const { _id } of await ctx.db.query("proposals").collect()) {
        await ctx.db.patch("proposals", _id, { gapObjectIds: undefined });
      }
    });
  }

  /** Runs what the server scheduled for this time and pushes the changes. Needs fake timers. */
  async passTime(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    await this.t.finishInProgressScheduledFunctions();
    await this.push();
  }

  private async push(): Promise<void> {
    if (this.isAsleep) return;
    await Promise.all([...this.listeners].map((notify) => notify()));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  /** What outside services answer, by function name, because tests must never reach them. */
  readonly answers = new Map<string, (args: Args) => Promise<unknown>>();

  async action(fn: FunctionReference<"action">, args: Args): Promise<unknown> {
    const answer = this.answers.get(getFunctionName(fn));
    if (!answer) throw new Error(`Give ${getFunctionName(fn)} an answer first`);
    return await answer(args);
  }

  /** Stands in for the browser's `fetch`, for requests to the server's own address. */
  readonly fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const { pathname, search } = new URL(url);
    // Deployed, our routes live under /api. convex-test serves them without it.
    return await this.t.fetch(pathname.replace(/^\/api/, "") + search, { headers: init?.headers });
  };

  onChange(notify: () => Promise<void>): () => void {
    this.listeners.add(notify);
    return () => this.listeners.delete(notify);
  }
}

export const BackendContext = createContext<SharedBackend | null>(null);

function useBackend(): SharedBackend {
  const backend = useContext(BackendContext);
  if (!backend) throw new Error("Wrap the screen in BackendContext");
  return backend;
}

export function useQuery(fn: FunctionReference<"query">, args: Args): unknown {
  const backend = useBackend();
  const key = JSON.stringify(args);
  const [result, setResult] = useState<{ value?: unknown; error?: unknown }>({});

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const next = await backend.query(fn, JSON.parse(key) as Args).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
      if (isCurrent) setResult(next);
    };
    void load();
    const stop = backend.onChange(load);
    return () => {
      isCurrent = false;
      stop();
    };
    // `api.x.y` is a new proxy on every access, so it cannot be a dependency, here and below.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [backend, key]);

  if (result.error) throw result.error;
  return result.value;
}

export function useAction(fn: FunctionReference<"action">) {
  const backend = useBackend();
  // oxlint-disable-next-line react/exhaustive-deps
  return useCallback((args: Args) => backend.action(fn, args), [backend]);
}

export function useMutation(fn: FunctionReference<"mutation">) {
  const backend = useBackend();
  // oxlint-disable-next-line react/exhaustive-deps
  return useCallback((args: Args) => backend.mutation(fn, args), [backend]);
}
