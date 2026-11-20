import { Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { unskipTask } from "../lib/actions";
import { api } from "../lib/api";
import { SKIP_REASONS } from "../lib/skip";
import { attempt, useSaveOnLeave, useTextSaver } from "../lib/store";
import type { SkipReason, Task } from "../lib/types";
import { formatWorked, liveSeconds, parseWorked, useNow, workedInput } from "../lib/work";
import { CategoryChips } from "./CategoryPicker";
import { EffortFields } from "./Effort";
import { SubtaskList } from "./SubtaskList";

/** Aufgeklappte Aufgabe: Notizen, Unteraufgaben, Zeit, Aufwand, Kategorie. */
export function TaskDetails({ task }: { task: Task }) {
  return (
    <div className="space-y-4 border-t border-line px-4 pb-4 pt-3.5 pl-[46px]">
      {task.skipped && <SkipReasonField task={task} />}
      <NotesField
        value={task.notes}
        onSave={(notes) => api.updateTaskNotes(task.id, notes)}
      />
      <section>
        <SectionLabel>Unteraufgaben</SectionLabel>
        <div className="-ml-6">
          <SubtaskList
            items={task.subtasks}
            onAdd={(title) => attempt(() => api.addSubtask(task.id, title))}
            onRename={(id, title) => attempt(() => api.updateSubtaskTitle(id, title))}
            onToggle={(id, done) => attempt(() => api.setSubtaskDone(id, done))}
            onDelete={(id) => attempt(() => api.deleteSubtask(id))}
            onReorder={(ids) => attempt(() => api.reorderSubtasks(task.id, ids))}
          />
        </div>
      </section>
      {(task.workedSec > 0 || task.inProgress || !task.skipped) && <WorkTimeField task={task} />}
      <section>
        <SectionLabel>Aufwand & Kategorie</SectionLabel>
        <div className="space-y-2">
          <EffortFields
            difficulty={task.difficulty}
            durationMin={task.durationMin}
            onDifficulty={(v) => attempt(() => api.setTaskDifficulty(task.id, v))}
            onDuration={(v) => attempt(() => api.setTaskDuration(task.id, v))}
          />
          <CategoryRow value={task.categoryId} onChange={(id) => attempt(() => api.setTaskCategory(task.id, id))} />
        </div>
      </section>
    </div>
  );
}

/** Grund einer übersprungenen Aufgabe – jederzeit änderbar, nie Pflicht. */
function SkipReasonField({ task }: { task: Task }) {
  const set = (r: SkipReason | null) => attempt(() => api.setSkipReason(task.id, r));
  return (
    <section>
      <SectionLabel>Übersprungen – Grund (freiwillig)</SectionLabel>
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Grund fürs Überspringen">
        {SKIP_REASONS.map((r) => {
          const active = task.skipReason === r.key;
          return (
            <button
              key={r.key}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => set(active ? null : r.key)}
              className={`h-7 rounded-full border px-3 text-[12px] font-medium transition-colors ${
                active ? "border-transparent bg-accent-soft text-accent-text" : "border-line-strong text-ink-2 hover:bg-surface-2 hover:text-ink"
              }`}
            >
              {r.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => unskipTask(task)}
          className="ml-1 inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink"
        >
          <Undo2 size={13} /> Wieder öffnen
        </button>
      </div>
    </section>
  );
}

/** Kategorie als dritte Zeile unter Schwierigkeit und Dauer */
export function CategoryRow({ value, onChange }: { value: number | null; onChange: (id: number | null) => void }) {
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
      <span className="w-[86px] shrink-0 pt-1 text-[12px] text-ink-2">Kategorie</span>
      <div className="min-w-0 flex-1">
        <CategoryChips value={value} onChange={onChange} />
      </div>
    </div>
  );
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-3">{children}</div>;
}

/** Notizfeld – speichert automatisch während des Tippens. */
export function NotesField({ value, onSave }: { value: string; onSave: (v: string) => Promise<unknown> }) {
  const [text, setText] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(value);
  // zuletzt getippter Text – beim Entfernen des Feldes ist es selbst nicht mehr lesbar
  const typed = useRef(value);
  const save = useTextSaver(onSave);
  useEffect(() => {
    if (document.activeElement !== ref.current) {
      setText(value);
      latest.current = value;
      typed.current = value;
    }
  }, [value]);
  /** beim Tippen still speichern, beim Verlassen (`final`) mit Aktualisierung aller Ansichten */
  const flush = (final: boolean) => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const changed = typed.current !== latest.current ? typed.current : null;
    if (changed !== null) latest.current = changed;
    save(changed, final);
  };
  // Beim Zuklappen nichts verlieren
  useEffect(() => () => flush(true), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <textarea
      ref={ref}
      value={text}
      rows={1}
      placeholder="Notizen hinzufügen …"
      aria-label="Notizen"
      onChange={(e) => {
        setText(e.target.value);
        typed.current = e.target.value;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => flush(false), 600);
      }}
      onBlur={() => flush(true)}
      onKeyDown={(e) => {
        if (!e.metaKey) e.stopPropagation(); // ⌘-Kürzel (Ansicht wechseln, ⌘N) gelten auch beim Tippen
        if (e.key === "Escape") ref.current?.blur();
      }}
      className="block max-h-[40vh] min-h-[22px] w-full resize-none bg-transparent text-[13px] leading-relaxed text-ink-2 outline-none placeholder:text-ink-3"
    />
  );
}

/** Gearbeitete Zeit in den Details – Doppelklick auf die Zeit zum Nachtragen oder Korrigieren. */
function WorkTimeField({ task }: { task: Task }) {
  const now = useNow(task.runningSince !== null);
  const sec = liveSeconds(task, now);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const est = task.durationMin ? task.durationMin * 60 : null;
  // gespeichert wird nur, was geändert wurde (unverändert bestätigt würde aus
  // Rundung sonst eine Korrektur entstehen); Esc bricht sicher ab
  const leave = useSaveOnLeave(() => {
    const s = parseWorked(value);
    if (s !== null) attempt(() => api.setWorkedTime(task.id, s));
  });
  const startEdit = () => {
    setValue(sec > 0 ? workedInput(sec) : "");
    setEditing(true);
  };
  return (
    <section>
      <SectionLabel>Gearbeitete Zeit</SectionLabel>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
        {editing ? (
          <input
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              leave.changed();
            }}
            onBlur={() => {
              setEditing(false);
              leave.commit();
            }}
            onKeyDown={(e) => {
              if (!e.metaKey) e.stopPropagation(); // ⌘-Kürzel (Ansicht wechseln, ⌘N) gelten auch beim Tippen
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                leave.cancel();
                setEditing(false);
              }
            }}
            aria-label="Gearbeitete Minuten"
            placeholder="z. B. 90 oder 1:30"
            className="tabular h-7 w-[150px] rounded-lg border border-line-strong bg-surface-2 px-2 text-[13px] outline-none focus:border-accent"
          />
        ) : (
          <span
            role="button"
            tabIndex={0}
            data-testid="worked-total"
            title={sec > 0 ? "Doppelklick zum Bearbeiten" : "Doppelklick zum Nachtragen"}
            aria-label={`Gearbeitete Zeit: ${sec > 0 ? formatWorked(sec) : "noch nichts gemessen"} – Enter zum Bearbeiten`}
            onDoubleClick={startEdit}
            onKeyDown={(e) => {
              if (!e.metaKey) e.stopPropagation(); // ⌘-Kürzel (Ansicht wechseln, ⌘N) gelten auch beim Tippen
              if (e.key === "Enter") startEdit();
            }}
            className="tabular -mx-1.5 inline-flex h-7 cursor-text select-none items-center rounded-md px-1.5 font-medium text-ink transition-colors hover:bg-surface-2"
          >
            {sec > 0 ? (
              formatWorked(sec)
            ) : (
              <span className="font-normal text-ink-3">Noch nichts gemessen · Doppelklick zum Nachtragen</span>
            )}
          </span>
        )}
        {est && sec > 0 && !editing && (
          <span className="tabular text-ink-3">
            geschätzt {formatWorked(est)} · {Math.round((sec / est) * 100)} %
          </span>
        )}
        {editing && <span className="text-[12px] text-ink-3">Minuten oder Std:Min · Enter speichert · Esc bricht ab</span>}
      </div>
    </section>
  );
}
