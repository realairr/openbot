import { setSystemTime } from "bun:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AGENT_PROVIDERS, type AgentEvent, type HiddenAgentsSnapshot } from "@openbot/contracts/ipc";
import { TEAM_API_ROUTES } from "@openbot/contracts/team-api-routes";
import {
  AGENT_HIDDEN_CAPABILITY,
  AGENT_HIDDEN_CODECS,
  AGENT_HIDDEN_ROUTES,
  agentHiddenEvent,
} from "@openbot/contracts/team-protocol/agent-hidden-v1";
import { MESSAGE_DELETE_ROUTES } from "@openbot/contracts/team-protocol/message-delete-v1";
import { TEAM_PROTOCOL_V7 } from "@openbot/contracts/team-protocol/v7";
import { TEAM_PROTOCOL_V9 } from "@openbot/contracts/team-protocol/v9";
import { sourceText } from "@openbot/i18n/source";
import { Effect } from "effect";
import type { AgentService as AgentServiceType } from "../src/backend/agent-service";
import type { MailboxStore as MailboxStoreType } from "../src/backend/mailbox-store";
import type { OpenBotDatabase as OpenBotDatabaseType } from "../src/backend/openbot-database";
import { readJsonLines } from "./complete-lines";
import { type E2eStep, makeStep } from "./e2e-report";
import { stubElectron } from "./electron-stub";
import { fakeCodexProgram } from "./provider-fakes/codex-app-server";
import { idleAgentBrowser, idleTeamBrowser } from "./provider-fakes/host";
import {
  createTeamApiCall,
  login,
  nextMessage,
  openEventScope,
  record,
  stopTeamApiHost,
  text,
} from "./team-api-test-client";
import { waitFor } from "./wait-for";

const OUT = resolve(import.meta.dirname, "../.openbot-build/agent-hide-restore-e2e");
const HOST_VERSION = "0.0.0-e2e";
const OWNER = { username: "owner-user", password: "owner-password-123" };
const MEMBER = { username: "member-user", password: "member-password-123" };
const STEP_DEADLINE_MS = 30_000;
const DAY = "2031-05-05";
const at = (time: string) => new Date(`${DAY}T${time}:00.000Z`);

const root = await mkdtemp(join(tmpdir(), "openbot-agent-hide-"));
const userData = join(root, "user-data");
const home = join(root, "home");
const fakeCodex = join(root, process.platform === "win32" ? "codex.cmd" : "codex");
const fakeLog = join(root, "codex.jsonl");

process.env.HOME = home;
process.env.CODEX_HOME = join(home, ".codex");
process.env.OPENBOT_CODEX_PATH = fakeCodex;
mkdirSync(home, { recursive: true });

const FAKE_CODEX = fakeCodexProgram({
  logPath: fakeLog,
  setup: `
threads = process.pid * 1000;
turns = process.pid * 1000;`,
  cases: `
    case "turn/start": {
      const turnId = startTurn(message);
      log({ threadId: params.threadId, turnId, text: inputText(message) });
      return setTimeout(() => finish(params.threadId, turnId), 20);
    }`,
});
if (process.platform === "win32") {
  await writeFile(join(root, "codex.cjs"), FAKE_CODEX);
  await writeFile(fakeCodex, '@node "%~dp0codex.cjs" %*\r\n');
} else {
  await writeFile(fakeCodex, FAKE_CODEX, { mode: 0o755 });
}

const { AgentService } = await import("../src/backend/agent-service");
const { AgentStore } = await import("../src/backend/agent-store");
const { runCauseEffect } = await import("../src/backend/effect-boundary");
const { MailboxStore } = await import("../src/backend/mailbox-store");
const { OpenBotDatabase } = await import("../src/backend/openbot-database");
const { SidebarLayoutStore } = await import("../src/backend/sidebar-layout-store");

stubElectron("agent-hide-electron-boundary", HOST_VERSION);

const { TeamApiServer } = await import("../src/main/team-api-server");
const { TeamStore } = await import("../src/main/team-store");

const report: { passed: boolean; unverified: string[]; steps: E2eStep[] } = {
  passed: false,
  unverified: [
    "A real provider. A fake Codex app-server answers each turn.",
    "A profile that a released version wrote. The first host of this check makes the hidden agent and writes no receipt of the one-time routine step.",
  ],
  steps: [],
};

const step = makeStep(report.steps, { deadlineMs: STEP_DEADLINE_MS });

interface Host {
  database: OpenBotDatabaseType;
  agents: AgentServiceType;
  mailbox: MailboxStoreType;
  server: InstanceType<typeof TeamApiServer>;
  team: InstanceType<typeof TeamStore>;
  port: number;
  events: AgentEvent[];
}

let host: Host | null = null;
const sockets: WebSocket[] = [];

async function startHost(mode: "app" | "stores-only" = "app"): Promise<Host> {
  const database = new OpenBotDatabase(userData);
  const agentStore = new AgentStore(userData, home, database);
  const mailbox = new MailboxStore(userData, agentStore.sharedRoot, agentStore.database);
  const sidebar = new SidebarLayoutStore(join(userData, "sidebar-layout.json"));
  const team = new TeamStore(join(userData, "openbot-team-server-v2.json"));
  await runCauseEffect(sidebar.initialize());
  await runCauseEffect(team.initialize());
  if (!team.getIdentity()) await runCauseEffect(team.configure("E2E Host", OWNER.username, OWNER.password));
  const agents = new AgentService({
    store: agentStore,
    mailbox,
    browser: idleAgentBrowser,
    sidebarLayout: sidebar,
    preferredProvider: "codex",
    offProviders: AGENT_PROVIDERS.filter((provider) => provider !== "codex"),
    timezone: () => "UTC",
  });
  const events: AgentEvent[] = [];
  agents.on("event", (event) => events.push(event));
  if (mode === "app") await runCauseEffect(agents.initialize());
  else {
    await runCauseEffect(agentStore.initialize());
    await runCauseEffect(mailbox.initialize());
  }
  const server = new TeamApiServer({
    store: team,
    agents,
    mailbox,
    browser: idleTeamBrowser,
    sidebarLayout: sidebar,
    appVersion: HOST_VERSION,
    hiddenAgents: agents,
  });
  const port = await Effect.runPromise(server.start());
  return { database, agents, mailbox, server, team, port, events };
}

async function stopHost(): Promise<void> {
  if (!host) return;
  const stopping = host;
  host = null;
  await stopTeamApiHost(stopping);
}

function current(): Host {
  assert.ok(host, "The host is not running.");
  return host;
}

const call = createTeamApiCall({ port: () => current().port, version: HOST_VERSION, protocol: TEAM_PROTOCOL_V7 });

async function hidden(path: string, token: string, body: unknown): Promise<{ status: number; body: unknown }> {
  const codec = AGENT_HIDDEN_CODECS.get(path);
  assert.ok(codec, `No agent-hidden-v1 codec for ${path}.`);
  codec.request(body);
  const response = await call("POST", path, { token, body });
  return { status: response.status, body: codec.response(response.status, response.body) };
}

function hiddenIds(body: unknown): string[] {
  const agents = record(body, "hidden agents").agents;
  assert.ok(Array.isArray(agents));
  return agents.map((agent) => text(record(agent, "hidden agent").agentId, "agent id"));
}

async function openEvents(token: string): Promise<WebSocket> {
  const capabilities = ["agent-runtime-snapshots", AGENT_HIDDEN_CAPABILITY];
  const socket = await openEventScope(current().port, token, capabilities);
  sockets.push(socket);
  return socket;
}

function nextHiddenEvent(socket: WebSocket) {
  return nextMessage(socket, (value) => agentHiddenEvent(value));
}

function snapshotIds(snapshot: HiddenAgentsSnapshot): string[] {
  return snapshot.agents.map((agent) => agent.agentId);
}

const turns = () => readJsonLines<{ threadId: string; turnId: string; text: string }>(fakeLog);

try {
  setSystemTime(at("09:00"));
  host = await startHost("stores-only");
  const ownerToken = await login(call, OWNER);

  const setup = await step(
    "setup: an owner, a member with an event socket, and an agent with a routine",
    async () => {
      const { agents } = current();
      const agent = await runCauseEffect(
        agents.createAgentProfile({
          name: "OpenBot",
          setupGuide: true,
          description: "Checks the logs.",
          avatarSeed: "openbot:face:243",
          avatarHue: null,
        }),
      );
      const invite = await runCauseEffect(current().team.createInvite("member"));
      const joined = await call("POST", TEAM_API_ROUTES.join.server, {
        body: { inviteToken: invite.token, ...MEMBER },
      });
      assert.equal(joined.status, 201, `Join returned ${joined.status}.`);
      const routine = agents.createRoutine(
        {
          agentId: agent.id,
          name: "Hourly log check",
          instruction: "Check the logs.",
          active: true,
          timezone: "UTC",
          schedule: { kind: "custom", expression: "0 * * * *" },
          missedPolicy: "run-once",
        },
        { recordConversationEvent: false },
      );
      assert.equal(routine.trigger.nextRunAt, at("10:00").toISOString());
      const memberToken = await login(call, MEMBER);
      const read = await hidden(AGENT_HIDDEN_ROUTES.read, memberToken, {});
      assert.equal(read.status, 200);
      assert.deepEqual(hiddenIds(read.body), []);
      return { agentId: agent.id, routineId: routine.id, memberToken };
    },
    ({ agentId, routineId }) => ({ agentId, routineId }),
  );
  let socket = await openEvents(setup.memberToken);
  const routineOf = () => current().agents.listRoutines(setup.agentId)[0];
  const runsOf = () => current().agents.listRoutineRuns({ agentId: setup.agentId, routineId: setup.routineId }, true);

  await step("member: cannot hide an agent, and the request changes nothing", async () => {
    const refused = await hidden(AGENT_HIDDEN_ROUTES.set, setup.memberToken, { agentId: setup.agentId, hidden: true });
    assert.equal(refused.status, 403);
    assert.ok(
      JSON.stringify(refused.body).includes(sourceText("error.team.membersCannotHideAgents")),
      "The refusal does not name the reason.",
    );
    assert.deepEqual(snapshotIds(current().agents.listHiddenAgents()), []);
    return { status: refused.status };
  });

  await step("owner: hide reaches the member's socket and the host's events", async () => {
    const before = current().events.length;
    const event = nextHiddenEvent(socket);
    const response = await hidden(AGENT_HIDDEN_ROUTES.set, ownerToken, { agentId: setup.agentId, hidden: true });
    assert.equal(response.status, 200);
    assert.deepEqual(hiddenIds(response.body), [setup.agentId]);
    const received = await event;
    assert.deepEqual(
      received.agents.map((agent) => agent.agentId),
      [setup.agentId],
    );
    const types = current()
      .events.slice(before)
      .map((entry) => entry.type);
    assert.ok(types.includes("hidden-agents-changed") && types.includes("agents-changed"));
    const read = await hidden(AGENT_HIDDEN_ROUTES.read, setup.memberToken, {});
    assert.deepEqual(hiddenIds(read.body), [setup.agentId], "The member does not read the hidden agent.");
    const listed = await call("GET", TEAM_API_ROUTES.agents.all, { token: setup.memberToken });
    assert.equal(listed.status, 200);
    assert.ok(Array.isArray(listed.body));
    assert.ok(
      listed.body.some((agent) => record(agent, "agent").id === setup.agentId),
      "A hidden agent left /v1/agents.",
    );
    assert.equal(routineOf()?.active, true, "The hide turned the routine off.");
    return { hiddenAt: received.agents[0]?.hiddenAt, hostEvents: types };
  });

  await step("owner: hiding again answers the same list and sends no event", async () => {
    const before = current().events.length;
    const response = await hidden(AGENT_HIDDEN_ROUTES.set, ownerToken, { agentId: setup.agentId, hidden: true });
    assert.equal(response.status, 200);
    assert.deepEqual(hiddenIds(response.body), [setup.agentId]);
    assert.equal(current().events.length, before, "A request with no change sent an event.");
    return { unchanged: true };
  });

  await step("update: the routines of an agent hidden by an earlier version go off, and none runs", async () => {
    socket.close();
    await stopHost();
    setSystemTime(at("11:30"));
    host = await startHost();
    const { agents } = current();
    assert.deepEqual(snapshotIds(agents.listHiddenAgents()), [setup.agentId]);
    const read = await hidden(AGENT_HIDDEN_ROUTES.read, setup.memberToken, {});
    assert.equal(read.status, 200, "The member's session did not survive the restart.");
    assert.deepEqual(hiddenIds(read.body), [setup.agentId]);
    assert.equal(routineOf()?.active, false, "The update left the routine on.");
    assert.equal(agents.nextRoutineDueAt(), null, "The timer plans a routine that is off.");
    assert.equal(runsOf().length, 0, "The update made a routine run.");
    assert.equal(turns().length, 0, "The update started a turn.");
    socket = await openEvents(setup.memberToken);
    return { hidden: hiddenIds(read.body), routineActive: routineOf()?.active };
  });

  await step("The owner cannot delete the hidden setup agent from a protocol 7 client", async () => {
    const response = await call("DELETE", TEAM_API_ROUTES.agent.one(setup.agentId), { token: ownerToken });
    assert.equal(response.status, 409);
    assert.deepEqual(snapshotIds(current().agents.listHiddenAgents()), [setup.agentId]);
    assert.equal(
      current()
        .agents.listAgents()
        .find((agent) => agent.id === setup.agentId)?.setupGuide,
      true,
    );
    return { status: response.status };
  });

  await step("hidden: the agent answers a message", async () => {
    const { agents, mailbox } = current();
    const sent = await call("POST", TEAM_API_ROUTES.agent.messages(setup.agentId), {
      token: setup.memberToken,
      body: { text: "Are you there?" },
    });
    assert.ok(sent.status < 300, `A hidden agent refused a message: ${sent.status} ${JSON.stringify(sent.body)}.`);
    const turn = await waitFor(
      "the turn of the message",
      () => turns().find((entry) => entry.text.includes("Are you there?")),
      STEP_DEADLINE_MS,
    );
    const deliveryId = await waitFor(
      "the delivery of the message",
      () => agents.listQueue(setup.agentId).deliveries[0]?.id,
      STEP_DEADLINE_MS,
    );
    const status = await waitFor(
      "the message to end",
      () => {
        const delivery = mailbox.getDelivery(deliveryId)?.delivery;
        return delivery && !["queued", "starting", "running"].includes(delivery.status) ? delivery.status : null;
      },
      STEP_DEADLINE_MS,
    );
    assert.equal(status, "completed", "The turn of the hidden agent did not complete.");
    assert.deepEqual(snapshotIds(agents.listHiddenAgents()), [setup.agentId], "The message put the agent back.");
    return { messageStatus: sent.status, turnId: turn.turnId, delivery: status };
  });

  await step("hidden: the routine that the user turns on again runs at its time", async () => {
    current().agents.updateRoutine(
      { agentId: setup.agentId, routineId: setup.routineId, active: true },
      { recordConversationEvent: false },
    );
    assert.equal(routineOf()?.trigger.nextRunAt, at("12:00").toISOString());
    assert.equal(current().agents.nextRoutineDueAt(), at("12:00").toISOString(), "The timer does not plan it.");
    socket.close();
    await stopHost();
    setSystemTime(at("12:30"));
    const before = turns().length;
    host = await startHost();
    assert.equal(routineOf()?.active, true, "The one-time step ran a second time.");
    const run = await waitFor(
      "the routine run",
      () => runsOf().find((entry) => entry.status === "succeeded"),
      STEP_DEADLINE_MS,
    );
    assert.equal(run.scheduledFor, at("12:00").toISOString());
    const turn = turns().slice(before).at(-1);
    assert.ok(turn?.text.includes("Check the logs."), "The provider did not get the routine.");
    assert.deepEqual(snapshotIds(current().agents.listHiddenAgents()), [setup.agentId]);
    assert.equal(routineOf()?.trigger.nextRunAt, at("13:00").toISOString());
    socket = await openEvents(setup.memberToken);
    return { run: run.status, scheduledFor: run.scheduledFor, turnId: turn?.turnId };
  });

  await step("owner: restore puts the agent back in the list and changes no routine", async () => {
    const { agents } = current();
    const before = routineOf();
    const runs = runsOf().length;
    const started = turns().length;
    const event = nextHiddenEvent(socket);
    const response = await hidden(AGENT_HIDDEN_ROUTES.set, ownerToken, { agentId: setup.agentId, hidden: false });
    assert.equal(response.status, 200);
    assert.deepEqual(hiddenIds(response.body), []);
    assert.deepEqual((await event).agents, []);
    const routine = routineOf();
    assert.ok(routine && before);
    assert.equal(routine.active, true);
    assert.equal(routine.trigger.nextRunAt, before.trigger.nextRunAt, "Restore moved the routine.");
    assert.equal(runsOf().length, runs, "Restore made a routine run.");
    assert.equal(turns().length, started, "Restore started a turn.");
    assert.equal(agents.nextRoutineDueAt(), at("13:00").toISOString());
    return { nextRunAt: routine.trigger.nextRunAt, runs };
  });

  await step("restart: the restore persists", async () => {
    socket.close();
    await stopHost();
    host = await startHost();
    assert.deepEqual(snapshotIds(current().agents.listHiddenAgents()), []);
    assert.equal(
      current()
        .agents.listAgents()
        .find((agent) => agent.id === setup.agentId)?.setupGuide,
      true,
    );
    const read = await hidden(AGENT_HIDDEN_ROUTES.read, setup.memberToken, {});
    assert.deepEqual(hiddenIds(read.body), []);
    return { hidden: [] };
  });

  await step("a new message restores an inactive chat in its original thread", async () => {
    const { agents, database } = current();
    const agent = await runCauseEffect(
      agents.createAgentProfile({
        name: "Dormant chat",
        description: "",
        avatarSeed: "dormant",
        avatarHue: null,
      }),
    );
    async function send(agentId: string, message: string): Promise<void> {
      const sent = await call("POST", TEAM_API_ROUTES.agent.messages(agentId), {
        token: setup.memberToken,
        body: { text: message },
      });
      assert.equal(sent.status, 202, `The message returned ${sent.status}.`);
      const deliveries = record(sent.body, "receipt").deliveries;
      assert.ok(Array.isArray(deliveries));
      const deliveryId = text(record(deliveries[0], "delivery").id, "delivery ID");
      await waitFor(
        "the delivery to complete",
        () => current().mailbox.getDelivery(deliveryId)?.delivery.status === "completed",
      );
    }
    await send(agent.id, "Before inactivity");
    const before = agents.listAgents().find((entry) => entry.id === agent.id);
    assert.ok(before?.threadId && before.updatedAt);

    setSystemTime(new Date("2031-05-09T12:30:00.000Z"));
    const archived = await runCauseEffect(agents.archiveInactiveAgents({ exceptAgentIds: [] }, new Set()));
    assert.deepEqual(snapshotIds(archived), [agent.id]);

    // Earlier builds kept the chat hidden even if a message updated its activity time.
    const legacy = await runCauseEffect(
      agents.createAgentProfile({ name: "Previously hidden", description: "", avatarSeed: "legacy", avatarHue: null }),
    );
    database.replaceAgents(
      "e2e:legacy-inactive-chat",
      database
        .listAgents()
        .map((entry) =>
          entry.id === legacy.id
            ? { ...entry, hiddenAt: "2031-05-08T12:30:00.000Z", updatedAt: "2031-05-08T13:00:00.000Z" }
            : entry,
        ),
      "agent.hidden",
    );

    await stopHost();
    host = await startHost();
    socket = await openEvents(setup.memberToken);
    const visible = nextHiddenEvent(socket);
    await send(agent.id, "After inactivity");
    assert.deepEqual(
      (await visible).agents.map((entry) => entry.agentId),
      [legacy.id],
    );
    const roster = current().agents.listAgents();
    const restored = roster.find((entry) => entry.id === agent.id);
    assert.ok(restored?.updatedAt && restored.updatedAt > before.updatedAt);
    assert.equal(restored.threadId, before.threadId);
    assert.equal(restored.hiddenAt, undefined);
    const legacyVisible = nextHiddenEvent(socket);
    await send(legacy.id, "After the update");
    assert.deepEqual((await legacyVisible).agents, []);
    const read = await hidden(AGENT_HIDDEN_ROUTES.read, setup.memberToken, {});
    assert.deepEqual(hiddenIds(read.body), []);

    socket.close();
    await stopHost();
    host = await startHost();
    assert.deepEqual(snapshotIds(current().agents.listHiddenAgents()), []);
    return { threadId: restored.threadId, legacyRestored: true };
  });

  await step("deleting a message rebuilds the provider session from the remaining chat after a restart", async () => {
    const agent = await runCauseEffect(
      current().agents.createAgentProfile({
        name: "Message deletion",
        description: "",
        avatarSeed: "delete-message",
        avatarHue: null,
      }),
    );
    async function send(message: string): Promise<string> {
      const sent = await call("POST", TEAM_API_ROUTES.agent.messages(agent.id), {
        token: ownerToken,
        body: { text: message },
      });
      assert.equal(sent.status, 202);
      const deliveries = record(sent.body, "receipt").deliveries;
      assert.ok(Array.isArray(deliveries));
      const deliveryId = text(record(deliveries[0], "delivery").id, "delivery ID");
      await waitFor(
        "the delivery to complete",
        () => current().mailbox.getDelivery(deliveryId)?.delivery.status === "completed",
      );
      return deliveryId;
    }
    const kept = "Keep the tangerine checklist";
    const removed = "Forget the periwinkle checklist";
    await send(kept);
    const messageId = await send(removed);
    await stopHost();
    const summariesPath = join(userData, "openbot-compact-summaries-v1.json");
    await writeFile(summariesPath, JSON.stringify({ [agent.id]: removed }));
    host = await startHost();
    const threadId = current()
      .agents.listAgents()
      .find(({ id }) => id === agent.id)?.threadId;
    assert.ok(threadId);
    const previous = current().database.activeProviderSession(threadId, "codex");
    assert.ok(previous);
    const deleted = await call("POST", MESSAGE_DELETE_ROUTES.agent, {
      token: ownerToken,
      body: { agentId: agent.id, messageId },
      protocol: TEAM_PROTOCOL_V9,
    });
    assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
    assert.equal(current().database.activeProviderSession(threadId, "codex"), null);
    assert.ok(!current().mailbox.getDelivery(messageId));
    assert.equal(record(JSON.parse(readFileSync(summariesPath, "utf8")), "compaction summaries")[agent.id], undefined);

    await stopHost();
    host = await startHost();
    const next = "Continue with the remaining checklist";
    await send(next);
    const turn = turns().findLast(({ text }) => text.includes(next));
    assert.ok(turn);
    assert.notEqual(turn.threadId, previous.externalSessionId);
    assert.ok(turn.text.includes(kept), turn.text);
    assert.ok(!turn.text.includes(removed), turn.text);
    return { threadId };
  });

  await step("inactivity keeps pins visible and Hidden follows user messages", async () => {
    const { agents, database, mailbox } = current();
    let token = ownerToken;
    const create = (name: string) =>
      runCauseEffect(
        agents.createAgentProfile({
          name,
          description: "",
          avatarSeed: name.toLowerCase().replaceAll(" ", "-"),
          avatarHue: null,
        }),
      );
    async function send(agentId: string): Promise<void> {
      const sent = await call("POST", TEAM_API_ROUTES.agent.messages(agentId), {
        token,
        body: { text: "A user message" },
      });
      assert.equal(sent.status, 202);
      const deliveries = record(sent.body, "receipt").deliveries;
      assert.ok(Array.isArray(deliveries));
      const deliveryId = text(record(deliveries[0], "delivery").id, "delivery ID");
      await waitFor("the delivery to complete", () => mailbox.getDelivery(deliveryId)?.delivery.status === "completed");
    }

    const pinned = await create("Pinned chat");
    const recovered = await create("Recover pinned chat");
    const persistent = await create("Persistent agent");
    const older = await create("Older hidden chat");
    const newer = await create("Newer hidden chat");
    const neverUsed = await create("Empty hidden chat");
    setSystemTime(new Date("2031-06-01T10:00:00.000Z"));
    await send(pinned.id);
    await send(recovered.id);
    await send(persistent.id);
    await send(older.id);
    setSystemTime(new Date("2031-06-01T12:00:00.000Z"));
    await send(newer.id);

    await runCauseEffect(agents.setAgentHidden({ agentId: recovered.id, hidden: true }, "inactivity"));
    await runCauseEffect(agents.setAgentHidden({ agentId: persistent.id, hidden: true }, "inactivity"));
    for (const agent of [newer, older, neverUsed]) {
      await runCauseEffect(agents.setAgentHidden({ agentId: agent.id, hidden: true }));
    }

    const threadId = database.listAgents().find(({ id }) => id === recovered.id)?.threadId;
    assert.ok(threadId);
    const history = database.readConversation(recovered.id, threadId).messages;
    assert.ok(history.length > 0);
    setSystemTime(new Date("2031-06-05T12:00:00.000Z"));
    token = await login(call, OWNER);
    const archived = await runCauseEffect(
      agents.archiveInactiveAgents(
        { exceptAgentIds: [], persistentAgentIds: [persistent.id, older.id] },
        new Set([pinned.id, recovered.id]),
      ),
    );
    assert.ok(!snapshotIds(archived).includes(pinned.id));
    assert.ok(!snapshotIds(archived).includes(recovered.id));
    assert.ok(!snapshotIds(archived).includes(persistent.id));
    assert.equal(database.listAgents().find(({ id }) => id === recovered.id)?.threadId, threadId);
    assert.deepEqual(database.readConversation(recovered.id, threadId).messages, history);

    const examples = new Set([older.id, newer.id, neverUsed.id]);
    const readOrder = async () => {
      const read = await hidden(AGENT_HIDDEN_ROUTES.read, token, {});
      assert.equal(read.status, 200);
      return hiddenIds(read.body).filter((id) => examples.has(id));
    };
    assert.deepEqual(await readOrder(), [newer.id, older.id, neverUsed.id]);
    await send(older.id);
    assert.deepEqual(await readOrder(), [older.id, newer.id, neverUsed.id]);
  });

  report.passed = true;
} finally {
  setSystemTime();
  for (const socket of sockets) socket.close();
  await stopHost();
  await rm(root, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`Report: ${join(OUT, "report.json")}\n`);
}
