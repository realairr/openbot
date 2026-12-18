import { OPENCODE_NO_TRAINING_FREE_MODELS } from "@openbot/contracts/agent-providers";
import type { AgentProviderId, AgentReasoningEffort, ClientAgentModelOption } from "@openbot/contracts/ipc";

export type CompactAgentModel = ClientAgentModelOption & { provider: AgentProviderId };

export interface CompactModelPick {
  model: CompactAgentModel;
  reasoningEffort?: AgentReasoningEffort | undefined;
}

// Providers that the user does not use for chats and where training is switched off come first.
// A model that is not in the list is skipped. Gemini stays out on purpose: its limit is kept for the
// user's own chats.
const PRIORITY_COMPACT_MODELS: readonly { provider: AgentProviderId; id: string }[] = [
  { provider: "mistral", id: "zai-glm-5-3-flash-vibe-free" },
  { provider: "copilot", id: "auto" },
  { provider: "mistral", id: "mistral-medium-latest" },
];

export function cheapestCompactModel(models: readonly ClientAgentModelOption[]): CompactModelPick | null {
  for (const { provider, id } of PRIORITY_COMPACT_MODELS) {
    const model = models.find(
      (candidate): candidate is CompactAgentModel => candidate.provider === provider && candidate.id === id,
    );
    if (model) return { model };
  }
  for (const id of OPENCODE_NO_TRAINING_FREE_MODELS) {
    const model = models.find(
      (candidate): candidate is CompactAgentModel => candidate.provider === "opencode" && candidate.id === id,
    );
    if (model) return { model };
  }
  return null;
}

/**
 * Models that /compact uses only when the user picks one with `/compact-haiku`, `/compact-luna` or
 * `/compact-composer`. They are never a fallback: a spent limit or a lapsed subscription must not
 * make /compact quietly use another provider.
 */
const MANUAL_COMPACT_MODELS = {
  haiku: { provider: "claude", pattern: /^claude-haiku-5-5\b/iu, label: "Claude Haiku 5.5" },
  luna: { provider: "codex", pattern: /^gpt-6-luna\b/iu, label: "GPT-6 Luna" },
  composer: { provider: "cursor", pattern: /composer[\s-]*2\.5/iu, label: "Cursor Composer 2.5" },
} as const;

export type ManualCompactChoice = keyof typeof MANUAL_COMPACT_MODELS;
export type CompactChoice = "auto" | ManualCompactChoice;

/** The model choice that a composer message asks for, or null when the message is not a /compact command. */
export function compactCommandChoice(text: string): CompactChoice | null {
  const match = /^\/compact(?:-(\w+))?$/u.exec(text.trim());
  if (!match) return null;
  const name = match[1];
  if (name === undefined) return "auto";
  return name === "haiku" || name === "luna" || name === "composer" ? name : null;
}

export function manualCompactLabel(choice: ManualCompactChoice): string {
  return MANUAL_COMPACT_MODELS[choice].label;
}

export function manualCompactModel(
  models: readonly ClientAgentModelOption[],
  choice: ManualCompactChoice,
): CompactModelPick | null {
  const { provider, pattern } = MANUAL_COMPACT_MODELS[choice];
  const model = models.find(
    (candidate): candidate is CompactAgentModel =>
      candidate.provider === provider && pattern.test(`${candidate.id} ${candidate.name}`),
  );
  return model ? { model } : null;
}
