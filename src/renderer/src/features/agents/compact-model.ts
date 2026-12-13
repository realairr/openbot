import { OPENCODE_NO_TRAINING_FREE_MODELS } from "@openbot/contracts/agent-providers";
import type {
  AccountUsage,
  AgentProviderId,
  AgentReasoningEffort,
  ClientAgentModelOption,
} from "@openbot/contracts/ipc";
import { reportedUsageWindows } from "@openbot/team-client/plan-limits";

export type CompactAgentModel = ClientAgentModelOption & { provider: AgentProviderId };

export interface CompactModelPick {
  model: CompactAgentModel;
  reasoningEffort?: AgentReasoningEffort | undefined;
}

const GEMINI_PREFERENCE: readonly { pattern: RegExp; effort?: AgentReasoningEffort }[] = [
  { pattern: /^gemini-4-hydrogen\b/iu, effort: "low" },
  { pattern: /gemini.*2\.5.*flash/iu },
  { pattern: /gemini.*flash/iu },
  { pattern: /gemini/iu },
];

function geminiSpent(usage: AccountUsage | null): boolean {
  return (usage?.limits ?? []).some((limit) => {
    if (limit.id !== "antigravity" || limit.accountId) return false;
    const gemini = limit.groups?.find((group) => group.models.includes("gemini")) ?? limit;
    return reportedUsageWindows(gemini).some((window) => window.usedPercent >= 100);
  });
}

export function cheapestCompactModel(
  models: readonly ClientAgentModelOption[],
  usage: AccountUsage | null,
): CompactModelPick | null {
  if (!geminiSpent(usage)) {
    for (const { pattern, effort } of GEMINI_PREFERENCE) {
      const match = models.find(
        (model): model is CompactAgentModel =>
          model.provider === "antigravity" && pattern.test(`${model.id} ${model.name}`),
      );
      if (!match) continue;
      const reasoningEffort = effort && match.supportedReasoningEfforts.includes(effort) ? effort : undefined;
      return reasoningEffort ? { model: match, reasoningEffort } : { model: match };
    }
  }

  for (const id of OPENCODE_NO_TRAINING_FREE_MODELS) {
    const model = models.find(
      (candidate): candidate is CompactAgentModel => candidate.provider === "opencode" && candidate.id === id,
    );
    if (model) return { model };
  }
  return null;
}
