import type { OpenBotDesktopApi } from "@openbot/contracts/ipc";

export interface AgentsPort {
  agent: Pick<
    OpenBotDesktopApi["agent"],
    | "createAgent"
    | "deleteAgent"
    | "duplicateAgent"
    | "getAgentAdminSettings"
    | "getAgentHostSettings"
    | "updateAgentHostSettings"
    | "getAgentBackupModels"
    | "updateAgentBackupModels"
    | "getAgentNewChat"
    | "updateAgentNewChat"
    | "getAgentPlanCard"
    | "updateAgentPlanCard"
    | "getAgentAutoContinue"
    | "updateAgentAutoContinue"
    | "getAgentCompactionSize"
    | "updateAgentCompactionSize"
    | "getAgentBuiltinMemory"
    | "updateAgentBuiltinMemory"
    | "getAgentFastMode"
    | "updateAgentFastMode"
    | "listAgents"
    | "listConversationReads"
    | "listHiddenAgents"
    | "listAgentNotificationLevels"
    | "getSidebarLayout"
    | "getSidebarPins"
    | "listModels"
    | "onEvent"
    | "onSyncChanged"
    | "getRuntimeSnapshot"
    | "listPendingPrompts"
    | "setAgentHidden"
    | "archiveInactiveAgents"
    | "setAgentNotificationLevel"
    | "setAvatar"
    | "updateAgent"
    | "updateAgentAdminSettings"
  >;
  providerAdmin: Pick<
    OpenBotDesktopApi["providerAdmin"],
    "accounts" | "accountUsage" | "hostDefaultProvider" | "setHostDefaultProvider"
  >;
  chooseFolder: OpenBotDesktopApi["chooseFolder"];
  listImportableSessions: OpenBotDesktopApi["listImportableSessions"];
  importSessions: OpenBotDesktopApi["importSessions"];
}

export function agentsPort(): AgentsPort {
  return window.openbot;
}
