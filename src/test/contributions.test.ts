import { beforeEach, describe, expect, it, vi } from "vitest";
import { Contributions, sharesOf } from "@/data/contributions";

// Made-up ids: not real players or crafts.
const CRAFT = "8001";
const OTHER = "8002";
const ANNA = "7001";
const BEN = "7002";
const DAY = 86_400_000;

let kept: Map<string, string>;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  });
});

describe("Contributions", () => {
  it("adds up each player's swings on a craft, the most first", () => {
    const c = new Contributions();
    c.add(CRAFT, ANNA, 10, 0);
    c.add(CRAFT, BEN, 25, 0);
    c.add(CRAFT, ANNA, 10, 0);
    c.add(OTHER, ANNA, 5, 0);
    expect(c.of(CRAFT)).toEqual([[BEN, 25], [ANNA, 20]]);
    expect(c.of("8003")).toEqual([]);
  });

  it("comes back after a reload, and counts on", () => {
    const before = new Contributions();
    before.add(CRAFT, ANNA, 10, 1000);
    before.save(1000, true);
    const after = new Contributions();
    expect(after.of(CRAFT)).toEqual([[ANNA, 10]]);
    after.add(CRAFT, ANNA, 10, 2000);
    expect(after.of(CRAFT)).toEqual([[ANNA, 20]]);
  });

  it("saves every five seconds at most, and at once on leaving", () => {
    const c = new Contributions();
    c.add(CRAFT, ANNA, 10, 10_000);
    c.save(10_000);
    c.add(CRAFT, ANNA, 10, 12_000);
    c.save(12_000);
    expect(new Contributions().of(CRAFT)).toEqual([[ANNA, 10]]);
    c.save(15_000);
    expect(new Contributions().of(CRAFT)).toEqual([[ANNA, 20]]);
    c.add(CRAFT, ANNA, 10, 16_000);
    c.save(16_000, true);
    expect(new Contributions().of(CRAFT)).toEqual([[ANNA, 30]]);
  });

  it("counts a swing seen in two tabs once", () => {
    const first = new Contributions();
    first.add(CRAFT, ANNA, 100, 0);
    first.save(0, true);
    const second = new Contributions();
    // The second tab saves after the first has saved a swing it has not seen itself yet.
    for (let now = 6000; now <= 60_000; now += 6000) {
      first.add(CRAFT, ANNA, 10, now);
      first.save(now);
      second.save(now);
      second.add(CRAFT, ANNA, 10, now);
    }
    second.save(66_000);
    expect(first.of(CRAFT)).toEqual([[ANNA, 200]]);
    expect(second.of(CRAFT)).toEqual([[ANNA, 200]]);
    expect(new Contributions().of(CRAFT)).toEqual([[ANNA, 200]]);
  });

  it("keeps what only one of two tabs saw", () => {
    const first = new Contributions();
    const second = new Contributions();
    first.add(CRAFT, ANNA, 10, 0);
    second.add(CRAFT, BEN, 20, 0);
    second.add(OTHER, BEN, 5, 0);
    first.save(0, true);
    second.save(0, true);
    const after = new Contributions();
    expect(after.of(CRAFT)).toEqual([[BEN, 20], [ANNA, 10]]);
    expect(after.of(OTHER)).toEqual([[BEN, 5]]);
  });

  it("forgets a craft a day after it left the list, in the browser's copy too", () => {
    const c = new Contributions();
    c.add(CRAFT, ANNA, 10, 0);
    c.add(OTHER, ANNA, 10, 0);
    c.save(0, true);
    c.keep([CRAFT, OTHER], 1000);
    c.keep([OTHER], 1000 + DAY);
    expect(c.of(CRAFT)).toEqual([[ANNA, 10]]);
    c.keep([OTHER], 1001 + DAY);
    expect(c.of(CRAFT)).toEqual([]);
    c.add(OTHER, ANNA, 10, 1001 + DAY);
    c.save(1001 + DAY, true);
    expect(new Contributions().of(CRAFT)).toEqual([]);
    expect(new Contributions().of(OTHER)).toEqual([[ANNA, 20]]);
  });

  it("has a craft still on the list when the page opens days later", () => {
    const before = new Contributions();
    before.add(CRAFT, ANNA, 10, 0);
    before.save(0, true);
    const after = new Contributions();
    after.keep([CRAFT], 3 * DAY);
    after.add(CRAFT, ANNA, 10, 3 * DAY);
    after.save(3 * DAY, true);
    expect(new Contributions().of(CRAFT)).toEqual([[ANNA, 20]]);
  });

  it("starts over from a broken copy, and counts with no storage at all", () => {
    kept.set("contributions:v1", '{"8001":{"at":1}}');
    expect(new Contributions().of(CRAFT)).toEqual([]);
    kept.set("contributions:v1", "{");
    expect(new Contributions().of(CRAFT)).toEqual([]);
    vi.stubGlobal("localStorage", undefined);
    const c = new Contributions();
    c.add(CRAFT, ANNA, 10, 0);
    c.save(0, true);
    expect(c.of(CRAFT)).toEqual([[ANNA, 10]]);
  });
});

describe("sharesOf", () => {
  it("gives each player's part of the whole craft, and the part not seen", () => {
    const shares = sharesOf([[ANNA, 180], [BEN, 34]], 400, 1000);
    expect([...shares!.byPlayer]).toEqual([[ANNA, "18%"], [BEN, "3%"]]);
    expect(shares!.untracked).toBe("18%");
  });

  it("never adds up to more than the bar says", () => {
    const shares = sharesOf([[ANNA, 17]], 29, 1000);
    expect([...shares!.byPlayer.values()]).toEqual(["1%"]);
    expect(shares!.untracked).toBe("1%");
  });

  it("gives nothing while nothing was seen, and all of it from the first swing", () => {
    expect(sharesOf([], 400, 1000)).toBeNull();
    const first = sharesOf([[ANNA, 1]], 400, 1000);
    expect([...first!.byPlayer.values()]).toEqual(["<1%"]);
    expect(first!.untracked).toBe("39%");
    expect([...sharesOf([[ANNA, 10], [BEN, 9]], 400, 1000)!.byPlayer.values()]).toEqual(["1%", "<1%"]);
  });

  it("leaves an unseen part under 1% out", () => {
    expect(sharesOf([[ANNA, 391]], 400, 1000)!.untracked).toBeNull();
    expect(sharesOf([[ANNA, 390]], 400, 1000)!.untracked).toBe("1%");
    expect(sharesOf([[ANNA, 410]], 400, 1000)!.untracked).toBeNull();
  });
});
