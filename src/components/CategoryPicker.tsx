import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { api } from "../lib/api";
import { COLOR_KEYS, categoryColor } from "../lib/colors";
import { attempt, useStore } from "../lib/store";
import type { Category } from "../lib/types";

/** Neue Kategorie direkt aus der Auswahl – mit der nächsten noch freien Farbe. */
async function createCategory(name: string): Promise<Category | null> {
  const used = new Set(useStore.getState().categories.map((c) => c.color));
  const color = COLOR_KEYS.find((k) => !used.has(k)) ?? COLOR_KEYS[used.size % COLOR_KEYS.length];
  let created: Category | null = null;
  const ok = await attempt(async () => {
    created = await api.createCategory(name, color);
  });
  return ok ? created : null;
}

/** „+ Neu“: wird zum Eingabefeld, Enter legt die Kategorie an und wählt sie. */
function NewCategory({ onCreated, variant }: { onCreated: (id: number) => void; variant: "chip" | "menu" }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const submit = async () => {
    const n = name.trim();
    if (!n) return setEditing(false);
    const c = await createCategory(n);
    if (c) {
      setName("");
      setEditing(false);
      onCreated(c.id);
    }
  };
  if (!editing)
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className={
          variant === "chip"
            ? "inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-line-strong px-2.5 text-[12px] text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink-2"
            : "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] text-ink-2 hover:bg-surface-2"
        }
      >
        <Plus size={variant === "chip" ? 12 : 13} /> {variant === "chip" ? "Neu" : "Neue Kategorie"}
      </button>
    );
  return (
    <input
      autoFocus
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => !name.trim() && setEditing(false)}
      onKeyDown={(e) => {
        if (!e.metaKey) e.stopPropagation(); // ⌘-Kürzel gelten auch beim Tippen
        if (e.key === "Enter") submit();
        if (e.key === "Escape") {
          setName("");
          setEditing(false);
        }
      }}
      placeholder="Name, dann Enter"
      aria-label="Name der neuen Kategorie"
      className={
        variant === "chip"
          ? "h-7 w-[140px] rounded-full border border-accent/45 bg-surface px-2.5 text-[12px] outline-none"
          : "h-8 w-full rounded-lg border border-accent/45 bg-surface px-2.5 text-[13px] outline-none"
      }
    />
  );
}

export function CategoryDot({ color, size = 8 }: { color?: string; size?: number }) {
  return <span className="inline-block shrink-0 rounded-full" style={{ width: size, height: size, background: categoryColor(color) }} />;
}

/** Kleines Label: farbiger Punkt + Name, sehr zurückhaltend. */
export function CategoryLabel({ category }: { category: Category }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] text-ink-2">
      <CategoryDot color={category.color} size={7} />
      <span className="truncate">{category.name}</span>
    </span>
  );
}

/** Kategorie-Auswahl als Chips (im aufgeklappten Bereich). */
export function CategoryChips({ value, onChange }: { value: number | null; onChange: (id: number | null) => void }) {
  const categories = useStore((s) => s.categories);
  return (
    <div className="flex flex-wrap gap-1.5">
      <Chip active={value === null} onClick={() => onChange(null)}>
        Keine
      </Chip>
      {categories.map((c) => (
        <Chip key={c.id} active={value === c.id} onClick={() => onChange(c.id)} color={c.color}>
          {c.name}
        </Chip>
      ))}
      <NewCategory variant="chip" onCreated={onChange} />
    </div>
  );
}

function Chip({ active, onClick, color, children }: { active: boolean; onClick: () => void; color?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] transition-colors ${
        active ? "border-transparent bg-accent-soft font-medium text-ink" : "border-line text-ink-2 hover:bg-surface-2 hover:text-ink"
      }`}
      style={active && color ? { background: `color-mix(in srgb, ${categoryColor(color)} 16%, transparent)` } : undefined}
    >
      {color && <CategoryDot color={color} size={7} />}
      {children}
    </button>
  );
}

/** Liste für Popover-Menüs. */
export function CategoryMenuList({ value, onChange }: { value: number | null; onChange: (id: number | null) => void }) {
  const categories = useStore((s) => s.categories);
  const row = (id: number | null, label: string, color?: string) => (
    <button
      key={id ?? "none"}
      type="button"
      onClick={() => onChange(id)}
      className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-left text-[13px] hover:bg-surface-2"
    >
      {color ? <CategoryDot color={color} /> : <span className="inline-block size-2 rounded-full border border-ink-3" />}
      <span className="flex-1 truncate">{label}</span>
      {value === id && <Check size={14} className="text-accent" />}
    </button>
  );
  return (
    <div>
      {row(null, "Keine Kategorie")}
      {categories.map((c) => row(c.id, c.name, c.color))}
      <div className="mt-1 border-t border-line pt-1">
        <NewCategory variant="menu" onCreated={onChange} />
      </div>
    </div>
  );
}
