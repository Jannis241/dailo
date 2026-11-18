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
  type DragStartEvent,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useState, type ReactNode } from "react";
import { TaskRowPreview } from "./TaskItem";
import type { Task } from "../lib/types";

export const DAY_PREFIX = "day:";

/** Tageszellen haben Vorrang, sobald der Mauszeiger über ihnen ist; sonst Sortierung. */
const collision: CollisionDetection = (args) => {
  const days = pointerWithin(args).filter((c) => String(c.id).startsWith(DAY_PREFIX));
  if (days.length) return days;
  return closestCenter({
    ...args,
    droppableContainers: args.droppableContainers.filter((c) => !String(c.id).startsWith(DAY_PREFIX)),
  });
};

interface Props {
  children: ReactNode;
  /** Aufgabe wurde auf einer Tageszelle abgelegt */
  onDropOnDay?: (task: Task, date: string) => void;
}

/**
 * Drag-&-Drop-Bereich einer Ansicht. Listen sortieren sich selbst
 * (über `useDndMonitor`), Tageszellen nehmen Aufgaben an.
 */
export function DragBoard({ children, onDropOnDay }: Props) {
  const [active, setActive] = useState<Task | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onStart = (e: DragStartEvent) => setActive((e.active.data.current?.task as Task) ?? null);
  const onEnd = (e: DragEndEvent) => {
    setActive(null);
    const task = e.active.data.current?.task as Task | undefined;
    const over = e.over ? String(e.over.id) : "";
    if (task && over.startsWith(DAY_PREFIX)) onDropOnDay?.(task, over.slice(DAY_PREFIX.length));
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      onDragStart={onStart}
      onDragEnd={onEnd}
      onDragCancel={() => setActive(null)}
      accessibility={{
        screenReaderInstructions: { draggable: "Leertaste zum Aufnehmen, Pfeiltasten zum Bewegen, Leertaste zum Ablegen." },
      }}
    >
      {children}
      <DragOverlay dropAnimation={{ duration: 160, easing: "ease-out" }}>
        {active ? <TaskRowPreview task={active} /> : null}
      </DragOverlay>
    </DndContext>
  );
}
