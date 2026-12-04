export const migrations = [
  `
  create table source (
    id integer primary key,
    reader text not null,
    sha256 text not null unique,
    file_name text not null,
    title text not null,
    ingested_at integer not null
  );

  create table page (
    source_id integer not null references source(id),
    number integer not null,
    label text not null,
    primary key (source_id, number)
  ) without rowid;

  create table line (
    source_id integer not null references source(id),
    number integer not null,
    first_page integer,
    last_page integer,
    text text not null,
    check ((first_page is null) = (last_page is null) and first_page <= last_page),
    primary key (source_id, number)
  ) without rowid;

  create table node (
    id integer primary key,
    source_id integer not null references source(id),
    parent_id integer references node(id),
    position integer not null,
    kind text not null check (kind in ('group', 'concept')),
    title text not null,
    archived_at integer
  );
  create index node_by_parent on node (source_id, parent_id, position);

  create table span (
    node_id integer not null references node(id),
    position integer not null,
    first_line integer not null,
    last_line integer not null,
    check (first_line <= last_line),
    primary key (node_id, position)
  ) without rowid;

  create table lineage (
    ancestor_id integer not null references node(id),
    descendant_id integer not null references node(id),
    primary key (ancestor_id, descendant_id)
  ) without rowid;

  create table tree_edit (
    id integer primary key,
    at integer not null,
    source_id integer not null references source(id),
    edit text not null
  );

  create table idea (
    id integer primary key,
    node_id integer not null references node(id),
    position integer not null,
    text text not null,
    removed_at integer
  );

  create table attempt (
    id integer primary key,
    node_id integer not null references node(id),
    kind text not null,
    started_at integer not null,
    ended_at integer,
    outcome text check (outcome in ('finished', 'capped', 'quit', 'failed')),
    record text,
    check ((ended_at is null) = (outcome is null))
  );
  create index attempt_by_node on attempt (node_id, started_at);

  create table grade (
    id integer primary key,
    attempt_id integer not null references attempt(id),
    at integer not null,
    rating integer not null check (rating between 1 and 4),
    given_by text not null check (given_by in ('grader', 'you')),
    grader text,
    feedback text,
    idea_scores text,
    check ((given_by = 'grader') = (grader is not null))
  );
  create index grade_by_attempt on grade (attempt_id, at);

  create table api_call (
    id integer primary key,
    at integer not null,
    attempt_id integer references attempt(id),
    purpose text not null,
    model text not null,
    input_tokens integer not null,
    output_tokens integer not null,
    cache_read_tokens integer not null,
    cache_write_tokens integer not null,
    cost_microusd integer not null
  );
  create index api_call_by_time on api_call (at);

  create table fsrs_weights (
    id integer primary key,
    at integer not null,
    review_count integer not null,
    weights text not null
  );

  create table setting (
    key text primary key,
    value text not null
  ) without rowid;
  `,
];
