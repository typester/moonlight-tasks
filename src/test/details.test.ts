import { describe, expect, it } from "vitest";
import { clockAt, timeLeft } from "@/format";
import { Pace, PACE_WINDOW_MS } from "@/data/pace";
import { Workers, WORKING_FOR_MS } from "@/data/workers";

// Made-up ids: not real players, crafts or stations.
const STATION = "5001";
const OTHER_STATION = "5002";
const CRAFT_A = "8001";
const CRAFT_B = "8002";
const ANNA = "7001";
const BEN = "7002";

const swing = (craft: { id: string; buildingId: string }[], ...actions: [string, string | null][]) => ({
  crafts: craft,
  actions: actions.map(([playerId, target]) => ({ playerId, target })),
});
const a = { id: CRAFT_A, buildingId: STATION };
const b = { id: CRAFT_B, buildingId: STATION };

describe("Workers", () => {
  it("puts a player on the craft their swing came beside, in the order they started", () => {
    const w = new Workers();
    w.observe(swing([a], [BEN, STATION]), 1000);
    w.observe(swing([a], [ANNA, STATION]), 2000);
    w.observe(swing([a], [BEN, STATION]), 3000);
    expect(w.byCraft(3000).get(CRAFT_A)).toEqual([BEN, ANNA]);
  });

  it("tells two crafts of one station apart by the row that came with the swing", () => {
    const w = new Workers();
    w.observe(swing([a], [ANNA, STATION]), 1000);
    w.observe(swing([b], [BEN, STATION]), 1000);
    const by = w.byCraft(1500);
    expect(by.get(CRAFT_A)).toEqual([ANNA]);
    expect(by.get(CRAFT_B)).toEqual([BEN]);
  });

  it("moves a player to the craft of their latest swing", () => {
    const w = new Workers();
    w.observe(swing([a], [ANNA, STATION]), 1000);
    w.observe(swing([b], [ANNA, STATION]), 2000);
    const by = w.byCraft(2000);
    expect(by.has(CRAFT_A)).toBe(false);
    expect(by.get(CRAFT_B)).toEqual([ANNA]);
  });

  it("takes a player off when a swing of theirs comes beside no public craft", () => {
    const w = new Workers();
    w.observe(swing([a], [ANNA, STATION]), 1000);
    w.observe(swing([], [ANNA, STATION]), 2000);
    expect(w.byCraft(2000).size).toBe(0);
  });

  it("learns nothing from a transaction with several crafts, or an action at another station", () => {
    const w = new Workers();
    w.observe(swing([a, b], [ANNA, STATION]), 1000);
    w.observe(swing([a], [BEN, OTHER_STATION]), 1000);
    w.observe(swing([a], [BEN, null]), 1000);
    expect(w.byCraft(1000).size).toBe(0);
  });

  it("lets a player go a minute after their last swing, and starts them afresh after", () => {
    const w = new Workers();
    w.observe(swing([a], [ANNA, STATION]), 1000);
    w.observe(swing([a], [BEN, STATION]), 5000);
    expect(w.byCraft(1000 + WORKING_FOR_MS - 1).get(CRAFT_A)).toEqual([ANNA, BEN]);
    expect(w.byCraft(1000 + WORKING_FOR_MS).get(CRAFT_A)).toEqual([BEN]);
    w.observe(swing([a], [ANNA, STATION]), 1000 + WORKING_FOR_MS + 1);
    expect(w.byCraft(1000 + WORKING_FOR_MS + 1).get(CRAFT_A)).toEqual([BEN, ANNA]);
  });

  it("forgets everyone on clear", () => {
    const w = new Workers();
    w.observe(swing([a], [ANNA, STATION]), 1000);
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
