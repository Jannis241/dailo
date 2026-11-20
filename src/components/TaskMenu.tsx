import { ArrowRight, CalendarDays, Check, ChevronLeft, CopyPlus, Ellipsis, MessageSquareText, SkipForward, Square, Sun, Trash, Undo2 } from "lucide-react";
import { Fragment, useRef, useState } from "react";
import { copyTask, deleteTask, moveTask, sendTo, skipTasks, stopWork, unskipTask } from "../lib/actions";
import { api } from "../lib/api";
import { addDays } from "../lib/dates";
import { SKIP_REASONS, canSkip, reasonLabel } from "../lib/skip";
import { attempt, useStore } from "../lib/store";
import type { Task } from "../lib/types";
import { DestinationPicker } from "./DestinationPicker";
import { MenuItem, MenuLabel, MenuSeparator, Popover } from "./Popover";
import type { TaskContext } from "./TaskItem";
import { canWork } from "./TaskWork";

type MenuPage = "main" | "dest" | "reason";

/** Menü einer Aufgabe – über „…“ oder Rechtsklick (`point`). */
export function TaskMenu({
  task, context, visible, open, point, onOpen, onClose,
}: {
  task: Task;
  context: TaskContext;
  visible: boolean;
  open: boolean;
  point: { x: number; y: number } | null;
  onOpen: () => void;
  onClose: () => void;
}) {
  const today = useStore((s) => s.today);
  const [page, setPage] = useState<MenuPage>("main");
  const anchor = useRef<HTMLButtonElement>(null);
  const close = () => {
    onClose();
    setTimeout(() => setPage("main"), 150);
  };
  const run = (action: () => unknown) => () => {
    close();
    action();
  };
  const tomorrow = addDays(today, 1);
  const isGeneral = context === "general";
  const isDaily = task.kind === "daily";
  const skippable = canSkip(task, today);
  const movable = !isDaily && !task.skipped;

  const groups = [
    task.skipped && (
      <Fragment key="skipped">
        <MenuLabel>Übersprungen</MenuLabel>
        <MenuItem icon={<Undo2 size={15} />} onClick={run(() => unskipTask(task))}>
          Wieder öffnen
        </MenuItem>
        <MenuItem icon={<MessageSquareText size={15} />} onClick={() => setPage("reason")} hint={reasonLabel(task.skipReason) ?? undefined}>
          Grund …
        </MenuItem>
      </Fragment>
    ),
    // Starten/Pausieren gibt es direkt in der Zeile (▶/⏸)
    task.inProgress && canWork(task) && (
      <MenuItem key="work" icon={<Square size={14} />} onClick={run(() => stopWork(task))}>
        Nicht mehr in Arbeit
      </MenuItem>
    ),
    movable &&
      (isGeneral ? (
        // allgemeine Aufgaben werden eingeplant: Kopie auf dem Tag, das Original bleibt
        <Fragment key="plan">
          <MenuItem icon={<Sun size={15} />} onClick={run(() => copyTask(task, today))}>
            Für heute
          </MenuItem>
          <MenuItem icon={<ArrowRight size={15} />} onClick={run(() => copyTask(task, tomorrow))}>
            Für morgen
          </MenuItem>
          <MenuItem icon={<CalendarDays size={15} />} onClick={() => setPage("dest")}>
            Woanders hin …
          </MenuItem>
        </Fragment>
      ) : (
        <Fragment key="move">
          {task.date !== today && (
            <MenuItem icon={<Sun size={15} />} onClick={run(() => moveTask(task, today))}>
              Auf heute
            </MenuItem>
          )}
          {task.date !== tomorrow && (
            <>
              <MenuItem icon={<ArrowRight size={15} />} onClick={run(() => moveTask(task, tomorrow))}>
                Auf morgen
              </MenuItem>
              <MenuItem icon={<CopyPlus size={15} />} onClick={run(() => copyTask(task, tomorrow))}>
                Auch morgen
              </MenuItem>
            </>
          )}
          <MenuItem icon={<CalendarDays size={15} />} onClick={() => setPage("dest")}>
            Woanders hin …
          </MenuItem>
        </Fragment>
      )),
    skippable && (
      <MenuItem key="skip" icon={<SkipForward size={15} />} onClick={run(() => skipTasks([task]))}>
        Überspringen
      </MenuItem>
    ),
    <MenuItem key="delete" danger icon={<Trash size={15} />} onClick={run(() => deleteTask(task))}>
      Löschen
    </MenuItem>,
  ].filter(Boolean);

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label="Aktionen"
        title="Aktionen (auch per Rechtsklick)"
        onClick={() => (open ? close() : onOpen())}
        className={`grid size-7 place-items-center rounded-lg text-ink-3 transition hover:bg-surface-2 hover:text-ink-2 focus-visible:opacity-100 ${
          visible || open ? "opacity-100" : "opacity-0 group-hover/row:opacity-100"
        }`}
      >
        <Ellipsis size={16} />
      </button>
      <Popover open={open} onClose={close} anchor={anchor} point={point} width={page === "dest" ? 264 : 220}>
        {page === "main" && (
          <div>
            {groups.map((group, i) => (
              <Fragment key={i}>
                {i > 0 && <MenuSeparator />}
                {group}
              </Fragment>
            ))}
          </div>
        )}
        {page === "dest" && (
          <div>
            <BackButton onClick={() => setPage("main")} label="Woanders hin" />
            <DestinationPicker
              today={today}
              current={task.date}
              defaultKeep={isGeneral}
              onPick={(date, keep) => {
                close();
                sendTo(task, date, keep);
              }}
            />
          </div>
        )}
        {page === "reason" && (
          <div>
            <BackButton onClick={() => setPage("main")} label="Grund fürs Überspringen" />
            {[...SKIP_REASONS, { key: null, label: "Ohne Grund" }].map((r) => (
              <MenuItem
                key={r.label}
                onClick={() => {
                  close();
                  attempt(() => api.setSkipReason(task.id, r.key));
                }}
                trailing={task.skipReason === r.key ? <Check size={14} className="text-accent" /> : undefined}
              >
                {r.label}
              </MenuItem>
            ))}
          </div>
        )}
      </Popover>
    </>
  );
}

function BackButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mb-1 flex w-full items-center gap-1 rounded-lg px-1.5 py-1.5 text-[12px] font-medium text-ink-2 hover:bg-surface-2"
    >
      <ChevronLeft size={14} /> {label}
    </button>
  );
}

