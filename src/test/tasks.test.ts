import { describe, expect, it } from "vitest";
import type { Recipe } from "@/data/descs";
import { NewTasks, NEW_FOR_MS } from "@/data/newTasks";
import { DEFAULT_PREFS, notificationText, shouldNotify } from "@/data/notifyRules";
import { buildTasks, bySkill, helpOf, scoped, skillCounts, sortTasks, type Ability, type ClaimRows, type DescView } from "@/data/tasks";

// Made-up rows: names and ids are not real players'.
const SMITHING = 6;
const TAILORING = 10;
const HAMMER = 3;
const SCISSORS = 8;

const recipe = (skillId: number, level: number, toolType: number, tier: number, actions: number, xp: number, out: number): Recipe => ({
  skillId,
  xpPerProgress: xp,
  levels: [{ skillId, level }],
  tools: [{ toolType, tier }],
  actions,
  out: { kind: "Item", id: out, qty: 1 },
});

const descs: DescView = {
  recipes: new Map([
    [100, recipe(SMITHING, 30, HAMMER, 3, 120, 2, 9001)],
    [200, recipe(TAILORING, 60, SCISSORS, 6, 50, 2.4, 9002)],
  ]),
  things: new Map([
    ["Item:9001", { name: "Emarium Ingot", tier: 3, icon: "GeneratedIcons/Items/EmariumIngot" }],
    ["Item:9002", { name: "Peerless Cloth", tier: 6, icon: "" }],
  ]),
  skills: new Map([
    [SMITHING, { id: SMITHING, name: "Smithing", profession: true }],
    [TAILORING, { id: TAILORING, name: "Tailoring", profession: true }],
  ]),
  toolTypes: new Map([
    [HAMMER, "Hammer"],
    [SCISSORS, "Scissors"],
  ]),
  names: new Map([["7003", "Wanderer"]]),
};

const rows: ClaimRows = {
  members: new Map([
    ["7001", { name: "Ada", storage: true }],
    ["7002", { name: "Bo", storage: false }],
  ]),
  stations: new Map([
    ["500", { name: "Ornate Smithing Station", tier: 7 }],
    ["501", { name: "Peerless Tailoring Station", tier: 6 }],
  ]),
  publicCrafts: new Map([
    ["1000000000000000001", { buildingId: "500", ownerId: "7001" }],
    ["1000000000000000002", { buildingId: "501", ownerId: "7002" }],
    ["1000000000000000003", { buildingId: "500", ownerId: "7003" }],
    ["1000000000000000004", { buildingId: "500", ownerId: "7001" }],
    ["1000000000000000005", { buildingId: "999", ownerId: "7001" }],
  ]),
  progress: new Map([
    ["1000000000000000001", { recipeId: 100, progress: 1200, craftCount: 100, ownerId: "7001" }],
    ["1000000000000000002", { recipeId: 200, progress: 0, craftCount: 10, ownerId: "7002" }],
    ["1000000000000000003", { recipeId: 100, progress: 0, craftCount: 10, ownerId: "7003" }],
    // Finished, waiting for its owner to collect it.
    ["1000000000000000004", { recipeId: 100, progress: 1200, craftCount: 10, ownerId: "7001" }],
    // At a building that is not one of the claim's stations.
    ["1000000000000000005", { recipeId: 100, progress: 0, craftCount: 10, ownerId: "7001" }],
  ]),
};

const tasks = buildTasks(rows, descs);
const byId = new Map(tasks.map((t) => [t.id, t]));

describe("buildTasks", () => {
  it("keeps unfinished public crafts at the claim's stations", () => {
    expect([...byId.keys()].sort()).toEqual(["1000000000000000001", "1000000000000000002", "1000000000000000003"]);
  });

  it("works out the numbers and the owner's membership", () => {
    const a = byId.get("1000000000000000001")!;
    expect(a).toMatchObject({ item: "Emarium Ingot", count: 100, total: 12_000, progress: 1200, xpLeft: 21_600, owner: "Ada", membership: "member" });
    expect(byId.get("1000000000000000002")).toMatchObject({ owner: "Bo", membership: "claim" });
    expect(byId.get("1000000000000000003")).toMatchObject({ owner: "Wanderer", membership: "visitor" });
  });
});

describe("helping", () => {
  const who: Ability = { entityId: "7002", levels: new Map([[SMITHING, 40], [TAILORING, 55]]), tools: new Map([[HAMMER, 4], [SCISSORS, 6]]) };

  it("checks every level and tool, and calls the character's own craft theirs", () => {
    expect(helpOf(byId.get("1000000000000000001")!, who)).toEqual({ verdict: "yes", levels: [true], tools: [true] });
    expect(helpOf(byId.get("1000000000000000002")!, who).verdict).toBe("own");
    expect(helpOf(byId.get("1000000000000000002")!, { ...who, entityId: "7009" })).toEqual({ verdict: "no", levels: [false], tools: [true] });
    expect(helpOf(byId.get("1000000000000000001")!, { ...who, tools: new Map([[HAMMER, 2]]) }).verdict).toBe("no");
  });

  it("filters by view and by what the character can help with", () => {
    expect(scoped(tasks, { view: "members", canHelpOnly: false }, null).map((t) => t.id)).toEqual(["1000000000000000001"]);
    expect(scoped(tasks, { view: "everyone", canHelpOnly: true }, who).map((t) => t.id).sort()).toEqual([
      "1000000000000000001",
      "1000000000000000003",
    ]);
    expect(bySkill(tasks, TAILORING).map((t) => t.id)).toEqual(["1000000000000000002"]);
    expect(skillCounts(tasks)).toEqual([
      { skillId: SMITHING, skill: "Smithing", count: 2 },
      { skillId: TAILORING, skill: "Tailoring", count: 1 },
    ]);
  });

  it("sorts by XP left, by how near done, and newest first", () => {
    expect(sortTasks(tasks, "xp").map((t) => t.xpLeft)).toEqual([21_600, 2_400, 1_200]);
    expect(sortTasks(tasks, "done")[0].id).toBe("1000000000000000001");
    expect(sortTasks(tasks, "new").map((t) => t.id)).toEqual(["1000000000000000003", "1000000000000000002", "1000000000000000001"]);
  });
});

describe("new tasks", () => {
  it("takes the first set as the baseline, and anything after as new for ten minutes", () => {
    const n = new NewTasks();
    expect(n.observe(["a", "b"], 0)).toEqual([]);
    expect(n.observe(["a", "b", "c"], 1000)).toEqual(["c"]);
    // A reconnection's first answer brings what came in the gap.
    expect(n.observe(["a", "c", "d"], 2000)).toEqual(["d"]);
    expect(n.isNew("c", 1000 + NEW_FOR_MS - 1)).toBe(true);
    expect(n.isNew("c", 1000 + NEW_FOR_MS)).toBe(false);
    expect(n.isNew("a", 1000)).toBe(false);
  });
});

describe("notifications", () => {
  const a = byId.get("1000000000000000001")!;
  const visitor = byId.get("1000000000000000003")!;
  const on = { ...DEFAULT_PREFS, on: true, skills: [SMITHING] };
  const who: Ability = { entityId: "7009", levels: new Map([[SMITHING, 40]]), tools: new Map([[HAMMER, 4]]) };

  it("notifies only for picked professions, members, what one can help with, and enough XP", () => {
    expect(shouldNotify(a, on, who)).toBe(true);
    expect(shouldNotify(a, { ...on, on: false }, who)).toBe(false);
    expect(shouldNotify(a, { ...on, skills: [] }, who)).toBe(false);
    expect(shouldNotify(visitor, on, who)).toBe(false);
    expect(shouldNotify(visitor, { ...on, membersOnly: false }, who)).toBe(true);
    expect(shouldNotify(a, on, { ...who, levels: new Map([[SMITHING, 20]]) })).toBe(false);
    expect(shouldNotify(a, on, null)).toBe(true);
    expect(shouldNotify(a, { ...on, minXp: 50_000 }, who)).toBe(false);
  });

  it("puts the gist in the title", () => {
    expect(notificationText(a)).toEqual({
      title: "Smithing · 22k XP · Emarium Ingot",
      body: "×100 at Ornate Smithing Station · Ada",
    });
  });
});
