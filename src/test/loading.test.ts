import { describe, expect, it } from "vitest";
import { initialLoadDone, LOAD_GIVE_UP_MS, type LoadState } from "@/data/loading";

const base: LoadState = {
  firstAnswerAt: 1000,
  stationsKnown: true,
  publicIds: ["a", "b"],
  progress: new Set(["a", "b"]),
  descsSettled: true,
  now: 2000,
};

describe("initialLoadDone", () => {
  it("waits for the first answer, the stations, every progress row and the static rows", () => {
    expect(initialLoadDone(base)).toBe(true);
    expect(initialLoadDone({ ...base, firstAnswerAt: null })).toBe(false);
    expect(initialLoadDone({ ...base, stationsKnown: false })).toBe(false);
    expect(initialLoadDone({ ...base, progress: new Set(["a"]) })).toBe(false);
    expect(initialLoadDone({ ...base, descsSettled: false })).toBe(false);
  });

  it("is done with no public craft at all", () => {
    expect(initialLoadDone({ ...base, publicIds: [], progress: new Set() })).toBe(true);
  });

  it("gives up waiting 15 seconds after the first answer", () => {
    const stuck = { ...base, descsSettled: false };
    expect(initialLoadDone({ ...stuck, now: 1000 + LOAD_GIVE_UP_MS - 1 })).toBe(false);
    expect(initialLoadDone({ ...stuck, now: 1000 + LOAD_GIVE_UP_MS })).toBe(true);
    expect(initialLoadDone({ ...stuck, firstAnswerAt: null, now: 1_000_000 })).toBe(false);
  });
});
