import { CornerDownLeft, History, Plus, Tag } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "../lib/api";
import { formatRelativeInline } from "../lib/dates";
import { matchPresets, presetCategory } from "../lib/presets";
import { useStore } from "../lib/store";
import type { TaskPreset } from "../lib/types";
import { CategoryDot, CategoryLabel, CategoryMenuList } from "./CategoryPicker";
import { EffortMeta } from "./Effort";
import { Popover } from "./Popover";

/** Von einer früheren gleichnamigen Aufgabe übernommene Werte. */
export interface TaskEffort {
  difficulty: number | null;
  durationMin: number | null;
}

interface Props {
  placeholder: string;
  onSubmit: (title: string, categoryId: number | null, effort?: TaskEffort) => Promise<unknown> | void;
  /** reagiert auf ⌘N */
  autoFocusSignal?: boolean;
  /**
   * Beim Tippen frühere Aufgaben mit gleichem Namen vorschlagen – deren
   * Dauer, Kategorie und Schwierigkeit lassen sich so übernehmen.
   */
  suggest?: boolean;
}

/** Schnelleingabe: Titel tippen, Enter – fertig. Optional mit Kategorie. */
export function AddTaskInput({ placeholder, onSubmit, autoFocusSignal = true, suggest = false }: Props) {
  const [value, setValue] = useState("");
  const categoryId = useStore((s) => s.newTaskCategory);
  const setCategoryId = useStore((s) => s.setNewTaskCategory);
  const [pickOpen, setPickOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const tagBtn = useRef<HTMLButtonElement>(null);
  const categories = useStore((s) => s.categories);
  const focusSignal = useStore((s) => s.focusNewTask);
  const category = categories.find((c) => c.id === categoryId);

  // Vorschläge: beim Fokussieren geladen, beim Tippen lokal gefiltert
  const [presets, setPresets] = useState<TaskPreset[]>([]);
  const [listOpen, setListOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const matches = suggest && listOpen ? matchPresets(presets, value) : [];
  const selected = active < matches.length ? active : -1;
  const loadPresets = () => {
    if (suggest) api.taskPresets().then(setPresets).catch(() => {});
  };

  useEffect(() => {
    if (autoFocusSignal && focusSignal) input.current?.focus();
  }, [focusSignal, autoFocusSignal]);
  useEffect(() => {
    if (categoryId !== null && !category) setCategoryId(null);
  }, [category, categoryId, setCategoryId]);

  const create = async (title: string, cat: number | null, effort?: TaskEffort) => {
    const typed = value;
    setValue("");
    setListOpen(false);
    setActive(-1);
    const ok = await onSubmit(title, cat, effort);
    // hat das Speichern nicht geklappt, ist der getippte Text wieder da
    if (ok === false) setValue((v) => v || typed);
    input.current?.focus();
    loadPresets();
  };
  const submit = () => {
    const v = value.trim();
    if (v) create(v, categoryId);
  };
  const applyPreset = (p: TaskPreset) =>
    create(p.title, presetCategory(p, categoryId), { difficulty: p.difficulty, durationMin: p.durationMin });

  return (
    <div className="relative mb-4">
      <div className="group/add flex h-11 items-center gap-2.5 rounded-xl border border-line bg-surface/70 pl-3.5 pr-1.5 transition-[border-color,background-color,box-shadow] focus-within:border-accent/45 focus-within:bg-surface focus-within:shadow-[0_0_0_3px_var(--accent-softer)] hover:bg-surface">
        <Plus size={18} className="shrink-0 text-ink-3 transition-colors group-focus-within/add:text-accent" />
        <input
          ref={input}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setListOpen(true);
            setActive(-1);
          }}
          onFocus={loadPresets}
          onBlur={() => setListOpen(false)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if ((e.key === "ArrowDown" || e.key === "ArrowUp") && matches.length) {
              e.preventDefault();
              const n = matches.length;
              setActive(e.key === "ArrowDown" ? (selected + 1) % n : selected <= 0 ? n - 1 : selected - 1);
              return;
            }
            if (e.key === "Enter") {
              if (selected >= 0) applyPreset(matches[selected]);
              else submit();
            }
            if (e.key === "Escape") {
              // erst die Vorschläge schließen, beim zweiten Mal das Feld leeren
              if (matches.length) {
                setListOpen(false);
                setActive(-1);
                return;
              }
              setValue("");
              input.current?.blur();
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          role={suggest ? "combobox" : undefined}
          aria-autocomplete={suggest ? "list" : undefined}
          aria-expanded={suggest ? matches.length > 0 : undefined}
          aria-controls={suggest ? listId : undefined}
          aria-activedescendant={selected >= 0 ? `${listId}-${selected}` : undefined}
          className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
        />
        {value.trim() && (
          <span className="hidden items-center gap-1 text-[11px] text-ink-3 sm:inline-flex">
            <CornerDownLeft size={12} /> {selected >= 0 ? "Übernehmen" : "Enter"}
          </span>
        )}
        <button
          ref={tagBtn}
          type="button"
          onClick={() => setPickOpen((o) => !o)}
          aria-label="Kategorie für neue Aufgabe"
          title="Kategorie für neue Aufgaben"
          className={`inline-flex h-8 max-w-[160px] items-center gap-1.5 rounded-lg px-2 text-[12px] transition-colors hover:bg-surface-2 ${
            category ? "text-ink-2" : "text-ink-3"
          }`}
        >
          {category ? (
            <>
              <CategoryDot color={category.color} />
              <span className="truncate">{category.name}</span>
            </>
          ) : (
            <Tag size={15} />
          )}
        </button>
        <Popover open={pickOpen} onClose={() => setPickOpen(false)} anchor={tagBtn} width={220}>
          <CategoryMenuList
            value={categoryId}
            onChange={(id) => {
              setCategoryId(id);
              setPickOpen(false);
              input.current?.focus();
            }}
          />
        </Popover>
      </div>

      <AnimatePresence>
        {matches.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
            transition={{ duration: 0.14, ease: "easeOut" }}
            className="absolute inset-x-0 top-[calc(100%+6px)] z-30 rounded-xl border border-line-strong bg-surface p-1 shadow-pop"
            data-testid="task-suggestions"
          >
            <div className="flex items-center gap-1.5 px-2.5 pb-1 pt-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-3">
              <History size={12} /> Wie früher übernehmen
            </div>
            <ul id={listId} role="listbox" aria-label="Frühere Aufgaben mit diesem Namen">
              {matches.map((p, i) => (
                <SuggestionRow
                  key={p.title}
                  id={`${listId}-${i}`}
                  preset={p}
                  selected={i === selected}
                  onHover={() => setActive(i)}
                  onPick={() => applyPreset(p)}
                />
              ))}
            </ul>
            <div className="px-2.5 pb-1 pt-1 text-[11px] text-ink-3">↑↓ wählen · Enter übernehmen · Esc schließen</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SuggestionRow({
  id, preset, selected, onHover, onPick,
}: { id: string; preset: TaskPreset; selected: boolean; onHover: () => void; onPick: () => void }) {
  const today = useStore((s) => s.today);
  const categories = useStore((s) => s.categories);
  const category = categories.find((c) => c.id === preset.categoryId);
  return (
    <li
      id={id}
      role="option"
      aria-selected={selected}
      data-preset-title={preset.title}
      // Fokus im Eingabefeld behalten, damit der Klick zählt
      onMouseDown={(e) => e.preventDefault()}
      onMouseMove={onHover}
      onClick={onPick}
      className={`flex cursor-default items-center gap-3 rounded-lg px-2.5 py-[7px] text-[13px] ${selected ? "bg-accent-soft" : "hover:bg-surface-2"}`}
    >
      <span className="min-w-0 flex-1 truncate font-medium text-ink">{preset.title}</span>
      <span className="flex shrink-0 items-center gap-3 text-[12px] text-ink-3">
        {category && <CategoryLabel category={category} />}
        <EffortMeta difficulty={preset.difficulty} durationMin={preset.durationMin} />
        {preset.date && (
          <span className="hidden md:inline" title={`${preset.uses}× angelegt`}>
            zuletzt {formatRelativeInline(preset.date, today)}
          </span>
        )}
      </span>
    </li>
  );
}
