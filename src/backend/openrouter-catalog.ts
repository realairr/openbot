// Fork: OpenRouter's live model catalog.
//
// Pi's own list of OpenRouter models lags behind OpenRouter: a model that opens for free (or a new
// paid one) is missing until Pi ships a new catalog. Every few hours OpenBot reads OpenRouter's
// public list and adds the models that Pi does not know to `models.json`, which Pi merges into the
// provider. Existing entries are never replaced, so Pi's own metadata and the fork's routing
// preferences stay as they are.

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Option, Schema } from "effect";
import { piAgentDirectory } from "./process-confinement";

const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models";
const OPENROUTER_TIMEOUT_MS = 15_000;
const MODELS_FILE = "models.json";
const PI_STORE_FILE = "models-store.json";

type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;
interface JsonObject {
  [key: string]: JsonValue;
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function objectAt(value: JsonValue | undefined): JsonObject | undefined {
  return isObject(value) ? value : undefined;
}

async function readJson(path: string): Promise<JsonObject | null> {
  const raw = await readFile(path, "utf8").catch(() => null);
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return isObject(parsed) ? parsed : null;
}

/** The ids Pi already lists for OpenRouter. Without its cache the sync does nothing. */
async function piModelIds(directory: string): Promise<Set<string> | null> {
  const store = objectAt((await readJson(join(directory, PI_STORE_FILE)))?.openrouter);
  const models = store?.models;
  if (!Array.isArray(models)) return null;
  const ids = new Set<string>();
  for (const model of models) {
    const id = objectAt(model)?.id;
    if (typeof id === "string") ids.add(id);
  }
  return ids;
}

const LiveModel = Schema.Struct({
  id: Schema.String,
  name: Schema.optional(Schema.String),
  context_length: Schema.optional(Schema.Number),
  supported_parameters: Schema.optional(Schema.Array(Schema.String)),
  architecture: Schema.optional(
    Schema.Struct({
      input_modalities: Schema.optional(Schema.Array(Schema.String)),
      output_modalities: Schema.optional(Schema.Array(Schema.String)),
    }),
  ),
  pricing: Schema.optional(
    Schema.Struct({
      prompt: Schema.optional(Schema.String),
      completion: Schema.optional(Schema.String),
      input_cache_read: Schema.optional(Schema.String),
      input_cache_write: Schema.optional(Schema.String),
    }),
  ),
  top_provider: Schema.optional(
    Schema.NullOr(Schema.Struct({ max_completion_tokens: Schema.optional(Schema.NullOr(Schema.Number)) })),
  ),
});

const LiveCatalog = Schema.Struct({ data: Schema.Array(LiveModel) });

type LiveModel = typeof LiveModel.Type;

function millionPrice(value: string | undefined): number {
  const numeric = value === undefined || value.trim() === "" ? Number.NaN : Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  // Prices come as a per-token string; round so 0.0000001 per token reads as 0.1 per million.
  return Math.round(numeric * 1_000_000 * 1_000_000) / 1_000_000;
}

const EMBER_MODEL = /^meta\/muse-ember(?:-1(?:\.\d+)?(?:-\d+)?)?(?::free)?$/u;
const EMBER_THINKING_LEVELS = { xhigh: "xhigh", max: "max" };

/** One `models.json` entry for a live OpenRouter model, in the shape Pi documents. */
function catalogEntry(model: LiveModel): JsonObject | null {
  const { id } = model;
  if (id.endsWith(":batch")) return null;
  const outputs = model.architecture?.output_modalities ?? [];
  if (outputs.length > 0 && !outputs.includes("text")) return null;
  const parameters = model.supported_parameters ?? [];
  // An agent needs tool calls; without them the model cannot answer in OpenBot at all.
  if (parameters.length > 0 && !parameters.includes("tools")) return null;
  const context = model.context_length && model.context_length > 0 ? model.context_length : 128_000;
  const reportedMax = model.top_provider?.max_completion_tokens;
  const maxTokens = reportedMax && reportedMax > 0 ? Math.min(reportedMax, context) : Math.min(context, 32_768);
  const reasoning = parameters.includes("reasoning") || parameters.includes("include_reasoning");
  const pricing = model.pricing;
  return {
    id,
    name: model.name ?? id,
    reasoning,
    ...(reasoning && EMBER_MODEL.test(id) ? { thinkingLevelMap: EMBER_THINKING_LEVELS } : {}),
    input: ["text", ...((model.architecture?.input_modalities ?? []).includes("image") ? ["image"] : [])],
    cost: {
      input: millionPrice(pricing?.prompt),
      output: millionPrice(pricing?.completion),
      cacheRead: millionPrice(pricing?.input_cache_read),
      cacheWrite: millionPrice(pricing?.input_cache_write),
    },
    contextWindow: Math.round(context),
    maxTokens: Math.round(maxTokens),
    ...(reasoning ? { compat: { thinkingFormat: "openrouter" } } : {}),
  };
}

async function writeJson(path: string, value: JsonObject): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temporary, path);
}

type CatalogRequest = (
  url: string,
  init: { signal: AbortSignal; headers: Record<string, string> },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Adds the OpenRouter models that Pi does not list. Returns how many entries it added. */
export async function syncOpenRouterCatalog(
  env: NodeJS.ProcessEnv = process.env,
  request: CatalogRequest = (url, init) => fetch(url, init),
): Promise<number> {
  const directory = piAgentDirectory(env);
  const known = await piModelIds(directory);
  if (!known) return 0;
  const response = await request(OPENROUTER_MODELS_URL, {
    signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS),
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error(`OpenRouter models answered HTTP ${response.status}.`);
  const decoded = Option.getOrNull(Schema.decodeUnknownOption(LiveCatalog)(await response.json()));
  if (!decoded) return 0;

  const path = join(directory, MODELS_FILE);
  const document = (await readJson(path)) ?? {};
  const providers = objectAt(document.providers) ?? {};
  const openrouter = objectAt(providers.openrouter) ?? {};
  const existing = Array.isArray(openrouter.models) ? openrouter.models : [];
  let updated = false;
  for (const value of existing) {
    const entry = objectAt(value);
    if (
      entry &&
      typeof entry.id === "string" &&
      EMBER_MODEL.test(entry.id) &&
      entry.reasoning === true &&
      entry.thinkingLevelMap === undefined
    ) {
      entry.thinkingLevelMap = EMBER_THINKING_LEVELS;
      updated = true;
    }
  }
  const present = new Set<string>();
  for (const entry of existing) {
    const id = objectAt(entry)?.id;
    if (typeof id === "string") present.add(id);
  }
  const added: JsonObject[] = [];
  for (const model of decoded.data) {
    if (known.has(model.id) || present.has(model.id)) continue;
    const entry = catalogEntry(model);
    if (!entry) continue;
    present.add(model.id);
    added.push(entry);
  }
  if (added.length === 0 && !updated) return 0;
  openrouter.models = [...existing, ...added];
  providers.openrouter = openrouter;
  document.providers = providers;
  await writeJson(path, document);
  return added.length;
}
