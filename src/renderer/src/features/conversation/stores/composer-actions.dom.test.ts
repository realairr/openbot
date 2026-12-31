import { afterEach, expect, test, vi } from "vitest";
import { compactHook } from "../../agents/compact-hook";
import type { ComposerDraft, ConversationProps, ConversationTarget } from "../conversation-types";
import { type ComposerActionsDeps, createComposerActions } from "./composer-actions";
import { createPendingSendStore } from "./pending-send-store";

/**
 * Fork: `/compact` in the composer must start the cheap-model helper, never reach the model as
 * text. The merge with upstream rewrote composer-actions and dropped the interception, so the
 * command arrived as a normal turn and `apply_compact` refused it.
 */
const target: ConversationTarget = { agentId: "agent-1", serverId: "local" };
const draft: ComposerDraft = { text: "/compact", attachments: [], replyToMessageId: null };

function fixture<T>(value: object): T {
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: a test fixture with only the fields this send path reads.
  return value as T;
}

const props = fixture<ConversationProps>({
  agent: { id: "agent-1", provider: "codex" },
  agents: [],
  server: { id: "local", kind: "local" },
  agentStatus: { providers: [] },
});

function deps(clearSubmittedDraft: (target: ConversationTarget, submitted: ComposerDraft) => void) {
  return {
    props,
    agentReady: () => true,
    canSend: () => true,
    sendsLater: () => false,
    attachmentBusy: () => false,
    uploadFailed: () => false,
    refuseUpload: () => {},
    currentPastePreviews: () => [],
    syncAttachmentImports: () => {},
    setPastePreviews: () => {},
    attachmentImports: new Map(),
    drafts: () => ({}),
    setDrafts: () => {},
    editingAgentId: () => null,
    setEditingAgentId: () => {},
    editingServerId: () => null,
    setEditingServerId: () => {},
    editingEditId: () => null,
    setEditingEditId: () => {},
    editingDeliveryId: () => null,
    setEditingDeliveryId: () => {},
    editingDraftBackup: () => null,
    setEditingDraftBackup: () => {},
    editingOriginalAttachmentIds: () => [],
    setEditingOriginalAttachmentIds: () => {},
    editingPendingSave: () => null,
    savesQueuedEdit: () => false,
    setEditingPendingSave: () => {},
    submitting: () => false,
    setSubmitting: () => {},
    voicePhase: () => "idle",
    voiceDownloading: () => false,
    dropVoiceStart: () => {},
    voiceThreadKey: () => undefined,
    setComposerError: () => {},
    setComposerFocusRequest: () => {},
    setShowComposerActions: () => {},
    orderedQueuedDeliveries: () => [],
    presentedQueueDeliveries: () => [],
    typing: { idleTimer: undefined, agentId: null },
    voice: { agentId: undefined, serverId: undefined, submitRequest: undefined },
    stopComposerTyping: () => {},
    stopVoiceRecording: () => {},
    currentTarget: () => target,
    currentDraft: () => draft,
    currentEditingDeliveryId: () => null,
    clearConversationError: () => {},
    clearSubmittedDraft,
    setConversationError: () => {},
    followSentMessage: () => {},
    leaveOldMessages: async () => {},
    pendingSends: createPendingSendStore("window"),
    attachmentPicker: () => undefined,
    persistQueueEdit: false,
    promptComposerAnswer: () => undefined,
    holdForUnsavedKey: () => false,
  } satisfies ComposerActionsDeps;
}

afterEach(() => {
  compactHook.run = null;
});

test("submitMessage runs the compact helper instead of sending /compact", async () => {
  const run = vi.fn(async () => {});
  compactHook.run = run;
  const clearSubmittedDraft = vi.fn();
  const actions = createComposerActions(deps(clearSubmittedDraft));
  const sent = await actions.submitMessage(draft, target, draft, undefined, false, true);
  expect(sent).toBe(true);
  expect(run).toHaveBeenCalledWith("agent-1", "auto");
  expect(clearSubmittedDraft).toHaveBeenCalledWith(target, draft);
});

test("submitMessage passes the model that /compact-haiku picks", async () => {
  const run = vi.fn(async () => {});
  compactHook.run = run;
  const picked: ComposerDraft = { text: "/compact-haiku", attachments: [], replyToMessageId: null };
  const actions = createComposerActions(deps(() => {}));
  expect(await actions.submitMessage(picked, target, picked, undefined, false, true)).toBe(true);
  expect(run).toHaveBeenCalledWith("agent-1", "haiku");
});

test("a message that only mentions /compact inside text is still sent", async () => {
  const run = vi.fn(async () => {});
  compactHook.run = run;
  const other: ComposerDraft = { text: "opisz /compact", attachments: [], replyToMessageId: null };
  const actions = createComposerActions(deps(() => {}));
  // Without a running app the send path fails; what matters is that the compact flow did not start.
  await actions.submitMessage(other, target, other, undefined, false, true).catch(() => false);
  expect(run).not.toHaveBeenCalled();
});
