import type { AgentStep } from "../../data";

/**
 * Fork: the tool steps of a stored trace as one row each run, as Claude Code shows its tool calls:
 * "Ran 2 commands, read 1 file", which opens to each command, file and query. A progress line
 * with no tool (a live line, or a turn from before) stays a line.
 */
export function groupToolSteps(steps: readonly AgentStep[]): AgentStep[] {
  const grouped: AgentStep[] = [];
  for (const step of steps) {
    const last = grouped.at(-1);
    if (step.kind !== "progress" || !step.tool) grouped.push(step);
    else if (last?.kind === "tools") last.steps.push(step);
    else grouped.push({ id: step.id, kind: "tools", steps: [step] });
  }
  return grouped;
}
