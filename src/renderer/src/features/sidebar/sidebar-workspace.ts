import type { AgentProfile } from "@openbot/ui/data";
import { z } from "zod";

export type SidebarWorkspace = "chat" | "agent";
export type SidebarView = SidebarWorkspace | "subagent";

const STORAGE_KEY = "openbot:sidebar-workspaces:v1";
const workspaceByAgent = z.record(z.string(), z.enum(["chat", "agent"]));
const workspaceByServer = z.record(z.string(), workspaceByAgent);

export type SidebarWorkspacesByServer = z.infer<typeof workspaceByServer>;

export function readSidebarWorkspaces(): SidebarWorkspacesByServer {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}");
    const parsed = workspaceByServer.safeParse(stored);
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export function writeSidebarWorkspaces(workspaces: SidebarWorkspacesByServer): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(workspaces));
  } catch {}
}

export function defaultSidebarWorkspace(agent: Pick<AgentProfile, "description" | "title">): SidebarWorkspace {
  const description = agent.description.trim();
  if (description === "Chat" || description.startsWith("Session taken from Codex")) return "chat";
  if (!agent.title.trim() && (description === "" || description === "General-purpose assistant")) return "chat";
  return "agent";
}

export function isTemporaryAgent(agent: Pick<AgentProfile, "description">): boolean {
  return /^(?:parent|compact):/iu.test(agent.description.trim());
}
