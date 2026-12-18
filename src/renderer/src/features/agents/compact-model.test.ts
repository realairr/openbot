import type { ClientAgentModelOption } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import { cheapestCompactModel, compactCommandChoice, manualCompactModel } from "./compact-model";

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

  it("puts Mistral and Copilot before OpenCode, in order", () => {
    const opencode = fakeModel({ id: "opencode/deepseek-v4.1-flash-free", provider: "opencode" });
    const flash = fakeModel({ id: "zai-glm-5-3-flash-vibe-free", provider: "mistral" });
    const copilot = fakeModel({ id: "auto", name: "Auto", provider: "copilot" });
    const medium = fakeModel({ id: "mistral-medium-latest", provider: "mistral" });
    expect(cheapestCompactModel([opencode, medium, copilot, flash])?.model).toBe(flash);
    expect(cheapestCompactModel([opencode, medium, copilot])?.model).toBe(copilot);
    expect(cheapestCompactModel([opencode, medium])?.model).toBe(medium);
    expect(cheapestCompactModel([opencode])?.model).toBe(opencode);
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

  it("reads which model a /compact command asks for", () => {
    expect(compactCommandChoice("/compact")).toBe("auto");
    expect(compactCommandChoice(" /compact-haiku ")).toBe("haiku");
    expect(compactCommandChoice("/compact-luna")).toBe("luna");
    expect(compactCommandChoice("/compact-composer")).toBe("composer");
    expect(compactCommandChoice("/compact-gemini")).toBeNull();
    expect(compactCommandChoice("/compact now")).toBeNull();
  });

  it("finds the picked model only on its own provider and never falls back", () => {
    const haiku = fakeModel({ id: "claude-haiku-5-5", name: "Claude Haiku 5.5", provider: "claude" });
    const luna = fakeModel({ id: "gpt-6-luna", name: "GPT-6 Luna", provider: "codex" });
    const composer = fakeModel({ id: "composer-2.5", name: "Composer 2.5", provider: "cursor" });
    const models = [
      haiku,
      luna,
      composer,
      fakeModel({ id: "opencode/deepseek-v4.1-flash-free", provider: "opencode" }),
    ];
    expect(manualCompactModel(models, "haiku")?.model).toBe(haiku);
    expect(manualCompactModel(models, "luna")?.model).toBe(luna);
    expect(manualCompactModel(models, "composer")?.model).toBe(composer);
    expect(manualCompactModel([luna, composer], "haiku")).toBeNull();
    expect(manualCompactModel([fakeModel({ id: "composer-2.5", provider: "opencode" })], "composer")).toBeNull();
  });
});
