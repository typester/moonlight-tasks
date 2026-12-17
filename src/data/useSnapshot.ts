import { useSyncExternalStore } from "react";
import { getStore, type Snapshot } from "./store";

export function useSnapshot(): Snapshot {
  const store = getStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
