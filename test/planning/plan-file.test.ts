import { describe, expect, it } from "vitest";
import { applyPlanFile, writePlanFile } from "../../src/planning/plan-file.js";
import type { ProposedConcept, ProposedNode } from "../../src/planning/proposal.js";

function concept(title: string, first: number, last: number): ProposedConcept {
  return { kind: "concept", title, lines: { first, last } };
}

const tree: ProposedNode[] = [
  { kind: "group", title: "Arrays", children: [concept("Arrays", 0, 9), concept("Array Growth", 10, 19), concept("Array Notes", 20, 24)] },
  concept("Lists", 25, 39),
  concept("Trees", 40, 49),
];

function edited(planLines: string[]): ProposedNode[] {
  const result = applyPlanFile(tree, planLines.join("\n"));
  if (result.kind !== "edited") throw new Error(`line ${result.line}: ${result.reason}`);
  return result.tree;
}

describe("writePlanFile", () => {
  it("writes one line per part of the tree, numbering concepts in book order and indenting what groups hold", () => {
    expect(writePlanFile(tree).split("\n").slice(0, 7)).toEqual([
      "keep      Arrays",
      "keep   1    Arrays",
      "keep   2    Array Growth",
      "keep   3    Array Notes",
      "keep   4  Lists",
      "keep   5  Trees",
      "",
    ]);
  });

  it("explains every action in a help block of comment lines", () => {
    const help = writePlanFile(tree).split("\n").filter((line) => line.startsWith("#"));
    expect(help.join("\n")).toMatch(/keep \(k\)[\s\S]*drop \(d\)[\s\S]*merge \(m\)/);
  });
});

describe("applyPlanFile", () => {
  it("leaves the tree as it was when the plan comes back unchanged", () => {
    expect(applyPlanFile(tree, writePlanFile(tree))).toEqual({ kind: "edited", tree });
  });

  it("renames a group or a concept whose title was edited in place", () => {
    expect(edited(["keep  Arrays and Growth", "keep 1 Arrays", "keep 2 How arrays grow", "keep 3 Array Notes", "keep 4 Lists", "keep 5 Trees"])).toEqual([
      { kind: "group", title: "Arrays and Growth", children: [concept("Arrays", 0, 9), concept("How arrays grow", 10, 19), concept("Array Notes", 20, 24)] },
      concept("Lists", 25, 39),
      concept("Trees", 40, 49),
    ]);
  });

  it("leaves out a dropped concept", () => {
    expect(edited(["keep Arrays", "keep 1 Arrays", "keep 2 Array Growth", "keep 3 Array Notes", "drop 4 Lists", "keep 5 Trees"])).toEqual([
      tree[0],
      concept("Trees", 40, 49),
    ]);
  });

  it("leaves out a dropped group with everything in it, whatever its lines say", () => {
    expect(edited(["drop Arrays", "keep 1 Arrays", "keep 2 Array Growth", "keep 3 Array Notes", "keep 4 Lists", "keep 5 Trees"])).toEqual([
      concept("Lists", 25, 39),
      concept("Trees", 40, 49),
    ]);
  });

  it("removes a group once every concept in it is dropped", () => {
    expect(edited(["keep Arrays", "drop 1 Arrays", "drop 2 Array Growth", "drop 3 Array Notes", "keep 4 Lists", "keep 5 Trees"])).toEqual([
      concept("Lists", 25, 39),
      concept("Trees", 40, 49),
    ]);
  });

  it("merges a concept into the one above it, which keeps its own title and takes the merged lines", () => {
    expect(edited(["keep Arrays", "keep 1 Arrays", "merge 2 Array Growth", "merge 3 Array Notes", "keep 4 Lists", "merge 5 Trees"])).toEqual([
      { kind: "group", title: "Arrays", children: [concept("Arrays", 0, 24)] },
      concept("Lists", 25, 49),
    ]);
  });

  it("takes the first letter of an action, in either case, and ignores comments and blank lines", () => {
    expect(edited(["# a note", "K Arrays", "", "k 1 Arrays", "m 2 Array Growth", "keep 3 Array Notes", "d 4 Lists", "  keep 5 Trees  "])).toEqual([
      { kind: "group", title: "Arrays", children: [concept("Arrays", 0, 19), concept("Array Notes", 20, 24)] },
      concept("Trees", 40, 49),
    ]);
  });

  describe("refuses a plan it cannot follow, naming the line", () => {
    const refusal = (planLines: string[]) => applyPlanFile(tree, planLines.join("\n"));

    it("an action word it does not know", () => {
      expect(refusal(["keep Arrays", "keep 1 Arrays", "squash 2 Array Growth", "keep 3 Array Notes", "keep 4 Lists", "keep 5 Trees"])).toEqual({
        kind: "invalid",
        line: 3,
        reason: '"squash" is not an action. Use keep, drop or merge.',
      });
    });

    it("an empty title", () => {
      expect(refusal(["keep Arrays", "keep 1", "keep 2 Array Growth", "keep 3 Array Notes", "keep 4 Lists", "keep 5 Trees"])).toMatchObject({
        line: 2,
        reason: "the title is empty.",
      });
    });

    it("a deleted line, found where the next concept number does not match", () => {
      expect(refusal(["keep Arrays", "keep 1 Arrays", "keep 3 Array Notes", "keep 4 Lists", "keep 5 Trees"])).toMatchObject({
        line: 3,
        reason: "concept 2 belongs on this line. Keep every line, in its order.",
      });
    });

    it("lines missing at the end", () => {
      expect(refusal(["keep Arrays", "keep 1 Arrays", "keep 2 Array Growth", "keep 3 Array Notes", "keep 4 Lists"])).toMatchObject({
        line: 5,
        reason: 'the plan stops before "Trees". Keep every line, in its order.',
      });
    });

    it("a line added at the end", () => {
      expect(refusal(["keep Arrays", "keep 1 Arrays", "keep 2 Array Growth", "keep 3 Array Notes", "keep 4 Lists", "keep 5 Trees", "keep 6 Heaps"])).toMatchObject({
        line: 7,
        reason: "this line has no part of the tree left to match. Keep each line once, in its order.",
      });
    });

    it("a group asked to merge", () => {
      expect(refusal(["merge Arrays", "keep 1 Arrays", "keep 2 Array Growth", "keep 3 Array Notes", "keep 4 Lists", "keep 5 Trees"])).toMatchObject({
        line: 1,
        reason: "only a concept can merge, and this line is a group.",
      });
    });

    it("the first concept of a group asked to merge", () => {
      expect(refusal(["keep Arrays", "merge 1 Arrays", "keep 2 Array Growth", "keep 3 Array Notes", "keep 4 Lists", "keep 5 Trees"])).toMatchObject({
        line: 2,
        reason: "there is no concept right above this one in its group to merge into.",
      });
    });

    it("a concept right after a group asked to merge", () => {
      expect(refusal(["keep Arrays", "keep 1 Arrays", "keep 2 Array Growth", "keep 3 Array Notes", "merge 4 Lists", "keep 5 Trees"])).toMatchObject({
        line: 5,
        reason: "there is no concept right above this one in its group to merge into.",
      });
    });

    it("a concept asked to merge into a dropped one", () => {
      expect(refusal(["keep Arrays", "keep 1 Arrays", "drop 2 Array Growth", "merge 3 Array Notes", "keep 4 Lists", "keep 5 Trees"])).toMatchObject({
        line: 4,
        reason: "the concept above this one is dropped, so there is nothing to merge into.",
      });
    });

    it("a merge across a concept dropped in an earlier edit", () => {
      const afterDrop: ProposedNode[] = [concept("Lists", 25, 39), concept("Trees", 50, 59)];
      expect(applyPlanFile(afterDrop, "keep 1 Lists\nmerge 2 Trees")).toEqual({
        kind: "invalid",
        line: 2,
        reason: "a dropped concept sits between this one and the one above it, so they cannot merge.",
      });
    });
  });
});
