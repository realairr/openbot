// Fork: the chats that the user marked "Never hide". The three-day auto-hide skips them.
import { z } from "zod";

export type NeverHideByServer = Record<string, string[]>;

const STORAGE_KEY = "openbot:never-hide-chats:v1";
const schema = z.record(z.string(), z.array(z.string()).catch([]));

export function readNeverHide(storage: Pick<Storage, "getItem"> = window.localStorage): NeverHideByServer {
  try {
    const parsed = schema.safeParse(JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}"));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

/** Marks or unmarks one chat and returns the new value of every server. */
export function writeNeverHide(
  serverId: string,
  agentId: string,
  neverHide: boolean,
  storage: Pick<Storage, "getItem" | "setItem"> = window.localStorage,
): NeverHideByServer {
  const current = readNeverHide(storage);
  const others = (current[serverId] ?? []).filter((id) => id !== agentId);
  const next = { ...current, [serverId]: neverHide ? [...others, agentId] : others };
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Keep the choice for this window when storage is unavailable.
  }
  return next;
}
