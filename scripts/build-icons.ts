// Builds src/generated/icons.json: where each item and cargo icon lives in the game's public repository. It holds
// paths only; the page loads the pictures from raw.githubusercontent.com at the recorded commit.
//
//   node scripts/build-icons.ts [ref]     (ref defaults to master; the file records the commit it resolved to)
//
// An icon's address is "Sprites/" + the icon_asset_name of item_desc or cargo_desc; the addressables groups map the
// address to a GUID, and the GUID's .meta file gives the path.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const REPO = "https://github.com/clockworklabs/BitCraftPublic.git";
const root = path.resolve(import.meta.dirname, "..");
const clone = path.join(root, ".cache", "BitCraftPublic");
const out = path.join(root, "src", "generated", "icons.json");
const ref = process.argv[2] ?? "master";
const SPRITES = "Assets/_Project/StaticAssets/_AddressedAssets/Sprites";
const SPARSE = ["/Assets/AddressableAssetsData/AssetGroups/*.asset", `/${SPRITES}/**/*.png.meta`];

function git(...args: string[]): string {
  return execFileSync("git", args, { cwd: clone, encoding: "utf8", maxBuffer: 1 << 28 });
}

function syncClone(): string {
  if (!fs.existsSync(path.join(clone, ".git"))) {
    fs.mkdirSync(path.dirname(clone), { recursive: true });
    execFileSync("git", ["clone", "--depth", "1", "--filter=blob:none", "--no-checkout", REPO, clone], { stdio: "inherit" });
  } else {
    git("fetch", "--depth", "1", "--filter=blob:none", "origin", ref);
  }
  git("sparse-checkout", "set", "--no-cone", ...SPARSE);
  git("checkout", "--detach", ref === "master" ? "origin/master" : ref);
  return git("rev-parse", "HEAD").trim();
}

function walk(dir: string, visit: (file: string) => void) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, visit);
    else visit(full);
  }
}

function main() {
  const commit = syncClone();
  const pathOf = new Map<string, string>();
  walk(path.join(clone, SPRITES), (file) => {
    if (!file.endsWith(".png.meta")) return;
    const m = /guid: ([0-9a-f]{32})/.exec(fs.readFileSync(file, "utf8").slice(0, 300));
    if (m) pathOf.set(m[1], path.relative(path.join(clone, SPRITES), file).slice(0, -".meta".length));
  });

  const groups = path.join(clone, "Assets", "AddressableAssetsData", "AssetGroups");
  const icons: Record<string, string> = {};
  const dirs: string[] = [];
  const dirIndex = new Map<string, number>();
  for (const group of fs.readdirSync(groups)) {
    if (!group.endsWith(".asset")) continue;
    const text = fs.readFileSync(path.join(groups, group), "utf8");
    for (const m of text.matchAll(/- m_GUID: ([0-9a-f]{32})\n\s+m_Address: (.+)\n/g)) {
      const address = m[2].trim();
      if (!address.startsWith("Sprites/")) continue;
      const file = pathOf.get(m[1]);
      if (!file) continue;
      const dir = path.posix.dirname(file);
      let i = dirIndex.get(dir);
      if (i === undefined) {
        i = dirs.length;
        dirs.push(dir);
        dirIndex.set(dir, i);
      }
      icons[address.slice("Sprites/".length)] = `${i}/${path.posix.basename(file)}`;
    }
  }

  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify({ ref: commit, base: `${SPRITES}/`, dirs, icons })}\n`);
  console.log(`${Object.keys(icons).length} icons in ${dirs.length} folders at ${commit} -> ${path.relative(root, out)}`);
}

main();
