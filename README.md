# Open tasks

The open tasks at Moonlight Harbor's stations, live: who started each one, whether they are a member of the claim,
and which ones you can help with. A small page for a claim in BitCraft Online.

Open it at https://moonlight-tasks.pages.dev.

Not affiliated with or endorsed by Clockwork Labs.

## Use it

- The list shows every public craft at the claim's stations that still needs work, with its progress, the level and
  tool it asks for, and the XP left in it. Finished crafts waiting for their owner are left out.
- **Members** shows the tasks of claim members with storage access; **Everyone** shows all of them, the others
  dimmed and marked "Not a member" or "No storage access".
- Type your character's name: each requirement turns green or red against your skills and toolbelt, and **Only what I
  can help** keeps just the tasks you can work on. The name stays in your browser.
- The bell sends a notification for each new task in the professions you pick, while the page is open (on a phone,
  only while the browser is in front).
- **Details** adds a line to each task: who is on it now, the others marked as owners are, the time left at their
  pace, and how much of the whole task each person did. It counts only while it is on and the page is open, in a
  background tab too. The counts stay in your browser, and work the page didn't see shows as not tracked. A task's
  name opens its page on bitjita, which has everyone's share from the start.

## How it works

The page reads the game's public tables straight from the community relays (relay.bitcraftsync.app, then
relay.bitjita.com) over WebSocket, so it needs no server of its own. Item icons load at runtime from Clockwork Labs'
public repository, [clockworklabs/BitCraftPublic](https://github.com/clockworklabs/BitCraftPublic), at a pinned
commit; this repository holds no game files, only the icons' paths (`src/generated/icons.json`).

## Run it

```sh
npm install
npm run dev
```

`npm test` runs the unit tests; `npm run build` builds `dist/` and fails if any game file ended up in it. After a game
update adds items, rebuild the icon index (it clones the repository's metadata into `.cache/`):

```sh
npm run icons
```

## Credits

Item icons from BitCraft by Clockwork Labs, under the BitCraft Community License. Game data through the community
relays bitcraftsync and bitjita.
