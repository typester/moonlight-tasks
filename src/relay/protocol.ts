// The relays' messages: a Subscribe with SQL queries gets an InitialSubscription with every matching row, then a
// TransactionUpdate whenever a matching row changes (an update is a delete and an insert of the same key).

import { parseLossless } from "./relays";
import { decode, keyOf, type Row, type TableShape } from "./schema";

export interface TableUpdate {
  table: string;
  inserts: unknown[];
  deletes: unknown[];
}

export type ServerMessage =
  | { kind: "initial"; tables: TableUpdate[] }
  | { kind: "transaction"; tables: TableUpdate[] }
  | { kind: "error"; error: string; requestId?: number }
  | { kind: "other" };

interface WireTable {
  table_name: string;
  updates: { inserts?: unknown[]; deletes?: unknown[] }[];
}

const rowOf = (r: unknown) => (typeof r === "string" ? parseLossless(r) : r);

function tablesOf(list: WireTable[] | undefined): TableUpdate[] {
  return (list ?? []).map((t) => ({
    table: t.table_name,
    inserts: t.updates.flatMap((u) => (u.inserts ?? []).map(rowOf)),
    deletes: t.updates.flatMap((u) => (u.deletes ?? []).map(rowOf)),
  }));
}

export function parseMessage(text: string): ServerMessage {
  const msg = parseLossless(text) as Record<string, any>;
  if (msg.InitialSubscription) return { kind: "initial", tables: tablesOf(msg.InitialSubscription.database_update?.tables) };
  if (msg.TransactionUpdate) {
    const committed = msg.TransactionUpdate.status?.Committed;
    return committed ? { kind: "transaction", tables: tablesOf(committed.tables) } : { kind: "other" };
  }
  if (msg.TransactionUpdateLight) return { kind: "transaction", tables: tablesOf(msg.TransactionUpdateLight.update?.tables) };
  if (msg.SubscriptionError) {
    const { error, request_id } = msg.SubscriptionError;
    const id = request_id?.some ?? request_id;
    return { kind: "error", error: String(error ?? "subscription refused"), requestId: typeof id === "number" ? id : undefined };
  }
  return { kind: "other" };
}

export function subscribeMessage(queries: string[], requestId: number): string {
  return JSON.stringify({ Subscribe: { query_strings: queries, request_id: requestId } });
}

/** Rows of a table by primary key. */
export type TableRows = Map<string, Row>;
export type Tables = Map<string, TableRows>;

/** Event tables hold no rows: what a transaction inserts into one is passed on, never kept. */
const EVENT_TABLES = new Set(["craft_event"]);

export function decodeRows(shape: TableShape, rows: unknown[]): Row[] {
  return rows.map((r) => decode(shape.shape, r) as Row);
}

/** Every table of an initial answer, keyed by primary key. Tables without a known shape are skipped. */
export function tablesFromInitial(updates: TableUpdate[], shapes: Record<string, TableShape>): Tables {
  const out: Tables = new Map();
  for (const u of updates) {
    const shape = shapes[u.table];
    if (!shape) continue;
    const rows = out.get(u.table) ?? new Map();
    for (const row of decodeRows(shape, u.inserts)) rows.set(keyOf(shape, row), row);
    out.set(u.table, rows);
  }
  return out;
}

export interface Applied {
  touched: Set<string>;
  /** The rows the transaction inserted and deleted, by table; an update is both. One transaction is one reducer call:
   * a swing's rows come together. */
  inserts: Map<string, Row[]>;
  deletes: Map<string, Row[]>;
}

/** Applies a transaction to the held tables; returns the tables it touched and the rows it changed. */
export function applyTransaction(tables: Tables, updates: TableUpdate[], shapes: Record<string, TableShape>): Applied {
  const touched = new Set<string>();
  const inserts = new Map<string, Row[]>();
  const deletes = new Map<string, Row[]>();
  for (const u of updates) {
    const shape = shapes[u.table];
    if (!shape) continue;
    const deleted = decodeRows(shape, u.deletes);
    const inserted = decodeRows(shape, u.inserts);
    if (deleted.length) deletes.set(u.table, [...(deletes.get(u.table) ?? []), ...deleted]);
    if (inserted.length) inserts.set(u.table, [...(inserts.get(u.table) ?? []), ...inserted]);
    touched.add(u.table);
    if (EVENT_TABLES.has(u.table)) continue;
    const rows = tables.get(u.table) ?? new Map();
    for (const row of deleted) rows.delete(keyOf(shape, row));
    for (const row of inserted) rows.set(keyOf(shape, row), row);
    tables.set(u.table, rows);
  }
  return { touched, inserts, deletes };
}
