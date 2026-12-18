import { OPENCODE_NO_TRAINING_FREE_MODELS } from "@openbot/contracts/agent-providers";
import type { AgentProviderId, AgentReasoningEffort, ClientAgentModelOption } from "@openbot/contracts/ipc";

export type CompactAgentModel = ClientAgentModelOption & { provider: AgentProviderId };

export interface CompactModelPick {
  model: CompactAgentModel;
  reasoningEffort?: AgentReasoningEffort | undefined;
}

// Gemini stays out on purpose: its limit is kept for the user's own chats.
export function cheapestCompactModel(models: readonly ClientAgentModelOption[]): CompactModelPick | null {
  for (const id of OPENCODE_NO_TRAINING_FREE_MODELS) {
    const model = models.find(
      (candidate): candidate is CompactAgentModel => candidate.provider === "opencode" && candidate.id === id,
    );
    if (model) return { model };
  }
  return null;
}
