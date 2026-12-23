import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { getStore as GetStore } from "@/data/store";
import type { FeedEvent } from "@/relay/feed";
import type { Row } from "@/relay/schema";

// Made-up ids and names: not real players, crafts or stations.
const STATION = "5001";
const CRAFT = "8001";
const ANNA = "7001";
const DAN = "7002";

const { FakeFeed, answers } = vi.hoisted(() => {
  class FakeFeed {
    static all: FakeFeed[] = [];
    info = { status: "live", relay: "test" };
    tables = new Map<string, Map<string, Record<string, unknown>>>();
    fellBack = false;
    queries: string[] = [];
    fallback: string[] | null = null;
    constructor(readonly module: string, _tables: string[], readonly onEvent: (e: FeedEvent) => void) {
      FakeFeed.all.push(this);
    }
    setQueries(queries: string[], fallback: string[] | null = null) {
      this.queries = queries;
      this.fallback = fallback;
    }
    fallBack() {
      this.fellBack = true;
    }
    close() {}
  }
  const answers: Record<string, Record<string, unknown>[]> = {
    skill_desc: [{ id: 5, name: "Carpentry", skill_category: "Profession" }],
    tool_type_desc: [],
    building_desc: [{ id: 1, name: "Test Carpentry Station", functions: [{ crafting_slots: 1, level: 5 }] }],
    crafting_recipe_desc: [
      { id: 2, experience_per_progress: [{ skill_id: 5, quantity: 1 }], crafted_item_stacks: [{ item_id: 3, quantity: 1, item_type: "Item" }], actions_required: 1000 },
    ],
    item_desc: [{ id: 3, name: "Test Plank", tier: 5, icon_asset_name: "" }],
    player_username_state: [{ entity_id: "7002", username: "Dan" }],
    location_state: [{ entity_id: "5001", chunk_index: "215288" }],
  };
  return { FakeFeed, answers };
});
vi.mock("@/relay/feed", () => ({ Feed: FakeFeed }));
vi.mock("@/relay/oneshot", () => ({
  query: async (_module: string, _tables: string[], queries: string[]) => {
    const names = new Set(queries.map((q) => /FROM (\w+)/.exec(q)![1]));
    return new Map([...names].map((n) => [n, answers[n] ?? []]));
  },
}));

const progressRow = (progress: number) => ({ entity_id: CRAFT, building_entity_id: STATION, recipe_id: 2, progress, craft_count: 1, owner_entity_id: ANNA });

let store: ReturnType<typeof GetStore>;
let feed: InstanceType<typeof FakeFeed>;
let progress = 0;

const rows = (list: Row[], key = "entity_id") => new Map(list.map((r) => [String(r[key]), r]));
function emit(inserts: Record<string, Row[]>, deletes: Record<string, Row[]> = {}, initial = false) {
  feed.onEvent({ initial, touched: new Set(), tables: feed.tables, inserts: new Map(Object.entries(inserts)), deletes: new Map(Object.entries(deletes)) });
}
/** A swing's transaction: the craft's row, and what names the player where the relay sends it. */
function swing(playerId: string, gained: number, named: "event" | "action" | "nothing" = "event") {
  const before = progressRow(progress);
  progress += gained;
  feed.tables.set("progressive_action_state", rows([progressRow(progress)]));
  const beside: Record<string, Row[]> =
    named === "event"
      ? { craft_event: [{ actor_entity_id: playerId, target_entity_id: CRAFT, progress: gained, is_crit: false }] }
      : named === "action"
        ? { player_action_state: [{ entity_id: playerId, action_type: "craft", target: STATION }] }
        : {};
  emit({ progressive_action_state: [progressRow(progress)], ...beside }, { progressive_action_state: [before] });
}
/** As Chrome does in a tab hidden for long: a timer set from a repeating one, or from such a timer, waits a minute. */
function holdTimers() {
  const { setTimeout: once, setInterval: repeat } = globalThis;
  let nested = false;
  const run = (deep: boolean, f: () => void) => () => {
    const outer = nested;
    nested = deep;
    f();
    nested = outer;
  };
  vi.stubGlobal("setTimeout", (f: () => void, ms = 0) => once(run(nested, f), nested ? 60_000 : ms));
  vi.stubGlobal("setInterval", (f: () => void, ms = 0) => repeat(run(true, f), ms));
}
const work = () => store.getSnapshot().work.get(CRAFT);
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

async function open(details: boolean, at = 0) {
  vi.resetModules();
  FakeFeed.all = [];
  localStorage.setItem("settings:v1", JSON.stringify({ details }));
  store = (await import("@/data/store")).getStore();
  feed = FakeFeed.all[0];
  progress = at;
  feed.tables = new Map([
    ["building_state", rows([{ entity_id: STATION, building_description_id: 1 }])],
    ["claim_member_state", rows([{ entity_id: "1", player_entity_id: ANNA, user_name: "Anna", inventory_permission: true }])],
    ["public_progressive_action_state", rows([{ entity_id: CRAFT, building_entity_id: STATION, owner_entity_id: ANNA }])],
    ["progressive_action_state", rows([progressRow(progress)])],
  ]);
  emit({}, {}, true);
  await wait(3000);
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 23, 12, 0) });
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the work on each task", () => {
  it("is not read while Details is off", async () => {
    await open(false);
    expect(store.getSnapshot().tasks.map((t) => t.item)).toEqual(["Test Plank"]);
    expect(feed.queries.some((q) => /craft_event|player_action_state/.test(q))).toBe(false);
    expect(feed.fallback).toBeNull();
    swing(ANNA, 50);
    await wait(500);
    expect(work()).toBeUndefined();
  });

  it("names who is on a task and each one's part, from the first swing", async () => {
    await open(true, 300);
    expect(feed.queries).toContain(`SELECT * FROM craft_event WHERE target_entity_id = ${CRAFT}`);
    swing(ANNA, 4);
    await wait(500);
    expect(work()).toMatchObject({ people: [{ name: "Anna", membership: "member", share: "<1%" }], earlier: [], untracked: "30%" });
    swing(ANNA, 96);
    swing(DAN, 20);
    await wait(1000);
    expect(work()).toMatchObject({
      people: [
        { name: "Anna", membership: "member", share: "10%" },
        { name: "Dan", membership: "visitor", share: "2%" },
      ],
      earlier: [],
      untracked: "30%",
    });
  });

  it("keeps those who stopped, the largest part first, over a reload too", async () => {
    await open(true);
    swing(DAN, 20);
    swing(ANNA, 100);
    // With no message coming, the page is rebuilt every 15 seconds.
    await wait(76_000);
    const stopped = { people: [], earlier: [{ name: "Anna", share: "10%" }, { name: "Dan", share: "2%" }], untracked: null, secondsLeft: null };
    expect(work()).toMatchObject(stopped);
    swing(ANNA, 1);
    await open(true, progress);
    expect(work()).toMatchObject(stopped);
  });

  it("reads the players' actions around the stations when the relay refuses event tables", async () => {
    await open(true);
    feed.fallBack();
    emit({}, {}, true);
    await wait(1000);
    expect(feed.fallback).toContain("SELECT * FROM player_action_state WHERE chunk_index = 215288");
    swing(ANNA, 100, "action");
    await wait(500);
    expect(work()).toMatchObject({ people: [{ name: "Anna", share: "10%" }], untracked: null });
  });

  it("turns to them when progress moves for ten seconds without one craft_event", async () => {
    await open(true);
    for (let s = 0; s <= 10; s += 1) {
      swing(ANNA, 10, "nothing");
      expect(feed.fellBack).toBe(false);
      await wait(1000);
    }
    swing(ANNA, 10, "nothing");
    expect(feed.fellBack).toBe(true);
  });

  it("stays with the events while they come between unnamed progress", async () => {
    await open(true);
    for (let s = 0; s < 60; s += 1) {
      swing(ANNA, 1, s % 9 ? "nothing" : "event");
      await wait(1000);
    }
    expect(feed.fellBack).toBe(false);
  });

  it("asks for a craft made public within seconds in a tab hidden for long", async () => {
    holdTimers();
    await open(true);
    const askedFor = async (id: string) => {
      feed.tables.get("public_progressive_action_state")!.set(id, { entity_id: id, building_entity_id: STATION, owner_entity_id: ANNA });
      emit({});
      await wait(3000);
      return feed.queries.includes(`SELECT * FROM craft_event WHERE target_entity_id = ${id}`);
    };
    // The page is rebuilt every 15 seconds of itself: one craft two seconds after that, one just before the next.
    await wait(14_000);
    expect(await askedFor("8002")).toBe(true);
    await wait(9900);
    expect(await askedFor("8003")).toBe(true);
  });

  it("forgets who is on it, not what they did, when Details is switched off and on", async () => {
    await open(true);
    swing(ANNA, 100);
    store.setDetails(false);
    swing(ANNA, 100);
    store.setDetails(true);
    await wait(500);
    expect(work()).toMatchObject({ people: [], earlier: [{ name: "Anna", share: "10%" }], untracked: "10%" });
  });
});
