import { CornerDownLeft, Plus, Tag } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStore } from "../lib/store";
import { CategoryDot, CategoryMenuList } from "./CategoryPicker";
import { Popover } from "./Popover";

interface Props {
  placeholder: string;
  onSubmit: (title: string, categoryId: number | null) => Promise<unknown> | void;
  /** reagiert auf ⌘N */
  autoFocusSignal?: boolean;
}

/** Schnelleingabe: Titel tippen, Enter – fertig. Optional mit Kategorie. */
export function AddTaskInput({ placeholder, onSubmit, autoFocusSignal = true }: Props) {
  const [value, setValue] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const tagBtn = useRef<HTMLButtonElement>(null);
  const categories = useStore((s) => s.categories);
  const focusSignal = useStore((s) => s.focusNewTask);
  const category = categories.find((c) => c.id === categoryId);

  useEffect(() => {
    if (autoFocusSignal && focusSignal) input.current?.focus();
  }, [focusSignal, autoFocusSignal]);
  useEffect(() => {
    if (categoryId !== null && !category) setCategoryId(null);
  }, [category, categoryId]);

  const submit = async () => {
    const v = value.trim();
    if (!v) return;
    setValue("");
    await onSubmit(v, categoryId);
    input.current?.focus();
  };

  return (
    <div className="group/add mb-4 flex h-11 items-center gap-2.5 rounded-xl border border-line bg-surface/70 pl-3.5 pr-1.5 transition-[border-color,background-color,box-shadow] focus-within:border-accent/45 focus-within:bg-surface focus-within:shadow-[0_0_0_3px_var(--accent-softer)] hover:bg-surface">
      <Plus size={18} className="shrink-0 text-ink-3 transition-colors group-focus-within/add:text-accent" />
      <input
        ref={input}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) submit();
          if (e.key === "Escape") {
            setValue("");
            input.current?.blur();
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
      />
      {value.trim() && (
        <span className="hidden items-center gap-1 text-[11px] text-ink-3 sm:inline-flex">
          <CornerDownLeft size={12} /> Enter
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
  );
}
