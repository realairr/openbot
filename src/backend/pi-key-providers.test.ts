import { expect, test } from "bun:test";
import { pathToFileURL } from "node:url";
import { Effect } from "effect";
import { createPiKeyExtension } from "./pi-key-providers";

test("OpenRouter uses the free key and permits collection only for free models", async () => {
  const extension = await Effect.runPromise(
    createPiKeyExtension("openrouter", "paid-test-key", undefined, "free-test-key"),
  );
  type Result = { provider: { data_collection?: string; require_zdr?: boolean } };
  type Handler = (event: unknown, context?: unknown) => Result | Promise<Result>;
  const handlers = new Map<string, Handler>();
  const registered: string[] = [];
  try {
    Object.assign(process.env, extension.environment);
    const module = await import(pathToFileURL(extension.path).href);
    module.default({
      registerProvider: (_name: string, config: { apiKey: string }) => registered.push(config.apiKey),
      on: (name: string, handler: Handler) => handlers.set(name, handler),
    });
    const free = { provider: "openrouter", id: "example/model:free" };
    const paid = { provider: "openrouter", id: "example/model" };
    handlers.get("model_select")?.({ model: free });
    expect(registered.at(-1)).toBe("free-test-key");
    const freePayload = await handlers.get("before_provider_request")?.(
      { payload: { provider: { data_collection: "deny", require_zdr: true } } },
      { model: free },
    );
    expect(freePayload?.provider.data_collection).toBe("allow");
    expect(freePayload?.provider.require_zdr).toBeUndefined();
    handlers.get("model_select")?.({ model: paid });
    expect(registered.at(-1)).toBe("paid-test-key");
    const paidPayload = await handlers.get("before_provider_request")?.(
      { payload: { provider: { data_collection: "deny" } } },
      { model: paid },
    );
    expect(paidPayload?.provider.data_collection).toBe("deny");
  } finally {
    await Effect.runPromise(extension.close());
  }
});
