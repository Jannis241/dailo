import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Checkbox } from "./Checkbox";
import { useSaveOnLeave } from "../lib/store";

export interface SubItem {
  id: number;
  title: string;
  done?: boolean;
}

interface Props {
  items: SubItem[];
  onAdd: (title: string) => void | Promise<unknown>;
  onRename: (id: number, title: string) => void;
  onDelete: (id: number) => void;
  onReorder: (ids: number[]) => void;
  /** fehlt bei Vorlagen (dort wird nichts abgehakt) */
  onToggle?: (id: number, done: boolean) => void;
  placeholder?: string;
}

export function SubtaskList({ items, onAdd, onRename, onDelete, onReorder, onToggle, placeholder = "Unteraufgabe hinzufügen" }: Props) {
  const [order, setOrder] = useState(items);
  useEffect(() => setOrder(items), [items]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const onEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = order.findIndex((s) => s.id === e.active.id);
    const to = order.findIndex((s) => s.id === e.over!.id);
    const next = arrayMove(order, from, to);
    setOrder(next);
    onReorder(next.map((s) => s.id));
  };

  return (
    <div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onEnd}>
        <SortableContext items={order.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <AnimatePresence initial={false}>
            {order.map((s) => (
              <SubtaskRow key={s.id} item={s} onRename={onRename} onDelete={onDelete} onToggle={onToggle} />
            ))}
          </AnimatePresence>
        </SortableContext>
      </DndContext>
      <AddSubtask onAdd={onAdd} placeholder={placeholder} />
    </div>
  );
}

function SubtaskRow({
  item, onRename, onDelete, onToggle,
}: { item: SubItem; onRename: Props["onRename"]; onDelete: Props["onDelete"]; onToggle?: Props["onToggle"] }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(item.title);
  useEffect(() => setValue(item.title), [item.title]);

  const leave = useSaveOnLeave(() => {
    const v = value.trim();
    if (v && v !== item.title) onRename(item.id, v);
    else setValue(item.title);
  });
  const commit = () => {
    setEditing(false);
    leave.commit();
  };

  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={isDragging ? "relative z-10" : ""}>
      <motion.div
        initial={{ opacity: 0, height: 0 }}
        animate={{ opacity: 1, height: "auto" }}
        exit={{ opacity: 0, height: 0 }}
        transition={{ duration: 0.16, ease: "easeOut" }}
        className="overflow-hidden"
      >
        <div className={`group/sub flex min-h-8 items-center gap-2 rounded-lg pr-1 ${isDragging ? "bg-surface-2 shadow-card" : "hover:bg-surface-2/70"}`}>
          <button
            ref={setActivatorNodeRef}
            type="button"
            aria-label="Unteraufgabe verschieben"
            className="grid h-7 w-4 shrink-0 cursor-grab place-items-center text-ink-3 opacity-0 transition-opacity group-hover/sub:opacity-100 active:cursor-grabbing"
            {...attributes}
            {...listeners}
          >
            <GripVertical size={13} />
          </button>
          {onToggle ? (
            <Checkbox size="sm" checked={!!item.done} onChange={(d) => onToggle(item.id, d)} label={`„${item.title}“ erledigt`} />
          ) : (
            <span className="mx-[5px] size-1.5 shrink-0 rounded-full bg-ink-3" />
          )}
          {editing ? (
            <input
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                leave.changed();
              }}
              onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === "Enter") commit();
                if (e.key === "Escape") {
                  e.stopPropagation();
                  leave.cancel();
                  setValue(item.title);
                  setEditing(false);
                }
              }}
              className="h-7 min-w-0 flex-1 bg-transparent text-[13px] outline-none"
            />
          ) : (
            // wie überall: Doppelklick (oder Enter) bearbeitet den Text
            <span
              role="button"
              tabIndex={0}
              data-subtask-title={item.title}
              onDoubleClick={() => setEditing(true)}
              onMouseDown={(e) => e.detail > 1 && e.preventDefault()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  setEditing(true);
                }
              }}
              className={`min-w-0 flex-1 cursor-default select-none truncate py-1 text-left text-[13px] transition-colors ${
                item.done ? "text-ink-3 line-through decoration-ink-3/60" : "text-ink"
              }`}
              title="Doppelklick zum Bearbeiten"
            >
              {item.title}
            </span>
          )}
          <button
            type="button"
            aria-label="Unteraufgabe löschen"
            onClick={() => onDelete(item.id)}
            className="grid size-6 shrink-0 place-items-center rounded-md text-ink-3 opacity-0 transition hover:bg-surface-3 hover:text-danger group-hover/sub:opacity-100 focus-visible:opacity-100"
          >
            <X size={13} />
          </button>
        </div>
      </motion.div>
    </div>
  );
}

function AddSubtask({ onAdd, placeholder }: { onAdd: Props["onAdd"]; placeholder: string }) {
  const [value, setValue] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const submit = async () => {
    const v = value.trim();
    if (!v) return;
    setValue("");
    await onAdd(v);
    ref.current?.focus();
  };
  return (
    <label className="flex min-h-8 items-center gap-2 rounded-lg pl-6 text-ink-3 focus-within:text-ink-2">
      <Plus size={15} className="mx-px shrink-0" />
      <input
        ref={ref}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          if (e.key === "Escape") {
            e.stopPropagation();
            setValue("");
            ref.current?.blur();
          }
        }}
        placeholder={placeholder}
        className="h-8 min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
      />
    </label>
  );
}
