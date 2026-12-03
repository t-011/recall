import { z } from "zod";
import { rating } from "../grading/rating.js";
import { type NodeId, nodeId } from "../library/ids.js";
import type { ConceptHistory, Review } from "../schedule/review.js";
import { type CurrentWeights, defaultWeights, type FsrsWeights, fsrsWeights } from "../schedule/weights.js";
import type { Db } from "./open.js";

const nodeRow = z.object({
  id: nodeId,
  parent_id: nodeId.nullable(),
  kind: z.enum(["group", "concept"]),
  archived_at: z.number().int().nullable(),
});
type NodeRow = z.infer<typeof nodeRow>;

const reviewRow = z.object({
  concept_id: nodeId,
  started_at: z.number().int(),
  ended_at: z.number().int(),
  rating,
});

const weightsRow = z.object({
  weights: z.string().transform((text): unknown => JSON.parse(text)).pipe(fsrsWeights),
  review_count: z.number().int().nonnegative(),
});

export function readConceptHistories(db: Db): ConceptHistory[] {
  const reviews = reviewsByConcept(db);
  return conceptsInBookOrder(db).map((id) => ({ id, reviews: reviews.get(id) ?? [] }));
}

export function countReviews(db: Db): number {
  const finishedAndGraded = `
    select count(*) from attempt
    where outcome = 'finished' and exists (select 1 from grade where grade.attempt_id = attempt.id)`;
  return z.number().int().parse(db.prepare(finishedAndGraded).pluck().get());
}

export function readWeights(db: Db): CurrentWeights {
  const row = db.prepare("select weights, review_count from fsrs_weights order by at desc, id desc limit 1").get();
  if (row === undefined) return { kind: "default", weights: defaultWeights };
  const { weights, review_count } = weightsRow.parse(row);
  return { kind: "tuned", weights, reviewCount: review_count };
}

export function saveWeights(db: Db, tuned: { weights: FsrsWeights; reviewCount: number; at: Date }): void {
  db.prepare("insert into fsrs_weights (at, review_count, weights) values (?, ?, ?)").run(tuned.at.getTime(), tuned.reviewCount, JSON.stringify(tuned.weights));
}

function conceptsInBookOrder(db: Db): NodeId[] {
  const nodes = z.array(nodeRow).parse(
    db
      .prepare(
        `select node.id, node.parent_id, node.kind, node.archived_at
         from node join source on source.id = node.source_id
         order by source.ingested_at, source.id, node.position`,
      )
      .all(),
  );
  const childrenOf = new Map<NodeId | null, NodeRow[]>();
  for (const node of nodes) childrenOf.set(node.parent_id, [...(childrenOf.get(node.parent_id) ?? []), node]);
  const walk = (node: NodeRow): NodeId[] => {
    if (node.archived_at !== null) return [];
    const self = node.kind === "concept" ? [node.id] : [];
    return [...self, ...(childrenOf.get(node.id) ?? []).flatMap(walk)];
  };
  return (childrenOf.get(null) ?? []).flatMap(walk);
}

function reviewsByConcept(db: Db): Map<NodeId, Review[]> {
  const rows = z.array(reviewRow).parse(
    db
      .prepare(
        `with recursive inherited (concept_id, node_id) as (
           select id, id from node where kind = 'concept' and archived_at is null
           union
           select inherited.concept_id, lineage.ancestor_id
           from inherited join lineage on lineage.descendant_id = inherited.node_id
         ),
         finished as (
           select inherited.concept_id, attempt.id, attempt.started_at, attempt.ended_at,
             (select grade.rating from grade where grade.attempt_id = attempt.id
              order by grade.given_by = 'you' desc, grade.at desc, grade.id desc limit 1) as rating
           from inherited join attempt on attempt.node_id = inherited.node_id
           where attempt.outcome = 'finished'
         )
         select concept_id, started_at, ended_at, rating from finished
         where rating is not null
         order by ended_at, id`,
      )
      .all(),
  );
  const byConcept = new Map<NodeId, Review[]>();
  for (const row of rows) {
    const review: Review = { endedAt: new Date(row.ended_at), rating: row.rating, durationMs: row.ended_at - row.started_at };
    byConcept.set(row.concept_id, [...(byConcept.get(row.concept_id) ?? []), review]);
  }
  return byConcept;
}
