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
  it("prefers Gemini 4 Hydrogen on Antigravity at low effort", () => {
    const models = [
      fakeModel({ id: "gpt-6-luna", name: "GPT-6 Luna", provider: "codex" }),
      fakeModel({ id: "gemini-3.8-flash", name: "Gemini 3.8 Flash", provider: "antigravity" }),
      fakeModel({ id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen", provider: "antigravity" }),
    ];
    const pick = cheapestCompactModel(models, null);
    expect(pick?.model.id).toBe("gemini-4-hydrogen");
    expect(pick?.model.provider).toBe("antigravity");
    expect(pick?.reasoningEffort).toBe("low");
  });

  it("leaves a spent weekly Gemini limit for a free model that does not train", () => {
    const training = fakeModel({ id: "opencode/big-pickle", provider: "opencode" });
    const backup = fakeModel({ id: "opencode/deepseek-v4.1-flash-free", provider: "opencode" });
    const models = [fakeModel({ id: "gemini-4-hydrogen", provider: "antigravity" }), training, backup];
    const window = (usedPercent: number, windowDurationMins: number) => ({
      usedPercent,
      windowDurationMins,
      resetsAt: null,
    });
    const usage = {
      limits: [
        {
          id: "antigravity",
          primary: window(10, 300),
          secondary: window(100, 10_080),
          groups: [{ name: "Gemini", models: ["gemini"], primary: window(10, 300), secondary: window(100, 10_080) }],
        },
      ],
    };
    expect(cheapestCompactModel(models, usage)?.model).toBe(backup);
  });

  it("returns no model when each other route can train on the chat", () => {
    const models = [
      fakeModel({ id: "gpt-6-luna", provider: "codex" }),
      fakeModel({ id: "claude-haiku-5-5", provider: "claude" }),
      fakeModel({ id: "google/gemini-3.8-flash", provider: "openrouter" }),
      fakeModel({ id: "opencode/big-pickle", provider: "opencode" }),
      fakeModel({ id: "opencode/iceman-free", provider: "opencode" }),
      fakeModel({ id: "freellmapi/auto:gemini", provider: "opencode" }),
    ];
    expect(cheapestCompactModel(models, null)).toBeNull();
  });
});
