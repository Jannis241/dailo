import { ArrowRight, CalendarDays, Check, ChevronDown, ChevronLeft, CopyPlus, SkipForward, Sun, Trash, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRef, useState } from "react";
import { completeMany, deleteMany, sendMany, skipTasks } from "../lib/actions";
import { addDays } from "../lib/dates";
import { canSkip } from "../lib/skip";
import { useStore } from "../lib/store";
import { DestinationPicker } from "./DestinationPicker";
import { MenuItem, Popover } from "./Popover";

/**
 * Leiste für die Mehrfachauswahl (⌘-/⇧-Klick auf Aufgaben): erscheint unten,
 * solange etwas ausgewählt ist. Esc oder ✕ hebt die Auswahl auf.
 */
export function SelectionBar() {
  const selection = useStore((s) => s.selection);
  const today = useStore((s) => s.today);
  const clear = useStore((s) => s.clearSelection);
  const items = Object.values(selection);
  const [menu, setMenu] = useState<"closed" | "main" | "date">("closed");
  const anchor = useRef<HTMLButtonElement>(null);

  const general = items.length > 0 && items.every((i) => i.task.date === null);
  const movable = items.filter((i) => i.task.kind !== "daily" && !i.task.skipped);
  const skippable = items.filter((i) => canSkip(i.task, today));
  const completable = items.filter((i) => !i.task.done);

  const run = (action: () => unknown) => {
    setMenu("closed");
    clear();
    action();
  };
  /** allgemeine Aufgaben werden eingeplant (Kopie), Tagesaufgaben verschoben – wie einzeln */
  const to = (date: string | null, keep = general) => run(() => sendMany(items, date, keep));
  const dates = new Set(items.map((i) => i.task.date));
  const current = dates.size === 1 ? [...dates][0] : undefined;
  const tomorrow = addDays(today, 1);

  return (
    <AnimatePresence>
      {items.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8, transition: { duration: 0.12 } }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          data-selection-bar
          role="toolbar"
          aria-label={`${items.length} Aufgaben ausgewählt`}
          className="fixed bottom-5 left-1/2 z-[65] flex -translate-x-1/2 items-center gap-1 rounded-xl bg-[#1f1e23] py-1.5 pl-4 pr-1.5 text-[13px] text-white shadow-pop dark:bg-[#2c2c33] dark:text-[#ececf0] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.09),0_16px_40px_-8px_rgb(0_0_0/0.7)]"
        >
          <span className="tabular mr-2 whitespace-nowrap font-medium">{items.length} ausgewählt</span>
          <BarButton disabled={!completable.length} onClick={() => run(() => completeMany(items))} icon={<Check size={14} />}>
            Abhaken
          </BarButton>
          {movable.length > 0 && (
            <BarButton refEl={anchor} onClick={() => setMenu((m) => (m === "closed" ? "main" : "closed"))} icon={<ArrowRight size={14} />}>
              {general ? "Einplanen" : "Verschieben"} <ChevronDown size={12} className="opacity-70" />
            </BarButton>
          )}
          {!general && (
            <BarButton disabled={!skippable.length} onClick={() => run(() => skipTasks(skippable.map((i) => i.task)))} icon={<SkipForward size={14} />}>
              Überspringen
            </BarButton>
          )}
          <BarButton onClick={() => run(() => deleteMany(items))} icon={<Trash size={14} />}>
            Löschen
          </BarButton>
          <button
            type="button"
            aria-label="Auswahl aufheben"
            title="Auswahl aufheben (Esc)"
            onClick={clear}
            className="ml-1 grid size-7 place-items-center rounded-md opacity-60 hover:bg-white/10 hover:opacity-100"
          >
            <X size={14} />
          </button>
          <Popover open={menu !== "closed"} onClose={() => setMenu("closed")} anchor={anchor} align="start" width={menu === "date" ? 264 : 220}>
            {menu === "main" && (
              <div>
                <MenuItem icon={<Sun size={15} />} onClick={() => to(today)} disabled={current === today}>
                  {general ? "Für heute" : "Auf heute"}
                </MenuItem>
                <MenuItem icon={<ArrowRight size={15} />} onClick={() => to(tomorrow)} disabled={current === tomorrow}>
                  {general ? "Für morgen" : "Auf morgen"}
                </MenuItem>
                {!general && (
                  <MenuItem icon={<CopyPlus size={15} />} onClick={() => to(tomorrow, true)} disabled={current === tomorrow}>
                    Auch morgen
                  </MenuItem>
                )}
                <MenuItem icon={<CalendarDays size={15} />} onClick={() => setMenu("date")}>
                  Woanders hin …
                </MenuItem>
              </div>
            )}
            {menu === "date" && (
              <div>
                <button
                  type="button"
                  onClick={() => setMenu("main")}
                  className="mb-1 flex w-full items-center gap-1 rounded-lg px-1.5 py-1.5 text-[12px] font-medium text-ink-2 hover:bg-surface-2"
                >
                  <ChevronLeft size={14} /> Woanders hin
                </button>
                <DestinationPicker today={today} current={current} defaultKeep={general} onPick={(d, keep) => to(d, keep)} />
              </div>
            )}
          </Popover>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function BarButton({
  children, icon, onClick, disabled, refEl,
}: { children: React.ReactNode; icon: React.ReactNode; onClick: () => void; disabled?: boolean; refEl?: React.Ref<HTMLButtonElement> }) {
  return (
    <button
      ref={refEl}
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 font-medium hover:bg-white/10 disabled:pointer-events-none disabled:opacity-35"
    >
      {icon}
      {children}
    </button>
  );
}
