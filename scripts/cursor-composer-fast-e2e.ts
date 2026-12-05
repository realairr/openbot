import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { AcpAgentClient } from "../src/backend/acp-client";
import { CURSOR_ACP_FLAVOR } from "../src/backend/acp-flavor";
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
client.start();
try {
  const thread = await startThread(client, { cwd: run, model: "fake-alpha" });
  const defaults = await readJsonl<{ event: string; configId?: string; value?: string }>(log);
  assert.ok(defaults.some((entry) => entry.event === "set" && entry.configId === "fast" && entry.value === "false"));
  const standard = await runTurn(client, thread, { text: "standard", sessionSettings: { fast: "true" } });
  const fast = await runTurn(client, thread, { text: "fast", cursorFastMode: true });
  const restored = await runTurn(client, thread, { text: "standard again", cursorFastMode: false });
  assert.deepEqual([standard.status, fast.status, restored.status], ["completed", "completed", "completed"]);
  const trace = await readJsonl<{ event: string; fast?: string }>(log);
  const modes = trace.filter((entry) => entry.event === "prompt").map((entry) => entry.fast);
  assert.deepEqual(modes, ["false", "true", "false"]);
  await writeFile(join(run, "report.json"), JSON.stringify({ passed: true, modes }, null, 2));
  process.stdout.write(`Cursor mode test passed. Report: ${join(run, "report.json")}\n`);
} finally {
  await stopClients([client]);
}
