import type { ClientAgentModelOption } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { cheapestCompactModel } from "./compact-model";

function fakeModel(
  partial: Partial<ClientAgentModelOption> & { id: string; provider: ClientAgentModelOption["provider"] },
): ClientAgentModelOption {
  return {
    name: partial.id,
    description: "",
    defaultReasoningEffort: "medium",
    supportedReasoningEfforts: ["low", "medium", "high"],
    ...partial,
  };
}

describe("compact-model", () => {
  it("never picks Gemini, even when it is available", () => {
    const backup = fakeModel({ id: "opencode/deepseek-v4.1-flash-free", provider: "opencode" });
    const models = [
      fakeModel({ id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", provider: "antigravity" }),
      fakeModel({ id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", provider: "antigravity" }),
      backup,
    ];
    expect(cheapestCompactModel(models)?.model).toBe(backup);
  });

  it("takes the free OpenCode models in order and skips the ones that can train", () => {
    const training = fakeModel({ id: "opencode/big-pickle", provider: "opencode" });
    const second = fakeModel({ id: "opencode/hy4-flash-free", provider: "opencode" });
    const first = fakeModel({ id: "opencode/deepseek-v4.1-flash-free", provider: "opencode" });
    expect(cheapestCompactModel([training, second, first])?.model).toBe(first);
    expect(cheapestCompactModel([training, second])?.model).toBe(second);
  });

  it("returns no model when each other route can train on the chat or is Gemini", () => {
    const models = [
      fakeModel({ id: "gemini-4-hydrogen", provider: "antigravity" }),
      fakeModel({ id: "gpt-6-luna", provider: "codex" }),
      fakeModel({ id: "claude-haiku-5-5", provider: "claude" }),
      fakeModel({ id: "google/gemini-3.8-flash", provider: "openrouter" }),
      fakeModel({ id: "opencode/big-pickle", provider: "opencode" }),
      fakeModel({ id: "opencode/iceman-free", provider: "opencode" }),
      fakeModel({ id: "freellmapi/auto:gemini", provider: "opencode" }),
    ];
    expect(cheapestCompactModel(models)).toBeNull();
  });
});
