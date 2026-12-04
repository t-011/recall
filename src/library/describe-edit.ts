import type { Place, TitledNode, TreeEdit } from "./edits.js";
import { describeLines } from "./spans.js";
import { countNodes } from "./tree.js";

export function describeEdit(edit: TreeEdit): string {
  switch (edit.kind) {
    case "ingest": {
      const { concepts, groups } = countNodes(edit.tree);
      return `ingested ${plural(concepts, "concept")} in ${plural(groups, "group")}`;
    }
    case "rename":
      return `renamed ${edit.from} to ${edit.to}`;
    case "move":
      return `moved ${edit.node.title} from ${describePlace(edit.from)} to ${describePlace(edit.to)}${alsoArchived(edit.emptied)}`;
    case "group":
      return `grouped ${titles(edit.members)} into the new group ${edit.group.title}`;
    case "add":
      return `added ${edit.concept.title} from ${edit.lines.first === edit.lines.last ? "line" : "lines"} ${describeLines([edit.lines])}`;
    case "split":
      return `split ${edit.concept.title} at line ${edit.atLine + 1} into 2 concepts`;
    case "merge":
      return `merged ${titles(edit.concepts)} into ${edit.into.title}${alsoArchived(edit.emptied)}`;
    case "archive":
      return `archived ${edit.node.title}${edit.emptied.length === 0 ? "" : ` and the ${groupsNamed(edit.emptied)} it left empty`}`;
    case "restore":
      return `restored ${edit.node.title}${edit.groups.length === 0 ? "" : ` and the ${groupsNamed(edit.groups)} above it`}`;
  }
}

function describePlace({ group, position }: Place): string {
  return `position ${position + 1} ${group === null ? "at the top level" : `in ${group.title}`}`;
}

function alsoArchived(emptied: readonly TitledNode[]): string {
  return emptied.length === 0 ? "" : `, and archived the ${groupsNamed(emptied)} it left empty`;
}

function groupsNamed(groups: readonly TitledNode[]): string {
  return `${groups.length === 1 ? "group" : "groups"} ${titles(groups)}`;
}

function titles(nodes: readonly TitledNode[]): string {
  const names = nodes.map((node) => node.title);
  const last = names.pop();
  return names.length === 0 ? (last ?? "") : `${names.join(", ")} and ${last}`;
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
