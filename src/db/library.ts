import { z } from "zod";
import type { Concept } from "../library/concept.js";
import type { TreeEdit } from "../library/edits.js";
import { nodeId, sourceId, type NodeId, type SourceId } from "../library/ids.js";
import type { Source } from "../library/source.js";
import { studiedTree, type BookTree, type TreeNode } from "../library/tree.js";
import type { ProposedNode } from "../planning/proposal.js";
import { printedPages, textOf, textWithPageMarks, type Book, type BookLine, type LineRange } from "../sources/book.js";
import type { Db } from "./open.js";

export interface NumberedLine {
  number: number;
  text: string;
}

export interface NewBook {
  reader: string;
  sha256: string;
  fileName: string;
  title: string;
  book: Book;
  tree: readonly ProposedNode[];
  at: Date;
}

const sourceColumns = "id, reader, sha256, file_name as fileName, title, ingested_at as ingestedAt";
const sourceRow = z.object({
  id: sourceId,
  reader: z.string(),
  sha256: z.string(),
  fileName: z.string(),
  title: z.string(),
  ingestedAt: z.number().int().transform((ms) => new Date(ms)),
});

const nodeRow = z.object({
  id: nodeId,
  parentId: nodeId.nullable(),
  kind: z.enum(["group", "concept"]),
  title: z.string(),
  archived: z.number().int().nullable().transform((archivedAt) => archivedAt !== null),
});
const spanRow = z.object({ nodeId, first: z.number().int(), last: z.number().int() });
const conceptRow = z.object({ id: nodeId, sourceId, bookTitle: z.string(), title: z.string() });
const numberedLineRow = z.object({ number: z.number().int(), text: z.string() });
const lineRow = z
  .object({ text: z.string(), firstPage: z.number().int().nullable(), lastPage: z.number().int().nullable() })
  .transform(({ text, firstPage, lastPage }): BookLine => ({
    text,
    pages: firstPage === null || lastPage === null ? null : { first: firstPage, last: lastPage },
  }));

export function saveBook(db: Db, { reader, sha256, fileName, title, book, tree, at }: NewBook): SourceId {
  const insertSource = db
    .prepare("insert into source (reader, sha256, file_name, title, ingested_at) values (?, ?, ?, ?, ?) returning id")
    .pluck();
  const insertPage = db.prepare("insert into page (source_id, number, label) values (?, ?, ?)");
  const insertLine = db.prepare("insert into line (source_id, number, first_page, last_page, text) values (?, ?, ?, ?, ?)");
  const insertNode = db
    .prepare("insert into node (source_id, parent_id, position, kind, title) values (?, ?, ?, ?, ?) returning id")
    .pluck();
  const insertSpan = db.prepare("insert into span (node_id, position, first_line, last_line) values (?, ?, ?, ?)");
  const insertEdit = db.prepare("insert into tree_edit (at, source_id, edit) values (?, ?, ?)");

  return db.transaction(() => {
    const source = sourceId.parse(insertSource.get(reader, sha256, fileName, title, at.getTime()));
    book.pageLabels?.forEach((label, number) => insertPage.run(source, number, label));
    book.lines.forEach((line, number) => insertLine.run(source, number, line.pages?.first ?? null, line.pages?.last ?? null, line.text));
    const insertNodes = (nodes: readonly ProposedNode[], parent: NodeId | null): TreeNode[] =>
      nodes.map((node, position) => {
        const id = nodeId.parse(insertNode.get(source, parent, position, node.kind, node.title));
        if (node.kind === "group") return { kind: "group", id, title: node.title, archived: false, children: insertNodes(node.children, id) };
        insertSpan.run(id, 0, node.lines.first, node.lines.last);
        return { kind: "concept", id, title: node.title, archived: false, spans: [node.lines] };
      });
    const edit: TreeEdit = { kind: "ingest", tree: insertNodes(tree, null) };
    insertEdit.run(at.getTime(), source, JSON.stringify(edit));
    return source;
  })();
}

export function findSourceBySha(db: Db, sha256: string): Source | undefined {
  return sourceRow.optional().parse(db.prepare(`select ${sourceColumns} from source where sha256 = ?`).get(sha256));
}

export function listSources(db: Db): Source[] {
  return z.array(sourceRow).parse(db.prepare(`select ${sourceColumns} from source order by ingested_at, id`).all());
}

export function readTree(db: Db, source: SourceId): TreeNode[] {
  return studiedTree(readStoredTree(db, source));
}

export function readBookTrees(db: Db): BookTree[] {
  const countLines = db.prepare("select count(*) from line where source_id = ?").pluck();
  return listSources(db).map((source) => ({
    source,
    lineCount: z.number().int().parse(countLines.get(source.id)),
    tree: readStoredTree(db, source.id),
  }));
}

function readStoredTree(db: Db, source: SourceId): TreeNode[] {
  const nodes = z
    .array(nodeRow)
    .parse(
      db
        .prepare("select id, parent_id as parentId, kind, title, archived_at as archived from node where source_id = ? order by position")
        .all(source),
    );
  const spans = z
    .array(spanRow)
    .parse(
      db
        .prepare(
          `select span.node_id as nodeId, span.first_line as first, span.last_line as last
           from span join node on node.id = span.node_id
           where node.source_id = ? order by span.position`,
        )
        .all(source),
    );
  const childrenOf = groupBy(nodes, (node) => node.parentId);
  const spansOf = groupBy(spans, (span) => span.nodeId);
  const build = (parent: NodeId | null): TreeNode[] =>
    (childrenOf.get(parent) ?? []).map(({ id, kind, title, archived }) =>
      kind === "group"
        ? { kind, id, title, archived, children: build(id) }
        : { kind, id, title, archived, spans: (spansOf.get(id) ?? []).map(({ first, last }): LineRange => ({ first, last })) },
    );
  return build(null);
}

export function readConcept(db: Db, id: NodeId): Concept | undefined {
  const concept = conceptRow
    .optional()
    .parse(
      db
        .prepare(
          `select node.id, node.source_id as sourceId, source.title as bookTitle, node.title
           from node join source on source.id = node.source_id
           where node.id = ? and node.kind = 'concept'`,
        )
        .get(id),
    );
  if (concept === undefined) return undefined;
  const path = z.array(z.string()).parse(
    db
      .prepare(
        `with recursive above (id, parent_id, title, depth) as (
           select id, parent_id, title, 0 from node where id = (select parent_id from node where id = ?)
           union all
           select node.id, node.parent_id, node.title, above.depth + 1 from node join above on node.id = above.parent_id
         )
         select title from above order by depth desc`,
      )
      .pluck()
      .all(id),
  );
  const lines = z.array(lineRow).parse(
    db
      .prepare(
        `select line.text, line.first_page as firstPage, line.last_page as lastPage
         from span join line on line.source_id = ? and line.number between span.first_line and span.last_line
         where span.node_id = ? order by span.position, line.number`,
      )
      .all(concept.sourceId, id),
  );
  const label = db.prepare("select label from page where source_id = ? and number = ?").pluck();
  const labelOf = (page: number) => z.string().optional().parse(label.get(concept.sourceId, page));
  return { ...concept, path, pages: printedPages(lines, labelOf), text: textOf(lines), textWithPages: textWithPageMarks(lines, labelOf) };
}

export function readConceptLines(db: Db, id: NodeId): NumberedLine[] {
  return z.array(numberedLineRow).parse(
    db
      .prepare(
        `select line.number, line.text
         from span join node on node.id = span.node_id
         join line on line.source_id = node.source_id and line.number between span.first_line and span.last_line
         where span.node_id = ? order by span.position, line.number`,
      )
      .all(id),
  );
}

function groupBy<Item, Key>(items: readonly Item[], keyOf: (item: Item) => Key): Map<Key, Item[]> {
  const groups = new Map<Key, Item[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }
  return groups;
}
