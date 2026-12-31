import { Effect, Option, Schema } from "effect";
import type { AccountRateLimitsReadResult } from "./protocol";

const MISTRAL_PARTITION = "persist:openbot-mistral-usage";
const MISTRAL_CHAT_URL = "https://chat.mistral.ai/";
const MISTRAL_BUDGET_INPUT = JSON.stringify({ 0: { json: null, meta: { values: ["undefined"], v: 1 } } });
const MISTRAL_BUDGET_URL = `${MISTRAL_CHAT_URL}api/trpc/billing.budget?batch=1&input=${encodeURIComponent(MISTRAL_BUDGET_INPUT)}`;
const MISTRAL_USAGE_TIMEOUT_MS = 10_000;
const MONTH_MINS = 43_200;

const NO_USAGE: AccountRateLimitsReadResult = { rateLimits: null, rateLimitsByLimitId: null };

const Budget = Schema.Tuple([
  Schema.Struct({
    result: Schema.Struct({
      data: Schema.Struct({
        json: Schema.Struct({
          usage_percentage: Schema.Finite,
          reset_at: Schema.String,
        }),
      }),
    }),
  }),
]);

class MistralWebUsageFailed extends Schema.TaggedError<MistralWebUsageFailed>()("MistralWebUsageFailed", {
  cause: Schema.Defect(),
}) {}

let loginPrompted = false;

async function mistralSession() {
  const { session } = await import("electron");
  const target = session.fromPartition(MISTRAL_PARTITION, { cache: true });
  target.setUserAgent(target.getUserAgent().replace(/\sElectron\/\S+/, ""));
  return target;
}

async function openLoginWindow(): Promise<void> {
  if (loginPrompted) return;
  loginPrompted = true;
  const { BrowserWindow } = await import("electron");
  const window = new BrowserWindow({
    width: 520,
    height: 760,
    autoHideMenuBar: true,
    webPreferences: { partition: MISTRAL_PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  await window.loadURL(MISTRAL_CHAT_URL).catch(() => undefined);
}

const promptLogin = Effect.tryPromise({
  try: openLoginWindow,
  catch: (cause) => new MistralWebUsageFailed({ cause }),
}).pipe(Effect.ignore);

const readBudget = Effect.fn("Mistral.readWebUsage")(function* () {
  const response = yield* Effect.tryPromise({
    try: async (signal) => {
      const target = await mistralSession();
      return target.fetch(MISTRAL_BUDGET_URL, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(MISTRAL_USAGE_TIMEOUT_MS)]),
      });
    },
    catch: (cause) => new MistralWebUsageFailed({ cause }),
  }).pipe(Effect.tapError(() => promptLogin));
  if (response.status === 401 || response.status === 403) {
    yield* promptLogin;
    return NO_USAGE;
  }
  if (!response.ok) return NO_USAGE;
  const body = yield* Effect.tryPromise({
    try: (): Promise<unknown> => response.json(),
    catch: (cause) => new MistralWebUsageFailed({ cause }),
  });
  const decoded = Option.getOrNull(Schema.decodeUnknownOption(Budget)(body));
  if (!decoded) {
    yield* promptLogin;
    return NO_USAGE;
  }
  const { usage_percentage, reset_at } = decoded[0].result.data.json;
  const resetsAt = Date.parse(reset_at);
  return {
    rateLimits: {
      limitId: "mistral",
      primary: {
        usedPercent: Math.min(100, Math.max(0, usage_percentage)),
        windowDurationMins: MONTH_MINS,
        resetsAt: Number.isFinite(resetsAt) ? resetsAt / 1_000 : null,
      },
      secondary: null,
    },
    rateLimitsByLimitId: null,
  } satisfies AccountRateLimitsReadResult;
});

export const readMistralWebUsage = () => readBudget().pipe(Effect.orElseSucceed(() => NO_USAGE));
