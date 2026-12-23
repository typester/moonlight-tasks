import { describe, expect, it } from "vitest";
import { clockAt, timeLeft } from "@/format";
import { Pace, PACE_WINDOW_MS } from "@/data/pace";
import { readSwings, Workers, WORKING_FOR_MS } from "@/data/workers";

// Made-up ids: not real players, crafts or stations.
const STATION = "5001";
const OTHER_STATION = "5002";
const CRAFT_A = "8001";
const CRAFT_B = "8002";
const ANNA = "7001";
const BEN = "7002";

const craft = (id: string, progress: number) => ({ entity_id: id, building_entity_id: STATION, progress });
const action = (playerId: string, target: string | null, type = "craft") => ({ entity_id: playerId, action_type: type, target });
const rows = (tables: Record<string, Record<string, unknown>[]>) => new Map(Object.entries(tables));

describe("readSwings", () => {
  it("takes who, which craft and how much from a craft_event", () => {
    const read = readSwings(
      rows({
        craft_event: [{ actor_entity_id: ANNA, target_entity_id: CRAFT_A, progress: 12, is_crit: false }],
        progressive_action_state: [craft(CRAFT_A, 112)],
      }),
      rows({ progressive_action_state: [craft(CRAFT_A, 100)] }),
    );
    expect(read).toEqual({ swings: [{ playerId: ANNA, craftId: CRAFT_A, gained: 12 }], elsewhere: [], unnamed: false });
  });

  it("reads a swing from the player's action beside the craft's row, at its start and at its end", () => {
    const before = rows({ progressive_action_state: [craft(CRAFT_A, 100)] });
    const start = readSwings(rows({ player_action_state: [action(ANNA, STATION)], progressive_action_state: [craft(CRAFT_A, 100)] }), before);
    expect(start.swings).toEqual([{ playerId: ANNA, craftId: CRAFT_A, gained: 0 }]);
    const end = readSwings(rows({ player_action_state: [action(ANNA, STATION)], progressive_action_state: [craft(CRAFT_A, 112)] }), before);
    expect(end.swings).toEqual([{ playerId: ANNA, craftId: CRAFT_A, gained: 12 }]);
  });

  it("counts a player's swing once when two rows of theirs come beside it", () => {
    const read = readSwings(
      rows({ player_action_state: [action(ANNA, STATION), action(ANNA, STATION)], progressive_action_state: [craft(CRAFT_A, 112)] }),
      rows({ progressive_action_state: [craft(CRAFT_A, 100)] }),
    );
    expect(read.swings).toEqual([{ playerId: ANNA, craftId: CRAFT_A, gained: 12 }]);
  });

  it("says who swung at something other than a public craft", () => {
    const read = readSwings(rows({ player_action_state: [action(ANNA, OTHER_STATION), action(BEN, null, "extract")] }), rows({}));
    expect(read).toEqual({ swings: [], elsewhere: [ANNA], unnamed: false });
  });

  it("names nobody for several crafts, an action at another station or progress alone, and says so", () => {
    const before = rows({ progressive_action_state: [craft(CRAFT_A, 100), craft(CRAFT_B, 50)] });
    const nobody = { swings: [], elsewhere: [], unnamed: true };
    const two = [craft(CRAFT_A, 112), craft(CRAFT_B, 50)];
    expect(readSwings(rows({ player_action_state: [action(ANNA, STATION)], progressive_action_state: two }), before)).toEqual(nobody);
    const one = [craft(CRAFT_A, 112)];
    expect(readSwings(rows({ player_action_state: [action(ANNA, OTHER_STATION)], progressive_action_state: one }), before)).toEqual(nobody);
    expect(readSwings(rows({ player_action_state: [action(ANNA, null)], progressive_action_state: one }), before)).toEqual(nobody);
    expect(readSwings(rows({ progressive_action_state: one }), before)).toEqual(nobody);
  });

  it("takes a craft's first row, and one that did not move, for no progress", () => {
    expect(readSwings(rows({ progressive_action_state: [craft(CRAFT_A, 100)] }), rows({})).unnamed).toBe(false);
    const same = rows({ progressive_action_state: [craft(CRAFT_A, 100)] });
    expect(readSwings(same, same).unnamed).toBe(false);
  });
});

describe("Workers", () => {
  it("lists the players on each craft in the order they started", () => {
    const w = new Workers();
    w.swung(BEN, CRAFT_A, 1000);
    w.swung(ANNA, CRAFT_A, 2000);
    w.swung(BEN, CRAFT_A, 3000);
    expect(w.byCraft(3000).get(CRAFT_A)).toEqual([BEN, ANNA]);
  });

  it("moves a player to the craft of their latest swing", () => {
    const w = new Workers();
    w.swung(ANNA, CRAFT_A, 1000);
    w.swung(ANNA, CRAFT_B, 2000);
    const by = w.byCraft(2000);
    expect(by.has(CRAFT_A)).toBe(false);
    expect(by.get(CRAFT_B)).toEqual([ANNA]);
  });

  it("takes a player off who left", () => {
    const w = new Workers();
    w.swung(ANNA, CRAFT_A, 1000);
    w.left(ANNA);
    expect(w.byCraft(2000).size).toBe(0);
  });

  it("lets a player go a minute after their last swing, and starts them afresh after", () => {
    const w = new Workers();
    w.swung(ANNA, CRAFT_A, 1000);
    w.swung(BEN, CRAFT_A, 5000);
    expect(w.byCraft(1000 + WORKING_FOR_MS - 1).get(CRAFT_A)).toEqual([ANNA, BEN]);
    expect(w.byCraft(1000 + WORKING_FOR_MS).get(CRAFT_A)).toEqual([BEN]);
    w.swung(ANNA, CRAFT_A, 1000 + WORKING_FOR_MS + 1);
    expect(w.byCraft(1000 + WORKING_FOR_MS + 1).get(CRAFT_A)).toEqual([BEN, ANNA]);
  });

  it("forgets everyone on clear", () => {
    const w = new Workers();
    w.swung(ANNA, CRAFT_A, 1000);
    w.clear();
    expect(w.byCraft(1000).size).toBe(0);
  });
});

describe("Pace", () => {
  it("gives the time left from the changes, not from where the craft first stood", () => {
    const p = new Pace();
    p.note(CRAFT_A, 1000, 0); // seen at load; still for 100 s
    p.note(CRAFT_A, 1020, 100_000);
    p.note(CRAFT_A, 1040, 102_000);
    p.note(CRAFT_A, 1060, 104_000);
    p.note(CRAFT_A, 1080, 106_000);
    // 60 in 6 s: 10 a second.
    expect(p.secondsLeft(CRAFT_A, 600, 106_000)).toBeCloseTo(60);
  });

  it("needs three changes at least five seconds apart", () => {
    const p = new Pace();
    p.note(CRAFT_A, 0, 0);
    p.note(CRAFT_A, 20, 1000);
    p.note(CRAFT_A, 40, 2000);
    expect(p.secondsLeft(CRAFT_A, 100, 2000)).toBeNull();
    p.note(CRAFT_A, 60, 3000);
    expect(p.secondsLeft(CRAFT_A, 100, 3000)).toBeNull();
    p.note(CRAFT_A, 120, 6000);
    expect(p.secondsLeft(CRAFT_A, 100, 6000)).toBeCloseTo(5);
  });

  it("counts a pause inside the window, and only the last two minutes", () => {
    const p = new Pace();
    p.note(CRAFT_A, 0, 0);
    p.note(CRAFT_A, 100, 10_000);
    p.note(CRAFT_A, 200, 20_000);
    p.note(CRAFT_A, 300, 80_000); // a minute's rest before this swing
    expect(p.secondsLeft(CRAFT_A, 1000, 80_000)).toBeCloseTo(350);
    p.note(CRAFT_A, 400, 20_000 + PACE_WINDOW_MS + 1);
    p.note(CRAFT_A, 500, 20_000 + PACE_WINDOW_MS + 2000);
    // The changes at 10 s and 20 s left the window: 300 to 500 between 80 s and 142 s.
    expect(p.secondsLeft(CRAFT_A, 1000, 20_000 + PACE_WINDOW_MS + 2000)).toBeCloseTo(310);
  });

  it("slows while nobody swings, until the changes leave the window", () => {
    const p = new Pace();
    p.note(CRAFT_A, 0, 0);
    p.note(CRAFT_A, 20, 1000);
    p.note(CRAFT_A, 40, 2000);
    p.note(CRAFT_A, 60, 3000);
    p.note(CRAFT_A, 80, 6000);
    // 60 between 1 s and 6 s.
    expect(p.secondsLeft(CRAFT_A, 120, 6000)).toBeCloseTo(10);
    // A 2 s rest counts in full: 60 in 7 s.
    expect(p.secondsLeft(CRAFT_A, 120, 8000)).toBeCloseTo(14);
    // A 30 s rest counts for the 5 s of work seen at most: 60 in 10 s.
    expect(p.secondsLeft(CRAFT_A, 120, 36_000)).toBeCloseTo(20);
    expect(p.secondsLeft(CRAFT_A, 120, 1000 + PACE_WINDOW_MS + 1)).toBeNull();
  });

  it("counts a rest in full once the work seen is longer than it", () => {
    const p = new Pace();
    p.note(CRAFT_A, 0, 0);
    for (let t = 2000; t <= 100_000; t += 2000) p.note(CRAFT_A, t / 100, t);
    // In the window at 140 s: 800 between 20 s and 100 s, then a 40 s rest, all of it counted: 800 in 120 s.
    expect(p.secondsLeft(CRAFT_A, 980, 140_000)).toBeCloseTo(147, 0);
  });

  it("forgets crafts no longer listed", () => {
    const p = new Pace();
    for (const [i, t] of [0, 2000, 4000, 6000].entries()) p.note(CRAFT_A, i * 10, t);
    p.keep(new Set([CRAFT_B]));
    expect(p.secondsLeft(CRAFT_A, 100, 6000)).toBeNull();
  });
});

describe("timeLeft", () => {
  it("rounds to what a glance needs", () => {
    expect(timeLeft(12)).toBe("<1m");
    expect(timeLeft(123)).toBe("~2m");
    expect(timeLeft(1557)).toBe("~26m");
    expect(timeLeft(6420)).toBe("~1h 47m");
    expect(timeLeft(3590)).toBe("~1h 00m");
    expect(timeLeft(134_460)).toBe("~1d 13h");
  });
});

describe("clockAt", () => {
  it("names the day only when it is not today", () => {
    const day = (d: Date) => d.toLocaleString([], { weekday: "short" });
    const now = new Date(2026, 11, 20, 14, 0);
    const later = new Date(2026, 11, 20, 15, 12);
    const tomorrow = new Date(2026, 11, 21, 9, 5);
    expect(clockAt(later.getTime(), now.getTime())).not.toContain(day(later));
    expect(clockAt(tomorrow.getTime(), now.getTime())).toContain(day(tomorrow));
  });
});
