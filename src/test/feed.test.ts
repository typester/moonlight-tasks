import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Feed } from "@/relay/feed";

vi.mock("@/relay/schema", async (original) => ({ ...(await original<object>()), shapesFor: () => Promise.resolve({}) }));

class Socket {
  static OPEN = 1;
  static all: Socket[] = [];
  readyState = 1;
  asked: string[][] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  constructor(readonly url: string) {
    Socket.all.push(this);
  }
  send(text: string) {
    this.asked.push(JSON.parse(text).Subscribe.query_strings);
    this.lastId = JSON.parse(text).Subscribe.request_id;
  }
  close() {
    this.readyState = 3;
  }
  lastId = 0;
  refuse(id: number | null = this.lastId) {
    this.onmessage?.({ data: JSON.stringify({ SubscriptionError: { request_id: id === null ? { none: [] } : { some: id }, error: "no event tables" } }) });
  }
  answer() {
    this.onmessage?.({ data: JSON.stringify({ InitialSubscription: { database_update: { tables: [] }, request_id: this.lastId } }) });
  }
}

const EVENTS = ["SELECT * FROM craft_event WHERE target_entity_id = 8001"];
const ACTIONS = ["SELECT * FROM player_action_state WHERE chunk_index = 1"];
const relayOf = (s: Socket) => new URL(s.url).hostname;

let feed: Feed;
const last = () => Socket.all[Socket.all.length - 1];
async function connected() {
  await vi.advanceTimersByTimeAsync(0);
  last().onopen?.();
  return last();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Socket);
  Socket.all = [];
  feed = new Feed("idc-14", [], () => undefined, () => undefined);
});
afterEach(() => {
  feed.close();
  vi.useRealTimers();
});

describe("Feed with fallback queries", () => {
  it("asks them on the same connection when the relay refuses the first ones", async () => {
    feed.setQueries(EVENTS, ACTIONS);
    const s = await connected();
    expect(feed.fellBack).toBe(false);
    s.refuse();
    expect(s.asked).toEqual([EVENTS, ACTIONS]);
    expect(feed.fellBack).toBe(true);
    s.answer();
    expect(feed.info.status).toBe("live");
    expect(Socket.all.length).toBe(1);
  });

  it("stays on them until the connection ends, then asks the first ones again", async () => {
    feed.setQueries(EVENTS, ACTIONS);
    const s = await connected();
    s.refuse();
    s.answer();
    const more = [...ACTIONS, "SELECT * FROM player_action_state WHERE chunk_index = 2"];
    feed.setQueries(EVENTS, more);
    expect(s.asked).toEqual([EVENTS, ACTIONS, more]);
    s.onclose?.();
    await vi.advanceTimersByTimeAsync(1000);
    const next = await connected();
    expect(next).not.toBe(s);
    expect(feed.fellBack).toBe(false);
    expect(next.asked).toEqual([EVENTS]);
  });

  it("goes to the other relay when those are refused too", async () => {
    feed.setQueries(EVENTS, ACTIONS);
    const s = await connected();
    s.refuse(null);
    s.refuse(null);
    expect(s.readyState).toBe(3);
    await vi.advanceTimersByTimeAsync(1000);
    const next = await connected();
    expect([relayOf(s), relayOf(next)]).toEqual(["relay.bitcraftsync.app", "relay.bitjita.com"]);
    expect(next.asked).toEqual([EVENTS]);
  });

  it("is not moved by the refusal of a Subscribe a later one replaced", async () => {
    feed.setQueries(EVENTS, ACTIONS);
    const s = await connected();
    const first = s.lastId;
    feed.setQueries([...EVENTS, "SELECT * FROM claim_state"], ACTIONS);
    const second = s.lastId;
    s.refuse(first);
    expect(feed.fellBack).toBe(false);
    s.refuse(second);
    expect(s.asked.length).toBe(3);
    expect(s.asked[2]).toEqual(ACTIONS);
    s.refuse(second);
    expect(s.readyState).toBe(1);
  });

  it("goes to the other relay at once with no fallback", async () => {
    feed.setQueries(EVENTS);
    const s = await connected();
    s.refuse();
    expect(s.readyState).toBe(3);
    expect(feed.fellBack).toBe(false);
  });

  it("takes them when told to", async () => {
    feed.setQueries(EVENTS, ACTIONS);
    const s = await connected();
    s.answer();
    feed.fallBack();
    expect(s.asked).toEqual([EVENTS, ACTIONS]);
    expect(feed.fellBack).toBe(true);
  });
});
