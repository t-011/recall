import { z } from "zod";
import type { NodeId } from "../library/ids.js";
import { type Idea, ideaId } from "../reviews/ideas.js";
import type { Db } from "./open.js";

const ideaRow = z.object({ id: ideaId, text: z.string() });

export function readIdeas(db: Db, conceptId: NodeId): Idea[] {
  return z
    .array(ideaRow)
    .parse(db.prepare("select id, text from idea where node_id = ? and removed_at is null order by position").all(conceptId));
}

export function saveIdeas(db: Db, conceptId: NodeId, texts: readonly string[]): Idea[] {
  const insert = db.prepare("insert into idea (node_id, position, text) values (?, ?, ?) returning id").pluck();
  return db.transaction(() => texts.map((text, position) => ({ id: ideaId.parse(insert.get(conceptId, position, text)), text })))();
}
