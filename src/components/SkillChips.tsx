import { useEffect, useRef, type ReactNode } from "react";
import type { skillCounts } from "@/data/tasks";
import { updateSettings } from "@/settings";
import { skillColor } from "@/skillColors";
import { cn } from "@/lib/utils";

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "flex h-8 flex-none items-center gap-[7px] rounded-full border-[1.5px] px-[13px] text-[13px] font-extrabold transition-colors",
        on ? "border-primary bg-accent text-accent-foreground" : "border-border bg-card text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export function SkillChips({
  ready,
  total,
  chips,
  selected,
}: {
  ready: boolean;
  total: number;
  chips: ReturnType<typeof skillCounts>;
  selected: number | null;
}) {
  const row = useRef<HTMLDivElement>(null);

  // On phones the row scrolls sideways: mark the edges where more chips continue, for the fade.
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const mark = () => {
      el.toggleAttribute("data-more-left", el.scrollLeft > 1);
      el.toggleAttribute("data-more-right", el.scrollLeft < el.scrollWidth - el.clientWidth - 1);
    };
    mark();
    el.addEventListener("scroll", mark, { passive: true });
    const resized = new ResizeObserver(mark);
    resized.observe(el);
    const changed = new MutationObserver(mark);
    changed.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      el.removeEventListener("scroll", mark);
      resized.disconnect();
      changed.disconnect();
    };
  }, []);

  // Opened with a profession chosen that sits outside the row: bring it to the middle.
  useEffect(() => {
    const el = row.current;
    const chip = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!ready || !el || !chip) return;
    const r = el.getBoundingClientRect();
    const c = chip.getBoundingClientRect();
    if (c.left >= r.left && c.right <= r.right) return;
    el.scrollLeft += c.left + c.width / 2 - (r.left + r.width / 2);
  }, [ready]);

  return (
    <div
      ref={row}
      className="chip-row no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 pt-3.5 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0"
    >
      {!ready ? (
        [56, 104, 96, 88, 112].map((w, i) => (
          <span key={i} className="h-8 flex-none animate-pulse rounded-full border-[1.5px] border-border bg-card" style={{ width: w }} />
        ))
      ) : (
        <>
          <Chip on={selected === null} onClick={() => updateSettings({ skillId: null })}>
            All <span className="text-xs tabular-nums opacity-80">{total}</span>
          </Chip>
          {chips.map((c) => (
            <Chip
              key={c.skillId}
              on={selected === c.skillId}
              onClick={() => updateSettings({ skillId: selected === c.skillId ? null : c.skillId })}
            >
              <i className="size-2 rounded-full" style={{ background: skillColor(c.skill) }} />
              {c.skill} <span className="text-xs tabular-nums opacity-80">{c.count}</span>
            </Chip>
          ))}
        </>
      )}
    </div>
  );
}
