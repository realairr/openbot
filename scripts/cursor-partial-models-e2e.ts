import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { AgentClient } from "../src/backend/agent-client";
import type { AgentCliInfo } from "../src/backend/cli";
import { NO_PROVIDER_CREDENTIALS, requireProviderDriver } from "../src/backend/provider-drivers";
import { installFakeAgent, readJsonl, runTurn, startThread, stopClients, type TurnResult } from "./provider-fakes/host";

const OUT = resolve(import.meta.dirname, "../.openbot-build/cursor-partial-models-e2e");
const HIDDEN = "composer-2.5";

interface FakeEntry {
  method: string;
  modelId?: string;
  configId?: string;
  value?: string;
}

interface Report {
  passed: boolean;
  hiddenModelTurn: TurnResult | null;
  unknownModelError: string;
  entries: FakeEntry[];
}

const root = await mkdtemp(join(tmpdir(), "openbot-cursor-partial-models-e2e-"));
const report: Report = { passed: false, hiddenModelTurn: null, unknownModelError: "", entries: [] };
const clients: AgentClient[] = [];

try {
  const workspace = join(root, "workspace");
  await mkdir(workspace);
  const log = join(root, "sets.jsonl");
  const fake = join(root, "cursor", "cursor-agent");
  await installFakeAgent(fake, "cursor-partial-models", {});
  const executable = process.platform === "win32" ? `${fake}.cmd` : fake;
  if (process.platform === "win32") {
    const agent = resolve(import.meta.dirname, "provider-fakes", "agents", "cursor-partial-models.ts");
    await writeFile(
      executable,
      ["@echo off", `set "FAKE_LOG=${log}"`, `"${process.execPath}" "${agent}" %*`, ""].join("\r\n"),
    );
  }
  const cli: AgentCliInfo = { executable, version: "2026.12.04-3564be9", source: "managed" };
  const client = requireProviderDriver("cursor").createClient(cli, 10_000, NO_PROVIDER_CREDENTIALS);
  clients.push(client);
  client.start();

  // The session lists only LISTED, but the catalog serves HIDDEN too, so the turn must run.
  const thread = await startThread(client, { cwd: workspace, model: HIDDEN });
  report.hiddenModelTurn = await runTurn(client, thread, { model: HIDDEN, text: "ping" });
  assert.equal(report.hiddenModelTurn.status, "completed", "The turn on the unlisted model completes.");
  assert.equal(report.hiddenModelTurn.reply, `Model: ${HIDDEN}`, "The turn runs on the model it asked for.");

  // A model that neither the session nor the agent accepts still reports that it is not offered.
  const unknown = "no-such-model";
  report.unknownModelError = await runTurn(client, thread, { model: unknown, text: "ping" })
    .then((turn) => turn.error ?? "")
    .catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
  assert.match(report.unknownModelError, /does not offer/i, "A rejected model still reports that it is not offered.");

  report.entries = await readJsonl<FakeEntry>(log);
  assert.ok(
    report.entries.some((entry) => entry.method === "session/set_model" && entry.modelId === HIDDEN),
    "The unlisted model is set through session/set_model.",
  );
  report.passed = true;
} finally {
  await stopClients(clients);
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await rm(root, { recursive: true, force: true });
}
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
