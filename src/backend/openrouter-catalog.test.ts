import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { syncOpenRouterCatalog } from "./openrouter-catalog";

function liveModel(id: string, supported: string[] = ["tools", "reasoning"]) {
  return {
    id,
    name: `Name ${id}`,
    context_length: 1_000_000,
    architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] },
    supported_parameters: supported,
    pricing: { prompt: "0", completion: "0", input_cache_read: "0.0000001" },
    top_provider: { max_completion_tokens: 65_536 },
  };
}

async function fixture(): Promise<{ env: NodeJS.ProcessEnv; directory: string }> {
  const directory = await mkdtemp(join(tmpdir(), "openbot-openrouter-catalog-"));
  await writeFile(
    join(directory, "models-store.json"),
    JSON.stringify({ openrouter: { models: [{ id: "known/model" }] } }),
  );
  return { env: { PI_CODING_AGENT_DIR: directory }, directory };
}

const request = (models: unknown[]) => async () => ({ ok: true, status: 200, json: async () => ({ data: models }) });

test("adds the models Pi does not list and skips what it already has", async () => {
  const { env, directory } = await fixture();
  const added = await syncOpenRouterCatalog(
    env,
    request([
      liveModel("known/model"),
      liveModel("meta/muse-ember-1.1:free"),
      liveModel("meta/muse-glimmer-30b:batch"),
      liveModel("image/only", ["max_tokens"]),
    ]),
  );
  expect(added).toBe(1);
  const saved = JSON.parse(await readFile(join(directory, "models.json"), "utf8"));
  const entries = saved.providers.openrouter.models;
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({
    id: "meta/muse-ember-1.1:free",
    name: "Name meta/muse-ember-1.1:free",
    reasoning: true,
    thinkingLevelMap: { xhigh: "xhigh", max: "max" },
    input: ["text", "image"],
    contextWindow: 1_000_000,
    maxTokens: 65_536,
    cost: { input: 0, output: 0, cacheRead: 0.1, cacheWrite: 0 },
  });
});

test("repairs existing Ember entries without changing explicit effort settings", async () => {
  const { env, directory } = await fixture();
  const entries = [
    { id: "meta/muse-ember-1.1:free", reasoning: true },
    { id: "meta/muse-ember", reasoning: true, thinkingLevelMap: { max: null } },
  ];
  await writeFile(join(directory, "models.json"), JSON.stringify({ providers: { openrouter: { models: entries } } }));
  expect(await syncOpenRouterCatalog(env, request(entries.map((entry) => liveModel(entry.id))))).toBe(0);
  const saved = JSON.parse(await readFile(join(directory, "models.json"), "utf8"));
  expect(saved.providers.openrouter.models[0].thinkingLevelMap).toEqual({ xhigh: "xhigh", max: "max" });
  expect(saved.providers.openrouter.models[1].thinkingLevelMap).toEqual({ max: null });
});

test("accepts a catalog with null provider output limits", async () => {
  const { env, directory } = await fixture();
  const model = { ...liveModel("meta/muse-ember-1.1:free"), top_provider: { max_completion_tokens: null } };
  expect(await syncOpenRouterCatalog(env, request([model]))).toBe(1);
  const saved = JSON.parse(await readFile(join(directory, "models.json"), "utf8"));
  expect(saved.providers.openrouter.models[0].thinkingLevelMap.max).toBe("max");
});

test("a second sync adds nothing and keeps an existing routing preference", async () => {
  const { env, directory } = await fixture();
  await writeFile(
    join(directory, "models.json"),
    JSON.stringify({
      providers: {
        openrouter: {
          modelOverrides: { "known/model": { compat: { openRouterRouting: { only: ["x"] } } } },
        },
      },
    }),
  );
  const models = [liveModel("meta/muse-ember-1.1:free")];
  await syncOpenRouterCatalog(env, request(models));
  expect(await syncOpenRouterCatalog(env, request(models))).toBe(0);
  const saved = JSON.parse(await readFile(join(directory, "models.json"), "utf8"));
  expect(saved.providers.openrouter.models).toHaveLength(1);
  expect(saved.providers.openrouter.modelOverrides).toEqual({
    "known/model": { compat: { openRouterRouting: { only: ["x"] } } },
  });
});

test("does nothing when Pi has no catalog cache", async () => {
  const directory = await mkdtemp(join(tmpdir(), "openbot-openrouter-catalog-"));
  expect(await syncOpenRouterCatalog({ PI_CODING_AGENT_DIR: directory }, request([liveModel("a/b")]))).toBe(0);
});
