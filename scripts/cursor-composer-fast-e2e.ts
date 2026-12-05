import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { AcpAgentClient } from "../src/backend/acp-client";
import { CURSOR_ACP_FLAVOR } from "../src/backend/acp-flavor";
import { AgentStore } from "../src/backend/agent-store";
import { runCauseEffect } from "../src/backend/effect-boundary";
import { OpenBotDatabase } from "../src/backend/openbot-database";
import { installFakeAgent, readJsonl, runTurn, startThread, stopClients } from "./provider-fakes/host";

const output = resolve(".openbot-build/cursor-composer-fast-e2e");
await mkdir(output, { recursive: true });
const run = await mkdtemp(join(output, "run-"));
const log = join(run, "requests.jsonl");
const executable = join(run, process.platform === "win32" ? "cursor-agent.cmd" : "cursor-agent");
const env = { FAKE_LOG: log, FAKE_MISSING: "cursor" };
if (process.platform === "win32") {
  const fake = resolve(import.meta.dirname, "provider-fakes/agents/conformance.ts");
  await writeFile(executable, `@echo off\r\n"${process.execPath}" "${fake}" %*\r\n`);
} else {
  await installFakeAgent(executable, "conformance", env);
}
const client = new AcpAgentClient({ executable, source: "managed", version: "1.0.0" }, 10_000, {
  provider: "cursor",
  flavor: CURSOR_ACP_FLAVOR,
  argv: ["acp"],
  env,
  signInMessage: "Sign in.",
});
const profile = join(run, "profile");
const home = join(run, "home");
let database = new OpenBotDatabase(profile);
let store = new AgentStore(profile, home, database);
async function reopenStore(): Promise<void> {
  database.close();
  database = new OpenBotDatabase(profile);
  store = new AgentStore(profile, home, database);
  await runCauseEffect(store.initialize());
}
client.start();
try {
  await runCauseEffect(store.initialize());
  const agent = await runCauseEffect(
    store.createAgent({ name: "Composer", description: "", avatarSeed: "cursor-speed", avatarHue: null }),
  );
  const cursor = { ...agent, provider: "cursor" as const, model: "composer-2", fastMode: true };
  database.replaceAgents("cursor-speed:pre-upgrade", [cursor], "agent.updated");
  await reopenStore();
  assert.equal(database.listAgents().find((stored) => stored.id === agent.id)?.fastMode, true);
  assert.equal(store.get(agent.id)?.fastMode, false);

  const thread = await startThread(client, { cwd: run, model: "fake-alpha" });
  const defaults = await readJsonl<{ event: string; configId?: string; value?: string }>(log);
  assert.ok(defaults.some((entry) => entry.event === "set" && entry.configId === "fast" && entry.value === "false"));
  const standard = await runTurn(client, thread, {
    text: "standard",
    sessionSettings: { fast: "true" },
    cursorFastMode: store.get(agent.id)?.fastMode === true,
  });
  await runCauseEffect(store.updateAgent({ agentId: agent.id, fastMode: true, cursorComposerFastOptIn: true }));
  await reopenStore();
  assert.equal(store.get(agent.id)?.fastMode, true);
  const fast = await runTurn(client, thread, { text: "fast", cursorFastMode: store.get(agent.id)?.fastMode === true });
  await runCauseEffect(store.updateAgent({ agentId: agent.id, fastMode: false, cursorComposerFastOptIn: false }));
  await reopenStore();
  assert.equal(store.get(agent.id)?.fastMode, false);
  const restored = await runTurn(client, thread, {
    text: "standard again",
    cursorFastMode: store.get(agent.id)?.fastMode === true,
  });
  assert.deepEqual([standard.status, fast.status, restored.status], ["completed", "completed", "completed"]);
  const trace = await readJsonl<{ event: string; fast?: string }>(log);
  const modes = trace.filter((entry) => entry.event === "prompt").map((entry) => entry.fast);
  assert.deepEqual(modes, ["false", "true", "false"]);
  await writeFile(join(run, "report.json"), JSON.stringify({ passed: true, modes }, null, 2));
  process.stdout.write(`Cursor mode test passed. Report: ${join(run, "report.json")}\n`);
} finally {
  database.close();
  await stopClients([client]);
}
