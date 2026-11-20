import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarDays, ChevronDown, GripVertical, ListChecks, Repeat, TextAlignStart, Trash } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { AddTaskInput } from "../components/AddTaskInput";
import { CategoryLabel } from "../components/CategoryPicker";
import { confirmDialog } from "../components/Dialog";
import { EffortFields, EffortMeta } from "../components/Effort";
import { EmptyState, Page, ViewHeader } from "../components/Layout";
import { SubtaskList } from "../components/SubtaskList";
import { CategoryRow, NotesField, SectionLabel } from "../components/TaskDetails";
import { api } from "../lib/api";
import { ALL_WEEKDAYS, WEEKDAY_LETTERS, weekdaysLabel } from "../lib/dates";
import { attempt, useLive, useSaveOnLeave, useStore } from "../lib/store";
import type { Template } from "../lib/types";

export function DailyView() {
  const templates = useLive(() => api.listTemplates(), []);
  const [order, setOrder] = useState<Template[]>([]);
  useEffect(() => setOrder(templates ?? []), [templates]);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const activeCount = order.filter((t) => t.active).length;

  const onEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const next = arrayMove(
      order,
      order.findIndex((t) => t.id === e.active.id),
      order.findIndex((t) => t.id === e.over!.id),
    );
    setOrder(next);
    attempt(() => api.reorderTemplates(next.map((t) => t.id)));
  };

  return (
    <Page>
      <ViewHeader
        eyebrow="Daily Aufgaben"
        title="Deine Routinen"
        subtitle="Aufgaben, die regelmäßig anstehen – jeden Tag oder an festen Wochentagen. Sie erscheinen an diesen Tagen automatisch als eigene Aufgaben in deiner Tagesliste. Verpasste Daily Aufgaben werden nicht nachgeholt."
        right={
          order.length > 0 && (
            <div className="text-right text-[12px] leading-tight text-ink-3">
              <div className="tabular text-[15px] font-semibold text-ink">{activeCount}</div>
              aktiv
            </div>
          )
        }
      />
      <AddTaskInput
        placeholder="Neue Daily Aufgabe, z. B. „Supplemente nehmen“"
        onSubmit={(title, cat) => attempt(() => api.createTemplate(title, cat))}
      />
      {templates && order.length === 0 && (
        <EmptyState
          icon={<Repeat size={20} />}
          title="Noch keine Daily Aufgaben"
          text="Lege Routinen wie „Sport machen“ oder „Lesen“ an – sie erscheinen ab heute automatisch, jeden Tag oder an den Wochentagen, die du wählst."
        />
      )}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onEnd}>
        <SortableContext items={order.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          <AnimatePresence initial={false}>
            {order.map((t) => (
              <SortableTemplate key={t.id} template={t} />
            ))}
          </AnimatePresence>
        </SortableContext>
      </DndContext>
      {order.length > 0 && (
        <p className="mt-5 text-[12px] leading-relaxed text-ink-3">
          Änderungen gelten ab der nächsten erzeugten Aufgabe – die Aufgabe von heute bleibt unverändert. Deaktivierte Daily Aufgaben werden nicht erzeugt, bis du sie wieder einschaltest.
        </p>
      )}
    </Page>
  );
}

function SortableTemplate({ template }: { template: Template }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: template.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={isDragging ? "relative z-10" : "relative"}>
      <TemplateItem template={template} dragProps={{ ...attributes, ...listeners }} dragging={isDragging} />
    </div>
  );
}

function TemplateItem({
  template, dragProps, dragging,
}: { template: Template; dragProps: React.HTMLAttributes<HTMLElement>; dragging: boolean }) {
  const categories = useStore((s) => s.categories);
  const focus = useStore((s) => s.focusTemplate);
  const [expanded, setExpanded] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  useEffect(() => {
    if (!expanded) setEditingTitle(false);
  }, [expanded]);
  // vom Daily-Etikett einer Aufgabe hierher gesprungen: diese Vorlage öffnen
  useEffect(() => {
    if (focus !== template.id) return;
    setExpanded(true);
    window.setTimeout(() => rowRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }), 80);
    useStore.getState().clearFocusTemplate();
  }, [focus, template.id]);
  const onTitle = (e: React.MouseEvent) => !!(e.target as HTMLElement).closest("[data-title-text]");
  /** wie bei Aufgaben: Klick klappt auf/zu, Doppelklick auf den Namen benennt um */
  const onRowClick = (e: React.MouseEvent) => {
    if (e.detail > 1) return;
    if (expanded && onTitle(e)) {
      closeTimer.current = window.setTimeout(() => setExpanded(false), 220);
      return;
    }
    setExpanded((x) => !x);
  };
  const onRowDoubleClick = (e: React.MouseEvent) => {
    if (!onTitle(e)) return;
    window.clearTimeout(closeTimer.current);
    setExpanded(true);
    setEditingTitle(true);
  };
  const category = categories.find((c) => c.id === template.categoryId);

  const remove = async () => {
    const ok = await confirmDialog({
      title: "Daily Aufgabe löschen?",
      message: (
        <>
          „{template.title}“ wird ab morgen nicht mehr erstellt. Bereits erstellte Aufgaben – auch die von heute – und ihre Statistik bleiben erhalten.
          <br />
          Wenn du sie nur pausieren möchtest, kannst du sie stattdessen deaktivieren.
        </>
      ),
      confirmLabel: "Löschen",
      danger: true,
    });
    if (ok) {
      await attempt(() => api.deleteTemplate(template.id));
      useStore.getState().toast({ message: `„${template.title}“ gelöscht` });
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: "auto" }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2 }}
    >
      <div className={expanded || dragging ? "py-1" : ""} ref={rowRef}>
        <div
          data-template-title={template.title}
          className={`group/row relative transition-[border-color,box-shadow,opacity,background-color] ${
            expanded || dragging ? "rounded-xl border border-line-strong bg-surface shadow-pop" : "rounded-lg hover:bg-surface/80"
          }`}
        >
          {!(expanded || dragging) && <div aria-hidden className="pointer-events-none absolute bottom-0 left-[54px] right-2 h-px bg-line/80" />}
          <div
            {...(expanded ? {} : dragProps)}
            role="button"
            tabIndex={0}
            aria-expanded={expanded}
            aria-label={`Daily Aufgabe „${template.title}“`}
            onClick={onRowClick}
            onDoubleClick={onRowDoubleClick}
            onMouseDown={(e) => e.detail > 1 && e.preventDefault()}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if (e.key === "Enter") {
                e.preventDefault();
                setExpanded((x) => !x);
              } else dragProps.onKeyDown?.(e as never);
            }}
            className="flex min-h-[50px] items-center gap-3 rounded-xl py-2 pl-3.5 pr-2 outline-offset-[-2px]"
          >
            {!expanded && (
              <GripVertical size={14} className="absolute -left-[18px] top-1/2 -translate-y-1/2 text-ink-3 opacity-0 transition-opacity group-hover/row:opacity-70" />
            )}
            <span className={`grid size-7 shrink-0 place-items-center rounded-lg ${template.active ? "bg-accent-soft text-accent-text" : "bg-surface-2 text-ink-3"}`}>
              <Repeat size={14} strokeWidth={2.2} />
            </span>
            <div className={`min-w-0 flex-1 transition-opacity ${template.active ? "" : "opacity-55"}`}>
              {expanded && editingTitle ? (
                <TemplateTitle template={template} onDone={() => setEditingTitle(false)} />
              ) : (
                <div
                  data-title-text
                  title={expanded ? "Doppelklick zum Umbenennen" : undefined}
                  tabIndex={expanded ? 0 : -1}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && expanded) {
                      e.preventDefault();
                      e.stopPropagation();
                      setEditingTitle(true);
                    }
                  }}
                  className={`truncate text-[14px] outline-offset-2 ${expanded ? "font-medium" : ""}`}
                >
                  {template.title}
                </div>
              )}
              <div className="mt-0.5 flex items-center gap-3 text-[12px] text-ink-3">
                {!template.active && <span>Pausiert</span>}
                {template.weekdays !== ALL_WEEKDAYS && (
                  <span className="inline-flex items-center gap-1 text-ink-2" title="An diesen Wochentagen">
                    <CalendarDays size={12} /> {weekdaysLabel(template.weekdays)}
                  </span>
                )}
                {category && <CategoryLabel category={category} />}
                <EffortMeta difficulty={template.difficulty} durationMin={template.durationMin} />
                {template.subtasks.length > 0 && (
                  <span className="tabular inline-flex items-center gap-1">
                    <ListChecks size={12} /> {template.subtasks.length}
                  </span>
                )}
                {template.notes.trim() && !expanded && <TextAlignStart size={12} />}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
              <Switch
                checked={template.active}
                label={template.active ? "Aktiv – zum Pausieren klicken" : "Pausiert – zum Aktivieren klicken"}
                onChange={(active) => attempt(() => api.setTemplateActive(template.id, active))}
              />
              <button
                type="button"
                aria-label="Daily Aufgabe löschen"
                onClick={remove}
                className={`grid size-7 place-items-center rounded-lg text-ink-3 transition hover:bg-surface-2 hover:text-danger focus-visible:opacity-100 ${
                  expanded ? "" : "opacity-0 group-hover/row:opacity-100"
                }`}
              >
                <Trash size={15} />
              </button>
              <button
                type="button"
                aria-label={expanded ? "Zuklappen" : "Aufklappen"}
                onClick={() => setExpanded((e) => !e)}
                className="grid size-7 place-items-center rounded-lg text-ink-3 hover:bg-surface-2 hover:text-ink-2"
              >
                <ChevronDown size={16} className={`transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
              </button>
            </div>
          </div>
          <AnimatePresence initial={false}>
            {expanded && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.25, 0.8, 0.3, 1] }}
                className="overflow-hidden"
              >
                <div className="space-y-4 border-t border-line px-4 pb-4 pt-3.5 pl-[54px]">
                  <NotesField value={template.notes} onSave={(n) => api.updateTemplateNotes(template.id, n)} />
                  <WeekdayField template={template} />
                  <section>
                    <SectionLabel>Unteraufgaben (werden jedes Mal mit erstellt)</SectionLabel>
                    <div className="-ml-6">
                      <SubtaskList
                        items={template.subtasks}
                        onAdd={(title) => attempt(() => api.addTemplateSubtask(template.id, title))}
                        onRename={(id, title) => attempt(() => api.updateTemplateSubtask(id, title))}
                        onDelete={(id) => attempt(() => api.deleteTemplateSubtask(id))}
                        onReorder={(ids) => attempt(() => api.reorderTemplateSubtasks(template.id, ids))}
                      />
                    </div>
                  </section>
                  <section>
                    <SectionLabel>Aufwand & Kategorie</SectionLabel>
                    <div className="space-y-2">
                      <EffortFields
                        difficulty={template.difficulty}
                        durationMin={template.durationMin}
                        onDifficulty={(v) => attempt(() => api.setTemplateDifficulty(template.id, v))}
                        onDuration={(v) => attempt(() => api.setTemplateDuration(template.id, v))}
                      />
                      <CategoryRow value={template.categoryId} onChange={(id) => attempt(() => api.setTemplateCategory(template.id, id))} />
                    </div>
                  </section>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}

function TemplateTitle({ template, onDone }: { template: Template; onDone: () => void }) {
  const [value, setValue] = useState(template.title);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  useEffect(() => {
    if (document.activeElement !== ref.current) setValue(template.title);
  }, [template.title]);
  const leave = useSaveOnLeave(() => {
    const v = value.trim();
    if (!v) setValue(template.title);
    else if (v !== template.title) attempt(() => api.updateTemplateTitle(template.id, v));
  });
  return (
    <input
      ref={ref}
      value={value}
      aria-label="Titel"
      onChange={(e) => {
        setValue(e.target.value);
        leave.changed();
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={() => {
        leave.commit();
        onDone();
      }}
      onKeyDown={(e) => {
        if (!e.metaKey) e.stopPropagation(); // ⌘-Kürzel (Ansicht wechseln, ⌘N) gelten auch beim Tippen
        if (e.key === "Enter") ref.current?.blur();
        if (e.key === "Escape") {
          leave.cancel();
          setValue(template.title);
          onDone();
        }
      }}
      className="-my-0.5 w-full bg-transparent py-0.5 text-[14px] font-medium text-ink outline-none"
    />
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={() => onChange(!checked)}
      className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors duration-200 ${checked ? "bg-accent" : "bg-surface-3"}`}
    >
      <motion.span
        className="absolute top-[3px] size-4 rounded-full bg-white shadow-[0_1px_2px_rgb(0_0_0/0.25)]"
        initial={false}
        animate={{ left: checked ? 19 : 3 }}
        transition={{ type: "spring", stiffness: 600, damping: 35 }}
      />
    </button>
  );
}

/** An welchen Wochentagen die Daily Aufgabe erscheint – mindestens einer bleibt gewählt. */
function WeekdayField({ template }: { template: Template }) {
  const toggle = (bit: number) => {
    const next = template.weekdays ^ bit;
    if (next === 0) return;
    attempt(() => api.setTemplateWeekdays(template.id, next));
  };
  return (
    <section>
      <SectionLabel>Wochentage</SectionLabel>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="flex gap-1" role="group" aria-label="Wochentage">
          {WEEKDAY_LETTERS.map((d, i) => {
            const bit = 1 << i;
            const on = (template.weekdays & bit) !== 0;
            const last = on && template.weekdays === bit;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                aria-label={d}
                title={last ? "Mindestens ein Tag bleibt gewählt" : undefined}
                onClick={() => toggle(bit)}
                className={`h-7 w-9 rounded-lg text-[12px] font-medium transition-colors ${
                  on ? "bg-accent text-white" : "bg-surface-2 text-ink-3 hover:bg-surface-3 hover:text-ink-2"
                }`}
              >
                {d}
              </button>
            );
          })}
        </div>
        <span className="text-[12px] text-ink-3">{weekdaysLabel(template.weekdays)} · Änderungen gelten ab morgen</span>
      </div>
    </section>
  );
}
