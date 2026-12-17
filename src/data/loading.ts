// When the first load is complete enough to show the list. Decided once: after it, the page never goes back to the
// skeleton, whatever comes (a new task, a resubscription, a reconnection).

export const LOAD_GIVE_UP_MS = 15_000;

export interface LoadState {
  /** The claim's first answer is in, at this time (null before). */
  firstAnswerAt: number | null;
  /** Every building type of the claim is known: station or not. */
  stationsKnown: boolean;
  /** The public crafts at the claim's stations. */
  publicIds: Iterable<string>;
  /** The crafts whose progress row is in. */
  progress: { has(id: string): boolean };
  /** No static row (recipe, item, name) is still being read; ids not found count as read. */
  descsSettled: boolean;
  now: number;
}

export function initialLoadDone(s: LoadState): boolean {
  if (s.firstAnswerAt === null) return false;
  if (s.now - s.firstAnswerAt >= LOAD_GIVE_UP_MS) return true;
  if (!s.stationsKnown || !s.descsSettled) return false;
  for (const id of s.publicIds) if (!s.progress.has(id)) return false;
  return true;
}
