import { ForgottenTimer } from "./components/ForgottenTimer";
import { AlertTriangle } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useEffect, useState } from "react";
import { DialogHost } from "./components/Dialog";
import { Logo, Sidebar } from "./components/Sidebar";
import { ToastHost } from "./components/Toasts";
import { SelectionBar } from "./components/SelectionBar";
import { taskRows } from "./components/TaskItem";
import { addDays } from "./lib/dates";
import { useStore, type View } from "./lib/store";
import { DailyView } from "./views/DailyView";
import { GeneralView } from "./views/GeneralView";
import { SettingsView } from "./views/SettingsView";
import { lazy, Suspense } from "react";
import { TodayView } from "./views/TodayView";
import { WeekView } from "./views/WeekView";

const VIEWS: View[] = ["today", "week", "general", "daily", "stats", "settings"];

// Statistik & Erkenntnisse (der größte Teil des Codes) erst bei Bedarf laden –
// kurz nach dem Start im Hintergrund, damit das Öffnen trotzdem sofort geht.
const loadStats = () => import("./views/StatsView");
const StatsView = lazy(() => loadStats().then((m) => ({ default: m.StatsView })));

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
}

function useCompact() {
  const [compact, setCompact] = useState(() => window.innerWidth < 900);
  useEffect(() => {
    const on = () => setCompact(window.innerWidth < 900);
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return compact;
}

export default function App() {
  const { ready, initError, view, init, checkDayChange } = useStore();
  const compact = useCompact();

  useEffect(() => {
    init();
    const id = window.setTimeout(() => void loadStats(), 1500);
    return () => window.clearTimeout(id);
  }, [init]);

  // Tageswechsel erkennen (Mitternacht, Aufwachen aus dem Ruhezustand, Zeitzonenwechsel)
  useEffect(() => {
    if (!ready) return;
    const id = window.setInterval(checkDayChange, 30_000);
    const onVisible = () => document.visibilityState === "visible" && checkDayChange();
    window.addEventListener("focus", checkDayChange);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", checkDayChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ready, checkDayChange]);

  // Tastaturkürzel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (e.metaKey && !e.shiftKey && !e.altKey) {
        const idx = ["1", "2", "3", "4", "5", "6"].indexOf(e.key);
        if (idx >= 0) {
          e.preventDefault();
          if (VIEWS[idx] === "week" && s.view !== "week") s.selectDate(s.today);
          s.setView(VIEWS[idx]);
          return;
        }
        if (e.key.toLowerCase() === "n") {
          e.preventDefault();
          if (s.view === "settings" || s.view === "stats") s.setView("today");
          // nach dem Wechsel fokussieren
          setTimeout(() => useStore.getState().requestNewTask(), 30);
          return;
        }
      }
      // Esc hebt die Mehrfachauswahl auf (offene Menüs/Dialoge schließen zuerst sich selbst)
      if (e.key === "Escape" && s.selectionAnchor !== null && !document.querySelector("[role=dialog],[role=alertdialog]")) {
        s.clearSelection();
        return;
      }
      // ↑/↓ ohne gewählte Aufgabe: erste bzw. letzte Aufgabe der Ansicht wählen
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !isTyping(e) && !e.metaKey && !e.altKey && !e.ctrlKey) {
        const el = e.target as HTMLElement | null;
        // nur, wenn gerade nichts in der Ansicht den Fokus hat (sonst gehören die Pfeile dem Element)
        const free = !el || el === document.body || !el.closest?.("main");
        if (free && !document.querySelector("[role=dialog],[role=alertdialog]")) {
          const rows = taskRows();
          const row = e.key === "ArrowDown" ? rows[0] : rows[rows.length - 1];
          if (row) {
            e.preventDefault();
            row.focus();
            row.scrollIntoView({ block: "nearest" });
          }
          return;
        }
      }
      if (s.view === "week" && !isTyping(e) && !e.metaKey && !e.altKey && !e.ctrlKey) {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          if (document.querySelector("[role=dialog],[role=alertdialog]")) return;
          e.preventDefault();
          s.selectDate(addDays(s.selectedDate, e.key === "ArrowLeft" ? -1 : 1));
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Klick neben die Aufgaben (und die Leiste) hebt die Mehrfachauswahl auf
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const s = useStore.getState();
      if (s.selectionAnchor === null) return;
      const el = e.target as HTMLElement;
      if (el.closest("[data-task-id],[data-selection-bar],[role=dialog],[role=alertdialog]")) return;
      s.clearSelection();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, []);

  // Rechtsklick-Menü des Browsers ausblenden (außer in Eingabefeldern)
  useEffect(() => {
    const onCtx = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!(el.tagName === "INPUT" || el.tagName === "TEXTAREA")) e.preventDefault();
    };
    window.addEventListener("contextmenu", onCtx);
    return () => window.removeEventListener("contextmenu", onCtx);
  }, []);

  if (initError) return <StartupError message={initError} />;
  if (!ready) return <div className="h-full bg-bg" data-tauri-drag-region />;

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-full">
        <Sidebar compact={compact} />
        <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-tl-[14px] border-l border-t border-line bg-canvas">
          <div data-tauri-drag-region className="absolute inset-x-0 top-0 z-10 h-9" />
          <div className="scroll-area h-full pt-10" id="main-scroll">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={view}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.08 } }}
                transition={{ duration: 0.18, ease: "easeOut" }}
              >
                {view === "today" && <TodayView />}
                {view === "week" && <WeekView />}
                {view === "general" && <GeneralView />}
                {view === "daily" && <DailyView />}
                {view === "stats" && (
                  <Suspense fallback={<div className="min-h-[400px]" />}>
                    <StatsView />
                  </Suspense>
                )}
                {view === "settings" && <SettingsView />}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>
      <SelectionBar />
      <ToastHost />
      <DialogHost />
      <ForgottenTimer />
    </MotionConfig>
  );
}

function StartupError({ message }: { message: string }) {
  return (
    <div className="grid h-full place-items-center bg-bg p-8" data-tauri-drag-region>
      <div className="max-w-[440px] text-center">
        <div className="mb-4 flex justify-center gap-2">
          <Logo size={34} />
        </div>
        <div className="mb-2 flex items-center justify-center gap-2 text-[15px] font-semibold">
          <AlertTriangle size={17} className="text-danger" /> Dailo konnte deine Daten nicht öffnen
        </div>
        <p className="text-[13px] leading-relaxed text-ink-2">{message}</p>
        <p className="mt-3 text-[12px] leading-relaxed text-ink-3">
          Deine Daten wurden nicht verändert. Sie liegen unter ~/Library/Application Support/app.dailo.desktop – automatische Sicherungen im Unterordner „Backups“.
        </p>
      </div>
    </div>
  );
}
