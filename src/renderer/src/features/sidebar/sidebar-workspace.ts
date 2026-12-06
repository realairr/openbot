import { type SidebarLayoutSnapshot, sidebarFolderAncestors, sidebarFolderParents } from "@openbot/contracts/ipc";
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

function legacyFolderView(name: string | undefined): "chat" | "subagent" | undefined {
  switch (name?.trim().toLowerCase()) {
    case "chats":
    case "czaty":
      return "chat";
    case "subagents":
    case "subagenci":
      return "subagent";
  }
}

export function classifySidebarView(
  agent: Pick<AgentProfile, "id" | "description" | "title">,
  layout: SidebarLayoutSnapshot,
  chosen?: SidebarWorkspace,
): SidebarView {
  const sectionId = layout.agentAssignments[agent.id];
  const folder = sectionId && layout.sections.find((section) => section.id === sectionId);
  const legacyView = legacyFolderView(folder ? folder.name : undefined);
  if (legacyView === "subagent" || isTemporaryAgent(agent)) return "subagent";
  return chosen ?? legacyView ?? defaultSidebarWorkspace(agent);
}

export function hiddenAgentViewSections(
  layout: SidebarLayoutSnapshot,
  agents: readonly Pick<AgentProfile, "id">[],
): ReadonlySet<string> {
  const parents = sidebarFolderParents(layout);
  const withAgents = new Set<string>();
  for (const agent of agents) {
    const folderId = layout.agentAssignments[agent.id];
    if (!folderId) continue;
    withAgents.add(folderId);
    for (const ancestor of sidebarFolderAncestors(parents, folderId)) withAgents.add(ancestor);
  }
  const legacy = new Set(
    layout.sections.filter((section) => legacyFolderView(section.name)).map((section) => section.id),
  );
  return new Set(
    layout.sections
      .filter(
        ({ id }) =>
          !withAgents.has(id) &&
          (legacy.has(id) || sidebarFolderAncestors(parents, id).some((ancestor) => legacy.has(ancestor))),
      )
      .map(({ id }) => id),
  );
}

/** Merge the old automatic Chats folder into the default chat list for display. */
export function chatViewLayout(layout: SidebarLayoutSnapshot): SidebarLayoutSnapshot {
  const merged = new Set(
    layout.sections.filter((section) => legacyFolderView(section.name) === "chat").map((section) => section.id),
  );
  if (merged.size === 0) return layout;
  return {
    ...layout,
    sections: layout.sections
      .filter((section) => !merged.has(section.id))
      .map((section) => {
        if (!section.parentId || !merged.has(section.parentId)) return section;
        const { parentId: _parentId, ...root } = section;
        return root;
      }),
    order: layout.order.filter((id) => !merged.has(id)),
    agentAssignments: Object.fromEntries(Object.entries(layout.agentAssignments).filter(([, id]) => !merged.has(id))),
  };
}
