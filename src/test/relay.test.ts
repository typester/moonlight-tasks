import { describe, expect, it } from "vitest";
import { applyTransaction, parseMessage, tablesFromInitial } from "@/relay/protocol";
import { parseLossless } from "@/relay/relays";
import { decode, tableShapes, type Shape } from "@/relay/schema";

// A small schema in the relays' format: a table with a big id, an Option, a plain enum, a nested product list and a
// timestamp wrapper.
const SCHEMA = {
  typespace: {
    types: [
      {
        Product: {
          elements: [
            { name: { some: "entity_id" }, algebraic_type: { U64: [] } },
            { name: { some: "name" }, algebraic_type: { String: [] } },
            { name: { some: "owner" }, algebraic_type: { Sum: { variants: [{ name: { some: "some" }, algebraic_type: { U64: [] } }, { name: { some: "none" }, algebraic_type: { Product: { elements: [] } } }] } } },
            { name: { some: "kind" }, algebraic_type: { Ref: 1 } },
            { name: { some: "needs" }, algebraic_type: { Array: { Ref: 2 } } },
            { name: { some: "at" }, algebraic_type: { Product: { elements: [{ name: { some: "__timestamp_micros_since_unix_epoch__" }, algebraic_type: { I64: [] } }] } } },
          ],
        },
      },
      { Sum: { variants: [{ name: { some: "Item" }, algebraic_type: { Product: { elements: [] } } }, { name: { some: "Cargo" }, algebraic_type: { Product: { elements: [] } } }] } },
      { Product: { elements: [{ name: { some: "skill_id" }, algebraic_type: { I32: [] } }, { name: { some: "level" }, algebraic_type: { I32: [] } }] } },
    ],
  },
  tables: [{ name: "thing_state", product_type_ref: 0, primary_key: [0] }],
};

const shapes = tableShapes(SCHEMA as never, ["thing_state"]);
const ID = "1008806316831896322";

describe("parseLossless", () => {
  it("keeps long integers whole outside strings and leaves strings alone", () => {
    const text = `{"a":${ID},"b":[${ID},1.6000000238418579],"c":"[${ID},1]","d":12}`;
    expect(parseLossless(text)).toEqual({ a: ID, b: [ID, 1.6000000238418579], c: `[${ID},1]`, d: 12 });
  });
});

describe("decode", () => {
  const shape = shapes.thing_state.shape as Shape;
  const expected = {
    entity_id: ID,
    name: "Spool",
    owner: "1297036693020791834",
    kind: "Cargo",
    needs: [{ skill_id: 6, level: 30 }],
    at: "1765947106000000",
  };

  it("reads relay.bitjita.com's arrays", () => {
    const row = parseLossless(`[${ID},"Spool",[0,1297036693020791834],[1,[]],[[6,30]],[1765947106000000]]`);
    expect(decode(shape, row)).toEqual(expected);
  });

  it("reads relay.bitcraftsync.app's objects", () => {
    const row = parseLossless(
      `{"entity_id":${ID},"name":"Spool","owner":[0,1297036693020791834],"kind":[1,{}],"needs":[{"skill_id":6,"level":30}],"at":{"__timestamp_micros_since_unix_epoch__":1765947106000000}}`,
    );
    expect(decode(shape, row)).toEqual(expected);
  });

  it("gives null for None", () => {
    const row = parseLossless(`[${ID},"x",[1,[]],[0,[]],[],[0]]`);
    expect((decode(shape, row) as { owner: unknown }).owner).toBeNull();
  });
});

describe("messages", () => {
  const bitjitaRow = (id: string, name: string) => JSON.stringify(`[${id},"${name}",[1,[]],[0,[]],[],[0]]`);

  it("takes rows sent as JSON strings and applies an update as a delete and an insert", () => {
    const initial = parseMessage(
      `{"InitialSubscription":{"database_update":{"tables":[{"table_id":1,"table_name":"thing_state","num_rows":1,"updates":[{"deletes":[],"inserts":[${bitjitaRow(ID, "Old")}]}]}]},"request_id":1}}`,
    );
    expect(initial.kind).toBe("initial");
    if (initial.kind !== "initial") return;
    const tables = tablesFromInitial(initial.tables, shapes);
    expect(tables.get("thing_state")?.get(ID)?.name).toBe("Old");

    const update = parseMessage(
      `{"TransactionUpdate":{"status":{"Committed":{"tables":[{"table_id":1,"table_name":"thing_state","num_rows":1,"updates":[{"deletes":[${bitjitaRow(ID, "Old")}],"inserts":[${bitjitaRow(ID, "New")}]}]}]}}}}`,
    );
    expect(update.kind).toBe("transaction");
    if (update.kind !== "transaction") return;
    const applied = applyTransaction(tables, update.tables, shapes);
    expect(applied.touched).toEqual(new Set(["thing_state"]));
    expect(applied.inserts.get("thing_state")?.map((r) => r.name)).toEqual(["New"]);
    expect(applied.deletes.get("thing_state")?.map((r) => r.name)).toEqual(["Old"]);
    expect(tables.get("thing_state")?.size).toBe(1);
    expect(tables.get("thing_state")?.get(ID)?.name).toBe("New");
  });

  it("names no inserted rows for a transaction that only deletes", () => {
    const tables = tablesFromInitial([{ table: "thing_state", inserts: [parseLossless(JSON.parse(bitjitaRow(ID, "Old")))], deletes: [] }], shapes);
    const update = parseMessage(
      `{"TransactionUpdate":{"status":{"Committed":{"tables":[{"table_id":1,"table_name":"thing_state","num_rows":0,"updates":[{"deletes":[${bitjitaRow(ID, "Old")}],"inserts":[]}]}]}}}}`,
    );
    if (update.kind !== "transaction") throw new Error(update.kind);
    const applied = applyTransaction(tables, update.tables, shapes);
    expect(applied.touched).toEqual(new Set(["thing_state"]));
    expect(applied.inserts.size).toBe(0);
    expect(applied.deletes.get("thing_state")?.map((r) => r.name)).toEqual(["Old"]);
    expect(tables.get("thing_state")?.size).toBe(0);
  });

  it("passes an event table's rows on without keeping them", () => {
    const events = { craft_event: { pk: [], shape: { p: [["actor_entity_id", "big"], ["progress", "num"]] } as Shape } };
    const tables = new Map();
    for (const progress of [12, 12]) {
      const applied = applyTransaction(tables, [{ table: "craft_event", inserts: [[ID, progress]], deletes: [] }], events);
      expect(applied.touched).toEqual(new Set(["craft_event"]));
      expect(applied.inserts.get("craft_event")).toEqual([{ actor_entity_id: ID, progress: 12 }]);
    }
    expect(tables.size).toBe(0);
  });

  it("reads which request was refused", () => {
    const refused = (id: string) => parseMessage(`{"SubscriptionError":{"request_id":${id},"query_id":{"none":[]},"error":"no"}}`);
    expect(refused('{"some":7}')).toEqual({ kind: "error", error: "no", requestId: 7 });
    expect(refused("7")).toEqual({ kind: "error", error: "no", requestId: 7 });
    expect(refused('{"none":[]}')).toEqual({ kind: "error", error: "no" });
  });

  it("reads a refused subscription", () => {
    const m = parseMessage(`{"SubscriptionError":{"error":"module is still loading its initial state from upstream; retry shortly"}}`);
    expect(m).toEqual({ kind: "error", error: "module is still loading its initial state from upstream; retry shortly" });
  });
});
