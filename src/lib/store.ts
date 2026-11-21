import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { api, errorMessage } from "./api";
import type { Accent, Category, SortMode, Task, Theme } from "./types";

/** Wo eine ausgewählte Aufgabe angezeigt wurde (bestimmt z. B., ob Abhaken heute zählt). */
export type SelectionContext = "day" | "general" | "overdue";
export interface Selected {
  task: Task;
  context: SelectionContext;
}

export type View = "today" | "week" | "general" | "daily" | "stats" | "settings";

export interface Toast {
  id: number;
  message: string;
  tone?: "default" | "error";
  action?: { label: string; run: () => void | Promise<void> };
  /** zusätzliche, kleine Auswahl unter der Meldung (z. B. Grund fürs Überspringen) */
  choices?: { prompt: string; options: { label: string; run: () => void }[] };
}

interface AppStore {
  ready: boolean;
  initError: string | null;
  version: string;
  today: string;
  view: View;
  /** in der Wochenübersicht ausgewählter Tag */
  selectedDate: string;
  revision: number;
  categories: Category[];
  theme: Theme;
  accent: Accent;
  sortMode: SortMode;
  /** Rohwerte der Einstellungen (z. B. Aufbewahrung) */
  settings: Record<string, string>;
  setSettingLocal: (key: string, value: string) => void;
  toasts: Toast[];
  /** wird erhöht, um das Eingabefeld „Neue Aufgabe“ zu fokussieren (⌘N) */
  focusNewTask: number;
  /** Kategorie für neue Aufgaben – gilt überall, bis sie geändert oder die App geschlossen wird */
  newTaskCategory: number | null;
  setNewTaskCategory: (id: number | null) => void;
  /** Routine, die in „Routinen“ geöffnet werden soll */
  focusTemplate: number | null;
  openTemplate: (id: number) => void;
  clearFocusTemplate: () => void;
  /** Mehrfachauswahl (⌘-/⇧-Klick) */
  selection: Record<number, Selected>;
  selectionAnchor: number | null;
  /**
   * ⌘-Klick: einzeln an/aus. ⇧-Klick: alles zwischen der zuletzt angeklickten
   * und dieser Aufgabe in derselben Liste (`group`).
   */
  toggleSelect: (task: Task, context: SelectionContext, group: Task[], range: boolean) => void;
  /** aktuellen Stand einer ausgewählten Aufgabe übernehmen */
  refreshSelected: (task: Task) => void;
  clearSelection: () => void;

  init: () => Promise<void>;
  setView: (v: View) => void;
  selectDate: (d: string) => void;
  /** Nach jeder Änderung: alle sichtbaren Daten neu laden */
  refresh: () => void;
  checkDayChange: () => Promise<void>;
  setTheme: (t: Theme) => void;
  setAccent: (a: Accent) => void;
  setSortMode: (m: SortMode) => void;
  /**
   * Wurde beim automatischen Sortieren gezogen: Die angezeigte Reihenfolge
   * aller Listen wird zur eigenen, die Sortierung steht danach auf „Manuell“.
   * `ids` ist die neue Reihenfolge der Liste, in der gezogen wurde.
   */
  sortFreeze: { n: number; from: SortMode; ids: number[] };
  freezeSort: (ids: number[]) => void;
  toast: (t: Omit<Toast, "id">) => void;
  dismissToast: (id: number) => void;
  /** Meldung bleibt stehen, solange der Mauszeiger darüber ist */
  holdToast: (id: number, hold: boolean) => void;
  requestNewTask: () => void;
}

let toastSeq = 0;
const toastTimers = new Map<number, number>();

function applyTheme(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  try {
    localStorage.setItem("dailo-theme", theme);
  } catch {
    /* nur Komfort */
  }
}

function applyAccent(accent: Accent) {
  document.documentElement.dataset.accent = accent;
  try {
    localStorage.setItem("dailo-accent", accent);
  } catch {
    /* nur Komfort */
  }
}

export const useStore = create<AppStore>((set, get) => ({
  ready: false,
  initError: null,
  version: "",
  today: "",
  view: "today",
  selectedDate: "",
  revision: 0,
  categories: [],
  theme: "system",
  accent: "violet",
  sortMode: "manual",
  sortFreeze: { n: 0, from: "manual", ids: [] },
  settings: {},
  setSettingLocal: (key, value) => set((s) => ({ settings: { ...s.settings, [key]: value } })),
  toasts: [],
  focusNewTask: 0,
  newTaskCategory: null,
  setNewTaskCategory: (newTaskCategory) => set({ newTaskCategory }),
  focusTemplate: null,
  openTemplate: (id) => set({ view: "daily", focusTemplate: id, selection: {}, selectionAnchor: null }),
  clearFocusTemplate: () => set({ focusTemplate: null }),
  selection: {},
  selectionAnchor: null,
  toggleSelect: (task, context, group, range) =>
    set((s) => {
      const selection = { ...s.selection };
      const a = s.selectionAnchor === null ? -1 : group.findIndex((t) => t.id === s.selectionAnchor);
      const b = group.findIndex((t) => t.id === task.id);
      if (range && a >= 0 && b >= 0) {
        for (const t of group.slice(Math.min(a, b), Math.max(a, b) + 1)) selection[t.id] = { task: t, context };
        return { selection };
      }
      if (selection[task.id]) delete selection[task.id];
      else selection[task.id] = { task, context };
      return { selection, selectionAnchor: Object.keys(selection).length ? task.id : null };
    }),
  refreshSelected: (task) =>
    set((s) => (s.selection[task.id] ? { selection: { ...s.selection, [task.id]: { ...s.selection[task.id], task } } } : {})),
  clearSelection: () => set((s) => (s.selectionAnchor === null && !Object.keys(s.selection).length ? {} : { selection: {}, selectionAnchor: null })),

  init: async () => {
    try {
      const info = await api.appInit();
      const categories = await api.listCategories();
      const theme = (info.settings.theme as Theme) ?? "system";
      const accent = (info.settings.accent as Accent) ?? "violet";
      const sortMode = (info.settings.sort_mode as SortMode) ?? "manual";
      applyTheme(theme);
      applyAccent(accent);
      set({
        ready: true, today: info.today, selectedDate: info.today, version: info.version,
        categories, theme, accent, sortMode, settings: info.settings,
      });
    } catch (e) {
      set({ initError: errorMessage(e) });
    }
  },

  // Ansichts- oder Tageswechsel hebt die Auswahl auf
  setView: (view) => set({ view, selection: {}, selectionAnchor: null }),
  selectDate: (selectedDate) => set({ selectedDate, selection: {}, selectionAnchor: null }),

  refresh: () => {
    set((s) => ({ revision: s.revision + 1 }));
    api.listCategories().then((categories) => set({ categories })).catch(() => {});
  },

  checkDayChange: async () => {
    try {
      const today = await api.ensureToday();
      const prev = get().today;
      if (today !== prev) {
        // Wer gerade „heute“ angesehen hat, landet automatisch beim neuen Tag
        set((s) => ({ today, selectedDate: s.selectedDate === prev ? today : s.selectedDate }));
        get().refresh();
      }
    } catch {
      /* nächster Versuch beim nächsten Intervall */
    }
  },

  setTheme: (theme) => {
    applyTheme(theme);
    set({ theme });
    api.setSetting("theme", theme).catch((e) => get().toast({ message: errorMessage(e), tone: "error" }));
  },
  setAccent: (accent) => {
    applyAccent(accent);
    set({ accent });
    api.setSetting("accent", accent).catch((e) => get().toast({ message: errorMessage(e), tone: "error" }));
  },

  setSortMode: (sortMode) => {
    set({ sortMode });
    api.setSetting("sort_mode", sortMode).catch((e) => get().toast({ message: errorMessage(e), tone: "error" }));
  },
  freezeSort: (ids) => {
    const from = get().sortMode;
    if (from === "manual") return;
    set((s) => ({ sortFreeze: { n: s.sortFreeze.n + 1, from, ids } }));
    get().setSortMode("manual");
  },

  toast: (t) => {
    const id = ++toastSeq;
    set((s) => ({ toasts: [...s.toasts.slice(-1), { ...t, id }] }));
    toastTimers.set(id, window.setTimeout(() => get().dismissToast(id), t.choices ? 9000 : t.action ? 6000 : 3500));
  },
  dismissToast: (id) => {
    window.clearTimeout(toastTimers.get(id));
    toastTimers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  holdToast: (id, hold) => {
    if (!get().toasts.some((t) => t.id === id)) return;
    window.clearTimeout(toastTimers.get(id));
    if (!hold) toastTimers.set(id, window.setTimeout(() => get().dismissToast(id), 3500));
  },
  requestNewTask: () => set((s) => ({ focusNewTask: s.focusNewTask + 1 })),
}));

/** Systemwechsel Hell/Dunkel live übernehmen, wenn „System“ gewählt ist. */
export function watchSystemTheme() {
  const mq = matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", () => {
    if (useStore.getState().theme === "system") applyTheme("system");
  });
}

/**
 * Führt eine Änderung aus, lädt danach alle Ansichten neu und zeigt Fehler
 * als Hinweis an. Gibt das Ergebnis zurück (oder `undefined` bei Fehler).
 */
export async function mutate<T>(action: () => Promise<T>): Promise<T | undefined> {
  const { refresh, toast } = useStore.getState();
  try {
    const result = await action();
    refresh();
    return result;
  } catch (e) {
    toast({ message: errorMessage(e), tone: "error" });
    refresh();
    return undefined;
  }
}

/**
 * Speichert Text während des Tippens, ohne alle Ansichten neu zu laden.
 * `save(v, true)` (beim Verlassen des Feldes) speichert bzw. lädt danach einmal neu.
 */
export function useTextSaver(write: (v: string) => Promise<unknown>) {
  const pending = useRef<Promise<unknown> | null>(null);
  const dirty = useRef(false);
  const writeRef = useRef(write);
  writeRef.current = write;
  return (value: string | null, final: boolean) => {
    if (value !== null && !final) {
      dirty.current = true;
      pending.current = writeRef.current(value).catch((e) => {
        useStore.getState().toast({ message: errorMessage(e), tone: "error" });
      });
      return;
    }
    if (value !== null) {
      dirty.current = false;
      attempt(() => writeRef.current(value));
    } else if (final && dirty.current) {
      dirty.current = false;
      // erst die letzte stille Speicherung abwarten, dann einmal neu laden
      void Promise.resolve(pending.current).then(() => useStore.getState().refresh());
    }
  };
}

/**
 * Für Felder, die beim Verlassen speichern: Wird das Feld entfernt, ohne dass
 * es verlassen wurde (z. B. Ansicht per ⌘1–⌘6 gewechselt), wird trotzdem
 * gespeichert – aber nie doppelt und nur, wenn sich etwas geändert hat.
 * `changed()` beim Tippen, `commit()` beim Verlassen/Enter, `cancel()` bei Esc.
 */
export function useSaveOnLeave(save: () => void) {
  const dirty = useRef(false);
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(
    () => () => {
      if (dirty.current) {
        dirty.current = false;
        saveRef.current();
      }
    },
    [],
  );
  return {
    changed: () => {
      dirty.current = true;
    },
    /** speichert nur, wenn seit dem letzten Speichern etwas geändert wurde */
    commit: () => {
      if (!dirty.current) return;
      dirty.current = false;
      saveRef.current();
    },
    cancel: () => {
      dirty.current = false;
    },
  };
}

/** Wie `mutate`, liefert aber nur, ob die Änderung geklappt hat. */
export async function attempt(action: () => Promise<unknown>): Promise<boolean> {
  const { refresh, toast } = useStore.getState();
  try {
    await action();
    refresh();
    return true;
  } catch (e) {
    toast({ message: errorMessage(e), tone: "error" });
    refresh();
    return false;
  }
}

/** Wie `attempt`, gibt aber das Ergebnis zurück – `null`, wenn es nicht geklappt hat. */
export async function attemptWith<T>(action: () => Promise<T>): Promise<T | null> {
  let result: T | null = null;
  const ok = await attempt(async () => {
    result = await action();
  });
  return ok ? result : null;
}

/**
 * Lädt Daten und lädt sie nach jeder Änderung (`refresh`) automatisch neu.
 * Bis neue Daten da sind, bleiben die alten sichtbar – kein Flackern.
 */
export function useLive<T>(load: () => Promise<T>, deps: unknown[]): T | undefined {
  const revision = useStore((s) => s.revision);
  const key = JSON.stringify(deps);
  const [state, setState] = useState<{ key: string; data: T }>();
  const req = useRef(0);
  useEffect(() => {
    const id = ++req.current;
    load()
      .then((data) => {
        if (id === req.current) setState({ key, data });
      })
      .catch((e) => useStore.getState().toast({ message: errorMessage(e), tone: "error" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revision, key]);
  // Nach einem Wechsel (z. B. anderer Tag) keine Daten des vorherigen Tags zeigen
  return state && state.key === key ? state.data : undefined;
}
