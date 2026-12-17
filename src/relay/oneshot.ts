// One read: subscribe, take the first answer, close. Used for the game's static rows and for looking a name up.

import { decodeRows, parseMessage, subscribeMessage } from "./protocol";
import { PROTOCOL, RELAYS, subscribeUrl, type Relay } from "./relays";
import { shapesFor, type Row, type TableShape } from "./schema";

const BATCH = 250;

function once(relay: Relay, module: string, queries: string[], shapes: Record<string, TableShape>, timeoutMs: number) {
  return new Promise<Map<string, Row[]>>((resolve, reject) => {
    const ws = new WebSocket(subscribeUrl(relay, module), PROTOCOL);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`${relay.name}: no answer in ${timeoutMs / 1000} s`));
    }, timeoutMs);
    ws.onopen = () => ws.send(subscribeMessage(queries, 1));
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error(`${relay.name}: connection failed`));
    };
    ws.onmessage = (event) => {
      let msg;
      try {
        msg = parseMessage(String(event.data));
      } catch {
        return;
      }
      if (msg.kind === "error") {
        clearTimeout(timer);
        ws.close();
        reject(new Error(`${relay.name}: ${msg.error}`));
      } else if (msg.kind === "initial") {
        clearTimeout(timer);
        ws.close();
        const out = new Map<string, Row[]>();
        for (const t of msg.tables) {
          const shape = shapes[t.table];
          if (shape) out.set(t.table, [...(out.get(t.table) ?? []), ...decodeRows(shape, t.inserts)]);
        }
        resolve(out);
      }
    };
  });
}

/** Rows of every table the queries touch, by table. Large sets go in batches of 250 queries. */
export async function query(module: string, tableNames: string[], queries: string[], timeoutMs = 30_000) {
  const shapes = await shapesFor(module, tableNames);
  const out = new Map<string, Row[]>();
  for (let i = 0; i < queries.length; i += BATCH) {
    const batch = queries.slice(i, i + BATCH);
    const errors: string[] = [];
    let rows: Map<string, Row[]> | null = null;
    for (const relay of RELAYS) {
      try {
        rows = await once(relay, module, batch, shapes, timeoutMs);
        break;
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    if (!rows) throw new Error(errors.join("; "));
    for (const [table, list] of rows) out.set(table, [...(out.get(table) ?? []), ...list]);
  }
  return out;
}
