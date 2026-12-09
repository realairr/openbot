import type { ConversationMessage } from "@openbot/contracts/ipc";
import { expect, test } from "vitest";
import { toAgentMessage } from "./app-message-projection";

function marker(extra: Partial<ConversationMessage> = {}): ConversationMessage {
  return {
    id: "context-reset-1",
    author: "system",
    source: "system",
    text: "Session compacted",
    createdAt: "2026-12-09T22:00:00.000Z",
    status: "completed",
    itemType: "context-reset",
    ...extra,
  };
}

test("a /compact marker keeps its note and its briefing", () => {
  const projected = toAgentMessage(marker({ compactBriefing: "The chat is about OpenBot." }), "agent-1");
  expect(projected.kind).toBe("action-marker");
  const markerModel = projected.actionMarker;
  expect(markerModel).toMatchObject({
    kind: "context-reset",
    text: "Session compacted",
    briefing: "The chat is about OpenBot.",
  });
});

test("a plain reset marker has no briefing", () => {
  const projected = toAgentMessage(marker({ text: "New chat started" }), "agent-1");
  expect(projected.actionMarker).toMatchObject({ kind: "context-reset", text: "New chat started" });
  expect(projected.actionMarker && "briefing" in projected.actionMarker).toBe(false);
});
