import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable, Writable } from "node:stream";
import { type Client, ClientSideConnection, ndJsonStream } from "@agentclientprotocol/sdk";
import { Effect, Scope } from "effect";
import { AcpConfiguration } from "../src/backend/acp-configuration";

const OUT = resolve(import.meta.dirname, "../.openbot-build/cursor-effort-discovery-e2e");
const EXPECTED: Record<string, string[]> = {
  "claude-opus-5-5": ["low", "medium", "high", "xhigh", "max"],
  "claude-opus-5": ["low", "medium", "high", "xhigh", "max"],
  "claude-sonnet-5": ["low", "medium", "high", "xhigh", "max"],
  "claude-sonnet-5-5": ["low", "medium", "high", "xhigh", "max"],
  "deepseek-v41-flash-1017": ["none", "low", "medium", "high", "max"],
  "gemini-3.8-flash": ["low", "medium", "high"],
  "gpt-6.2-sol": ["low", "medium", "high", "xhigh", "max"],
  "grok-4.7": ["low", "medium", "high", "xhigh"],
  "muse-spark-1.3": ["minimal", "low", "medium", "high", "xhigh", "max"],
};
const NO_EFFORTS = ["claude-opus-4-5", "claude-sonnet-4", "composer-2.5", "default"];

interface CheckedModel {
  id: string;
  supportedReasoningEfforts: string[];
  reasoningEffortConfigurable: boolean;
  defaultReasoningEffort: string;
}

function failuresOf(models: CheckedModel[]): string[] {
  const byId = new Map(models.map((model) => [model.id, model]));
  const failures: string[] = [];
  for (const [id, efforts] of Object.entries(EXPECTED)) {
    const model = byId.get(id);
    if (!model?.reasoningEffortConfigurable || model.supportedReasoningEfforts.join(",") !== efforts.join(",")) {
      failures.push(`${id}: got [${model?.supportedReasoningEfforts.join(",") ?? "missing"}]`);
    }
  }
  for (const id of NO_EFFORTS) {
    if (byId.get(id)?.reasoningEffortConfigurable) failures.push(`${id}: must offer no efforts`);
  }
  return failures;
}

async function findRuntime(): Promise<{ dir: string; version: string } | null> {
  const root = join(
    process.env.APPDATA ?? join(tmpdir(), "AppData", "Roaming"),
    "OpenBot",
    "provider-runtimes",
    "cursor",
    "win32-x64",
  );
  const names = (await readdir(root).catch(() => [])).sort().reverse();
  for (const name of names) {
    const dir = join(root, name, "bin");
    const present = await Promise.all([
      stat(join(dir, "node.exe")).catch(() => null),
      stat(join(dir, "index.js")).catch(() => null),
    ]);
    if (present.every(Boolean)) return { dir, version: name };
  }
  return null;
}

const client: Client = {
  sessionUpdate: async () => undefined,
  requestPermission: async () => ({ outcome: { outcome: "cancelled" } }),
};

async function main() {
  await mkdir(OUT, { recursive: true });
  const runtime = await findRuntime();
  if (!runtime) {
    const report = { ok: false, error: "Cursor managed runtime not found" };
    await writeFile(join(OUT, "report.json"), JSON.stringify(report, null, 2), "utf8");
    process.stderr.write(`${report.error}\n`);
    return 1;
  }
  const cacheFile = join(OUT, "model-efforts-v1.json");
  await rm(cacheFile, { force: true });
  const cwd = await mkdtemp(join(tmpdir(), "cursor-effort-e2e-"));
  const child = spawn(join(runtime.dir, "node.exe"), [join(runtime.dir, "index.js"), "acp"], {
    cwd,
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stderr.on("data", () => undefined);
  const stream = ndJsonStream(
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: Node and DOM declare the same Web Stream ABI with incompatible generic variance.
    Writable.toWeb(child.stdin) as unknown as WritableStream<Uint8Array>,
    // biome-ignore lint/nursery/noUnsafeTypeAssertion: Node and DOM declare the same Web Stream ABI with incompatible generic variance.
    Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>,
  );
  const connection = new ClientSideConnection(() => client, stream);
  try {
    await connection.initialize({
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: true,
        _meta: { parameterizedModelPicker: true },
      },
      clientInfo: { name: "cursor-effort-discovery-e2e", version: "0.1" },
    });
    const scope = await Effect.runPromise(Scope.make());
    const configuration = new AcpConfiguration({
      connection: () => connection,
      scope: () => scope,
      label: () => "Cursor",
      provider: "cursor",
      requestTimeoutMs: 30_000,
      processWideModel: true,
      probeModelEfforts: true,
      effortCacheFile: cacheFile,
      effortCacheKey: `cursor@${runtime.version}`,
      discoveryCwd: () => cwd,
    });
    const rounds: { durationMs: number; configurable: number; total: number; failures: string[] }[] = [];
    let models: CheckedModel[] = [];
    let failures = ["no round run"];
    const startedAt = Date.now();
    for (let round = 0; round < 24; round += 1) {
      const roundStart = Date.now();
      models = await Effect.runPromise(configuration.discoverModels(30_000));
      failures = failuresOf(models);
      const record = {
        durationMs: Date.now() - roundStart,
        configurable: models.filter((model) => model.reasoningEffortConfigurable).length,
        total: models.length,
        failures,
      };
      rounds.push(record);
      process.stdout.write(
        `round ${round}: ${record.durationMs} ms, ${record.configurable}/${models.length} configurable, ${failures.length} failures\n`,
      );
      if (failures.length === 0) break;
      await new Promise((resolveSleep) => setTimeout(resolveSleep, 5_000));
    }
    const report = {
      ok: failures.length === 0,
      runtimeVersion: runtime.version,
      totalMs: Date.now() - startedAt,
      rounds,
      failures,
      models: models.map((model) => ({
        id: model.id,
        configurable: model.reasoningEffortConfigurable,
        efforts: model.supportedReasoningEfforts,
        defaultEffort: model.defaultReasoningEffort,
      })),
    };
    await writeFile(join(OUT, "report.json"), JSON.stringify(report, null, 2), "utf8");
    process.stdout.write(failures.length === 0 ? "PASS\n" : `FAIL ${failures.join("; ")}\n`);
    return failures.length === 0 ? 0 : 1;
  } finally {
    child.kill();
  }
}

process.exit(await main());
