import {
  DndContext,
  DragOverlay,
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
import { useEffect, useRef, useState, type ReactNode } from "react";
import { TaskRowPreview } from "./TaskItem";
import type { Task } from "../lib/types";

export const DAY_PREFIX = "day:";
/** ganzer Tagesabschnitt in der Wochenliste (Aufgabe eines anderen Tages hineinziehen = dorthin verschieben) */
export const DAY_SECTION_PREFIX = "section:";
/** Ablagefeld „Allgemein“ in der Tagesleiste */
export const GENERAL_TARGET = "general-target";

const isTarget = (id: unknown) =>
  String(id).startsWith(DAY_PREFIX) || String(id).startsWith(DAY_SECTION_PREFIX) || id === GENERAL_TARGET;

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
  // per Tastatur: ⌥↑/↓ ändert die Reihenfolge, ⌘→ verschiebt auf morgen (siehe TaskItem)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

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

  // über einem Ablagefeld (Tag, Allgemein) nicht automatisch scrollen – sonst rutscht
  // die Tagesleiste unter dem Mauszeiger weg
  const overTargetRef = useRef(false);
  const onStart = (e: DragStartEvent) => {
    overTargetRef.current = false;
    setActive((e.active.data.current?.task as Task) ?? null);
    setAlt(!!(e.activatorEvent as PointerEvent | undefined)?.altKey);
  };
  const onOver = (e: DragOverEvent) => {
    overTargetRef.current = !!e.over && isTarget(e.over.id);
    setOverTarget(overTargetRef.current);
  };
  const onEnd = (e: DragEndEvent) => {
    const copy = copyByDefault || alt;
    setActive(null);
    setOverTarget(false);
    const task = e.active.data.current?.task as Task | undefined;
    const over = e.over ? String(e.over.id) : "";
    if (!task) return;
    if (over.startsWith(DAY_PREFIX)) onDrop?.(task, over.slice(DAY_PREFIX.length), copy);
    else if (over.startsWith(DAY_SECTION_PREFIX)) onDrop?.(task, over.slice(DAY_SECTION_PREFIX.length), copy);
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
      // automatisch scrollen nur ganz am Rand und nie über einem Ablagefeld
      autoScroll={{ threshold: { x: 0, y: 0.08 }, canScroll: () => !overTargetRef.current }}
      accessibility={{
        screenReaderInstructions: { draggable: "Mit der Maus ziehen. Per Tastatur: Wahltaste und Pfeil hoch oder runter ändert die Reihenfolge." },
      }}
    >
      {children}
      <DragOverlay dropAnimation={{ duration: 160, easing: "ease-out" }}>
        {active ? <TaskRowPreview task={active} copy={overTarget && (copyByDefault || alt)} /> : null}
      </DragOverlay>
    </DndContext>
  );
}
