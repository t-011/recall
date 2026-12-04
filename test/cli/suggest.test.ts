import { describe, expect, test } from "vitest";
import { type NewBook, saveBook } from "../../src/db/library.js";
import type { IdeaScore } from "../../src/grading/grader.js";
import type { NonEmpty, ProposedNode } from "../../src/planning/proposal.js";
import type { BookLine } from "../../src/sources/book.js";
import { testApp, type TestApp } from "../support/app.js";
import { insertReview } from "../support/history.js";
import { idOf, recall } from "../support/library.js";

const R: IdeaScore = "recalled";
const P: IdeaScore = "prompted";
const M: IdeaScore = "missed";

interface Sized {
  title: string;
  chars: number;
  lines?: number;
}

type Shelf = (Sized | { group: string; concepts: NonEmpty<Sized> })[];

function appWith(shelf: Shelf): TestApp {
  const app = testApp();
  const lines: BookLine[] = [];
  const concept = ({ title, chars, lines: count = 4 }: Sized): ProposedNode => {
    const first = lines.length;
    const width = Math.floor((chars - (count - 1)) / count);
    for (let index = 0; index < count; index++) {
      const last = index === count - 1;
      lines.push({ text: "x".repeat(last ? chars - (count - 1) - width * (count - 1) : width), pages: null });
    }
    return { kind: "concept", title, lines: { first, last: lines.length - 1 } };
  };
  const tree = shelf.map((item): ProposedNode => {
    if (!("group" in item)) return concept(item);
    const [first, ...rest] = item.concepts;
    return { kind: "group", title: item.group, children: [concept(first), ...rest.map(concept)] };
  });
  const book: NewBook = {
    reader: "pdf",
    sha256: "s".repeat(64),
    fileName: "shelf.pdf",
    title: "Shelf",
    book: { title: "Shelf", lines, pageLabels: null, sections: [] },
    tree,
    at: new Date("2026-11-01T09:00:00"),
  };
  saveBook(app.db, book);
  return app;
}

function reviewed(app: TestApp, title: string, ...oldestFirst: IdeaScore[][]): void {
  oldestFirst.forEach((ideas, day) => {
    insertReview(app.db, { node: idOf(app, title), endedAt: new Date(2026, 10, 10 + day, 9), rating: 3, ideas });
  });
}

async function suggestions(app: TestApp): Promise<string[]> {
  expect(await recall(app, "suggest")).toBe(0);
  return app.printed;
}

const none = ["No suggestions. recall suggests a split or a merge once a concept's last 3 graded reviews point to one."];

describe("a split", () => {
  test("is suggested when the first ideas were recalled and the rest needed help on each of the last 3 graded reviews, at the middle line", async () => {
    const app = appWith([{ title: "Warm-up", chars: 1000 }, { title: "Queues", chars: 4000 }]);
    const queues = idOf(app, "Queues");
    reviewed(app, "Queues", [M, M, M, M], [R, R, P, M], [R, R, M, M], [R, R, M, P]);

    expect(await suggestions(app)).toEqual([
      `Split Queues (${queues})? On each of your last 3 reviews you recalled its first 2 ideas and needed help with the other 2. ` +
        `recall cannot tell where in the text they divide, so this cuts it at its middle line: recall tree split ${queues} 7`,
    ]);
    expect(await recall(app, "tree", "split", String(queues), "7")).toBe(0);
  });

  test("is suggested the other way round when the first ideas needed help and the rest were recalled", async () => {
    const app = appWith([{ title: "Queues", chars: 4000 }]);
    reviewed(app, "Queues", [M, P, R], [P, M, R], [M, M, R]);

    expect(await suggestions(app)).toEqual([
      "Split Queues (1)? On each of your last 3 reviews you needed help with its first 2 ideas and recalled the other 1. " +
        "recall cannot tell where in the text they divide, so this cuts it at its middle line: recall tree split 1 3",
    ]);
  });

  test("needs 3 graded reviews, not 2", async () => {
    const app = appWith([{ title: "Queues", chars: 4000 }]);
    reviewed(app, "Queues", [R, R, M, M], [R, R, M, M]);

    expect(await suggestions(app)).toEqual(none);
  });

  test("needs each idea on the same side every time: recalled on 2 of the last 3 reviews is not reliably recalled", async () => {
    const app = appWith([{ title: "Queues", chars: 4000 }]);
    reviewed(app, "Queues", [R, R, M, M], [R, M, M, M], [R, R, M, M]);

    expect(await suggestions(app)).toEqual(none);
  });

  test("needs ideas that one cut can separate, not recalled and missed ideas taking turns", async () => {
    const app = appWith([{ title: "Queues", chars: 4000 }]);
    reviewed(app, "Queues", [R, M, R, M], [R, M, R, M], [R, M, R, M]);

    expect(await suggestions(app)).toEqual(none);
  });

  test("needs some ideas recalled: a concept missed throughout is hard, not two concepts", async () => {
    const app = appWith([{ title: "Queues", chars: 4000 }]);
    reviewed(app, "Queues", [M, M, P, P], [M, M, P, P], [M, M, P, P]);

    expect(await suggestions(app)).toEqual(none);
  });

  test("needs at least 2 lines to cut between", async () => {
    const app = appWith([{ title: "Queues", chars: 4000, lines: 1 }]);
    reviewed(app, "Queues", [R, R, M, M], [R, R, M, M], [R, R, M, M]);

    expect(await suggestions(app)).toEqual(none);
  });
});

describe("a merge", () => {
  const allRecalled = (app: TestApp, ...titles: string[]) => {
    for (const title of titles) reviewed(app, title, [R, R, R], [R, R, R], [R, R, R]);
  };

  test("is suggested for two small neighbours in a group whose every idea was recalled on each of their last 3 reviews", async () => {
    const app = appWith([{ group: "Chapter 1", concepts: [{ title: "Stacks", chars: 5999 }, { title: "Queues", chars: 5999 }] }]);
    allRecalled(app, "Stacks", "Queues");
    const [stacks, queues] = [idOf(app, "Stacks"), idOf(app, "Queues")];

    expect(await suggestions(app)).toEqual([
      `Merge Stacks (${stacks}) and Queues (${queues})? Both are under 6000 characters, and you recalled every idea of both on each of your last 3 reviews. ` +
        `To join them: recall tree merge ${stacks} ${queues}`,
    ]);
    expect(await recall(app, "tree", "merge", String(stacks), String(queues))).toBe(0);
  });

  test("is suggested for neighbours at the top level of a book too", async () => {
    const app = appWith([{ title: "Stacks", chars: 2000 }, { title: "Queues", chars: 2000 }]);
    allRecalled(app, "Stacks", "Queues");

    expect(await suggestions(app)).toHaveLength(1);
  });

  test("needs both under 6000 characters: a concept of exactly 6000 is not small", async () => {
    const app = appWith([{ title: "Stacks", chars: 6000 }, { title: "Queues", chars: 2000 }]);
    allRecalled(app, "Stacks", "Queues");

    expect(await suggestions(app)).toEqual(none);
  });

  test("needs 3 graded reviews of each, not 2", async () => {
    const app = appWith([{ title: "Stacks", chars: 2000 }, { title: "Queues", chars: 2000 }]);
    allRecalled(app, "Stacks");
    reviewed(app, "Queues", [R, R, R], [R, R, R]);

    expect(await suggestions(app)).toEqual(none);
  });

  test("needs every idea recalled: one prompted idea in the last 3 reviews is enough to keep them apart", async () => {
    const app = appWith([{ title: "Stacks", chars: 2000 }, { title: "Queues", chars: 2000 }]);
    allRecalled(app, "Stacks");
    reviewed(app, "Queues", [P, P, P], [R, R, R], [R, P, R], [R, R, R]);

    expect(await suggestions(app)).toEqual(none);
  });

  test("needs neighbours: concepts in different groups, or with a group between them, are not", async () => {
    const app = appWith([
      { group: "Chapter 1", concepts: [{ title: "Stacks", chars: 2000 }] },
      { group: "Chapter 2", concepts: [{ title: "Queues", chars: 2000 }] },
      { title: "Heaps", chars: 2000 },
      { group: "Chapter 3", concepts: [{ title: "Tries", chars: 2000 }] },
      { title: "Lists", chars: 2000 },
    ]);
    allRecalled(app, "Stacks", "Queues", "Heaps", "Tries", "Lists");

    expect(await suggestions(app)).toEqual(none);
  });

  test("skips archived concepts when finding neighbours", async () => {
    const app = appWith([{ title: "Stacks", chars: 2000 }, { title: "Index", chars: 2000 }, { title: "Queues", chars: 2000 }]);
    allRecalled(app, "Stacks", "Queues");
    await recall(app, "tree", "archive", String(idOf(app, "Index")));

    expect(await suggestions(app)).toEqual([expect.stringMatching(/^Merge Stacks \(\d+\) and Queues \(\d+\)\?/)]);
  });

  test("pairs each concept once: of three in a row, only the first two", async () => {
    const app = appWith([{ title: "Stacks", chars: 2000 }, { title: "Queues", chars: 2000 }, { title: "Heaps", chars: 2000 }]);
    allRecalled(app, "Stacks", "Queues", "Heaps");

    expect(await suggestions(app)).toEqual([expect.stringMatching(/^Merge Stacks \(\d+\) and Queues \(\d+\)\?/)]);
  });
});

test("recall suggest says when there is nothing to suggest, and what it waits for", async () => {
  const app = appWith([{ title: "Queues", chars: 4000 }]);

  expect(await suggestions(app)).toEqual(none);
});
