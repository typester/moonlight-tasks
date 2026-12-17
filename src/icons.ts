// Item icons come straight from the game's public repository at a pinned commit (raw.githubusercontent.com, CORS *);
// this site keeps only the paths (src/generated/icons.json, built by scripts/build-icons.ts), never the pictures.

import { useSyncExternalStore } from "react";

interface IconIndex {
  ref: string;
  base: string;
  dirs: string[];
  icons: Record<string, string>;
}

let index: IconIndex | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function loadIcons(): Promise<void> {
  loading ??= import("./generated/icons.json").then((m) => {
    index = m.default as IconIndex;
    listeners.forEach((l) => l());
  });
  return loading;
}

/** The picture for an item's or cargo's icon_asset_name, or null when the index has none (or is not loaded yet). */
export function iconUrl(address: string): string | null {
  if (!index || !address) return null;
  const packed = index.icons[address];
  if (!packed) return null;
  const slash = packed.indexOf("/");
  const dir = index.dirs[Number(packed.slice(0, slash))];
  const path = `${index.base}${dir === "." ? "" : `${dir}/`}${packed.slice(slash + 1)}`;
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `https://raw.githubusercontent.com/clockworklabs/BitCraftPublic/${index.ref}/${encoded}`;
}

/** Re-renders once the index has loaded. */
export function useIconsLoaded(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      void loadIcons();
      return () => listeners.delete(l);
    },
    () => index !== null,
  );
}
