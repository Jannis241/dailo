import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useEffect, useState, type ReactNode } from "react";
import { TaskRowPreview } from "./TaskItem";
import type { Task } from "../lib/types";

export const DAY_PREFIX = "day:";
/** Ablagefeld „Allgemein“ in der Tagesleiste */
export const GENERAL_TARGET = "general-target";

const isTarget = (id: unknown) => String(id).startsWith(DAY_PREFIX) || id === GENERAL_TARGET;

/** Ablagefelder (Tage, Allgemein) haben Vorrang, sobald der Mauszeiger über ihnen ist; sonst Sortierung. */
const collision: CollisionDetection = (args) => {
  const targets = pointerWithin(args).filter((c) => isTarget(c.id));
  if (targets.length) return targets;
  return closestCenter({
    ...args,
    droppableContainers: args.droppableContainers.filter((c) => !isTarget(c.id)),
  });
};

interface Props {
  children: ReactNode;
  /**
   * Aufgabe auf einem Tag (`date`) oder auf „Allgemein“ (`null`) abgelegt.
   * `copy`: kopieren statt verschieben – mit ⌥ beim Ziehen oder per `copyByDefault`.
   */
  onDrop?: (task: Task, date: string | null, copy: boolean) => void;
  /** Ablegen kopiert immer (allgemeine Aufgaben einplanen) */
  copyByDefault?: boolean;
}

/**
 * Drag-&-Drop-Bereich einer Ansicht. Listen sortieren sich selbst
 * (über `useDndMonitor`), Tagesfelder und „Allgemein“ nehmen Aufgaben an.
 * Wie im Finder: Mit gedrückter ⌥-Taste wird kopiert statt verschoben.
 */
export function DragBoard({ children, onDrop, copyByDefault = false }: Props) {
  const [active, setActive] = useState<Task | null>(null);
  const [alt, setAlt] = useState(false);
  const [overTarget, setOverTarget] = useState(false);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // ⌥ kann während des Ziehens gedrückt oder losgelassen werden
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => setAlt(e.altKey);
    const onMove = (e: PointerEvent) => setAlt(e.altKey);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("pointermove", onMove);
    };
  }, [active]);

  const onStart = (e: DragStartEvent) => {
    setActive((e.active.data.current?.task as Task) ?? null);
    setAlt(!!(e.activatorEvent as PointerEvent | undefined)?.altKey);
  };
  const onOver = (e: DragOverEvent) => setOverTarget(!!e.over && isTarget(e.over.id));
  const onEnd = (e: DragEndEvent) => {
    const copy = copyByDefault || alt;
    setActive(null);
    setOverTarget(false);
    const task = e.active.data.current?.task as Task | undefined;
    const over = e.over ? String(e.over.id) : "";
    if (!task) return;
    if (over.startsWith(DAY_PREFIX)) onDrop?.(task, over.slice(DAY_PREFIX.length), copy);
    else if (over === GENERAL_TARGET) onDrop?.(task, null, copy);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onStart}
      onDragOver={onOver}
      onDragEnd={onEnd}
      onDragCancel={() => {
        setActive(null);
        setOverTarget(false);
      }}
      accessibility={{
        screenReaderInstructions: { draggable: "Leertaste zum Aufnehmen, Pfeiltasten zum Bewegen, Leertaste zum Ablegen." },
      }}
    >
      {children}
      <DragOverlay dropAnimation={{ duration: 160, easing: "ease-out" }}>
        {active ? <TaskRowPreview task={active} copy={overTarget && (copyByDefault || alt)} /> : null}
      </DragOverlay>
    </DndContext>
  );
}
