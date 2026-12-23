import { describe, expect, it } from "vitest";
import { effort, parseXp, percent, short } from "@/format";
import { levelOf, xpForLevel } from "@/levels";

describe("levels", () => {
  it("matches bitcraft/tools/game.py", () => {
    expect([2, 10, 50, 60, 80, 100, 110].map(xpForLevel)).toEqual([520, 7540, 957330, 2871080, 25698250, 229734400, 686845760]);
    expect(levelOf(957330)).toBe(50);
    expect(levelOf(957329)).toBe(49);
    expect(levelOf(0)).toBe(1);
  });
});

describe("numbers", () => {
  it("shows XP and effort short", () => {
    expect(short(1_630_000)).toBe("1.63M");
    expect(short(2_400_000)).toBe("2.4M");
    expect(short(494_496)).toBe("494k");
    expect(short(999_600)).toBe("1M");
    expect(short(812)).toBe("812");
    expect(effort(2_400_000)).toBe("2.40M");
    expect(effort(269_000)).toBe("269k");
  });

  it("rounds a percent down", () => {
    expect(percent(999, 1000)).toBe(99);
    expect(percent(29, 100)).toBe(29);
  });

  it("reads a least XP typed as 50k, 1.5M or digits", () => {
    expect(parseXp("50k")).toBe(50_000);
    expect(parseXp("1.5M")).toBe(1_500_000);
    expect(parseXp("50,000")).toBe(50_000);
    expect(parseXp("")).toBeNull();
    expect(parseXp("abc")).toBeNull();
  });
});
