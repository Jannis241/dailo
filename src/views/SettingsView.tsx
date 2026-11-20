import { useCloseHour } from "../components/DayClose";
import { Check, Download, FolderOpen, HardDrive, Monitor, Moon, Plus, RotateCcw, ShieldCheck, Sun, Trash, Upload } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CategoryDot } from "../components/CategoryPicker";
import { Button, Modal, confirmDialog } from "../components/Dialog";
import { Page, ViewHeader } from "../components/Layout";
import { Popover } from "../components/Popover";
import { api, errorMessage, isTauri } from "../lib/api";
import { ACCENTS, CATEGORY_COLORS, COLOR_KEYS, categoryColor } from "../lib/colors";
import { attempt, useLive, useStore } from "../lib/store";
import type { BackupInfo, Category, Theme } from "../lib/types";

export function SettingsView() {
  return (
    <Page>
      <ViewHeader eyebrow="Einstellungen" title="Kategorien & Einstellungen" />
      <div className="space-y-10">
        <Appearance />
        <Categories />
        <DataSection />
        <PrivacySection />
        <Shortcuts />
        <About />
      </div>
    </Page>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-[15px] font-semibold">{title}</h2>
      {description && <p className="mt-0.5 text-[13px] text-ink-3">{description}</p>}
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-line bg-surface shadow-card ${className}`}>{children}</div>;
}

// --- Darstellung --------------------------------------------------------------

function Appearance() {
  const theme = useStore((s) => s.theme);
  const accent = useStore((s) => s.accent);
  const setTheme = useStore((s) => s.setTheme);
  const setAccent = useStore((s) => s.setAccent);
  const options: { key: Theme; label: string; icon: ReactNode }[] = [
    { key: "light", label: "Hell", icon: <Sun size={15} /> },
    { key: "dark", label: "Dunkel", icon: <Moon size={15} /> },
    { key: "system", label: "System", icon: <Monitor size={15} /> },
  ];
  return (
    <Section title="Darstellung">
      <Card className="divide-y divide-line">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <span className="text-[13px]">Erscheinungsbild</span>
          <div className="flex rounded-lg bg-surface-2 p-0.5" role="radiogroup" aria-label="Erscheinungsbild">
            {options.map((o) => (
              <button
                key={o.key}
                type="button"
                role="radio"
                aria-checked={theme === o.key}
                onClick={() => setTheme(o.key)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[12px] font-medium transition-all ${
                  theme === o.key ? "bg-surface text-ink shadow-card" : "text-ink-2 hover:text-ink"
                }`}
              >
                {o.icon}
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <span className="text-[13px]">Akzentfarbe</span>
          <div className="flex gap-2" role="radiogroup" aria-label="Akzentfarbe">
            {ACCENTS.map((a) => (
              <button
                key={a.key}
                type="button"
                role="radio"
                aria-checked={accent === a.key}
                aria-label={a.label}
                title={a.label}
                onClick={() => setAccent(a.key)}
                className="grid size-6 place-items-center rounded-full transition-transform hover:scale-110"
                style={{ background: a.swatch }}
              >
                {accent === a.key && <Check size={13} strokeWidth={3} className="text-white" />}
              </button>
            ))}
          </div>
        </div>
        <DayCloseHour />
      </Card>
    </Section>
  );
}

/** Ab wann „Tag abschließen“ in Heute angeboten wird. */
function DayCloseHour() {
  const hour = useCloseHour();
  const setLocal = useStore((s) => s.setSettingLocal);
  const change = (v: string) => {
    setLocal("day_close_hour", v);
    attempt(() => api.setSetting("day_close_hour", v));
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <span className="text-[13px]">
        „Tag abschließen“ anbieten ab
        <span className="block text-[12px] text-ink-3">Knopf oben in Heute – Offenes entscheiden, Stimmung und Notiz</span>
      </span>
      <select
        value={String(hour)}
        onChange={(e) => change(e.target.value)}
        aria-label="„Tag abschließen“ anbieten ab"
        className="h-8 rounded-lg border border-line bg-surface-2 px-2 text-[13px] text-ink outline-none focus:border-accent"
      >
        {[16, 17, 18, 19, 20, 21, 22, 23].map((h) => (
          <option key={h} value={String(h)}>
            {h} Uhr
          </option>
        ))}
      </select>
    </div>
  );
}

// --- Kategorien ---------------------------------------------------------------

function Categories() {
  const categories = useStore((s) => s.categories);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState("blue");

  const add = async () => {
    const n = name.trim();
    if (!n) return;
    if (await attempt(() => api.createCategory(n, color))) {
      setName("");
      setColor(COLOR_KEYS[(COLOR_KEYS.indexOf(color) + 3) % COLOR_KEYS.length]);
    }
  };

  return (
    <Section title="Kategorien" description="Zum optischen Gruppieren deiner Aufgaben.">
      <Card className="divide-y divide-line">
        {categories.map((c) => (
          <CategoryRow key={c.id} category={c} onDelete={() => setDeleting(c)} />
        ))}
        <div className="flex items-center gap-3 px-4 py-2.5">
          <ColorButton value={color} onChange={setColor} />
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder="Neue Kategorie"
            aria-label="Name der neuen Kategorie"
            className="h-8 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-ink-3"
          />
          <Button small variant={name.trim() ? "primary" : "ghost"} onClick={add} disabled={!name.trim()}>
            <Plus size={14} /> Hinzufügen
          </Button>
        </div>
      </Card>
      <DeleteCategoryDialog category={deleting} onClose={() => setDeleting(null)} />
    </Section>
  );
}

function CategoryRow({ category, onDelete }: { category: Category; onDelete: () => void }) {
  const [name, setName] = useState(category.name);
  useEffect(() => setName(category.name), [category.name]);
  const save = (n: string, color: string) => {
    const v = n.trim();
    if (!v) return setName(category.name);
    if (v !== category.name || color !== category.color) attempt(() => api.updateCategory(category.id, v, color));
  };
  return (
    <div className="group/cat flex items-center gap-3 px-4 py-2.5">
      <ColorButton value={category.color} onChange={(c) => save(name, c)} />
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => save(name, category.color)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        aria-label="Name der Kategorie"
        className="h-8 min-w-0 flex-1 rounded-md bg-transparent text-[13px] outline-none focus:bg-surface-2 focus:px-2"
      />
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Kategorie „${category.name}“ löschen`}
        className="grid size-7 place-items-center rounded-lg text-ink-3 opacity-0 transition hover:bg-surface-2 hover:text-danger group-hover/cat:opacity-100 focus-visible:opacity-100"
      >
        <Trash size={15} />
      </button>
    </div>
  );
}

function ColorButton({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={`Farbe: ${CATEGORY_COLORS[value]?.label ?? value}`}
        onClick={() => setOpen((o) => !o)}
        className="grid size-7 shrink-0 place-items-center rounded-lg hover:bg-surface-2"
      >
        <CategoryDot color={value} size={12} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchor={ref} align="start" width={212}>
        <div className="grid grid-cols-6 gap-1 p-1">
          {COLOR_KEYS.map((k) => (
            <button
              key={k}
              type="button"
              title={CATEGORY_COLORS[k].label}
              aria-label={CATEGORY_COLORS[k].label}
              onClick={() => {
                onChange(k);
                setOpen(false);
              }}
              className="grid size-7 place-items-center rounded-lg hover:bg-surface-2"
            >
              <span className="grid size-[18px] place-items-center rounded-full" style={{ background: categoryColor(k) }}>
                {k === value && <Check size={11} strokeWidth={3} className="text-white" />}
              </span>
            </button>
          ))}
        </div>
      </Popover>
    </>
  );
}

function DeleteCategoryDialog({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const categories = useStore((s) => s.categories);
  const [usage, setUsage] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  useEffect(() => {
    setTarget(null);
    setUsage(null);
    if (category) api.categoryUsage(category.id).then(setUsage).catch(() => setUsage(0));
  }, [category]);
  const others = categories.filter((c) => c.id !== category?.id);

  const confirm = async () => {
    if (!category) return;
    onClose();
    if (await attempt(() => api.deleteCategory(category.id, target))) {
      useStore.getState().toast({ message: `Kategorie „${category.name}“ gelöscht` });
    }
  };

  return (
    <Modal open={!!category} onClose={onClose}>
      {category && (
        <>
          <h2 className="text-[15px] font-semibold">Kategorie „{category.name}“ löschen?</h2>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-2">
            {usage === null
              ? "…"
              : usage === 0
                ? "Diese Kategorie wird derzeit nicht verwendet."
                : `${usage} ${usage === 1 ? "Aufgabe verwendet" : "Aufgaben verwenden"} diese Kategorie. Es geht keine Aufgabe verloren – wähle, was mit ihnen passieren soll:`}
          </p>
          {!!usage && (
            <div className="scroll-area mt-3 max-h-[220px] space-y-0.5 rounded-xl border border-line p-1">
              <RadioRow checked={target === null} onClick={() => setTarget(null)}>
                <span className="inline-block size-2 rounded-full border border-ink-3" /> Ohne Kategorie weiterführen
              </RadioRow>
              {others.map((c) => (
                <RadioRow key={c.id} checked={target === c.id} onClick={() => setTarget(c.id)}>
                  <CategoryDot color={c.color} /> Zu „{c.name}“ verschieben
                </RadioRow>
              ))}
            </div>
          )}
          <div className="mt-6 flex justify-end gap-2">
            <Button onClick={onClose}>Abbrechen</Button>
            <Button variant="danger" onClick={confirm} disabled={usage === null}>
              Kategorie löschen
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}

function RadioRow({ checked, onClick, children }: { checked: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onClick}
      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] ${checked ? "bg-accent-soft" : "hover:bg-surface-2"}`}
    >
      <span className={`grid size-4 shrink-0 place-items-center rounded-full border-[1.5px] ${checked ? "border-accent" : "border-ink-3"}`}>
        {checked && <span className="size-2 rounded-full bg-accent" />}
      </span>
      <span className="flex min-w-0 items-center gap-2">{children}</span>
    </button>
  );
}

// --- Daten & Sicherung ----------------------------------------------------------

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const fmtSize = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

async function afterRestore(safetyName: string) {
  const s = useStore.getState();
  await s.init();
  s.refresh();
  s.toast({ message: `Wiederhergestellt. Der vorherige Stand wurde als „${safetyName}“ gesichert.` });
}

function DataSection() {
  const info = useLive(() => api.dataInfo(), []);
  const backups = useLive(() => api.listBackups(), []);
  const toast = useStore((s) => s.toast);
  const [showAll, setShowAll] = useState(false);

  const exportDb = async () => {
    if (!isTauri) return toast({ message: "Nur in der installierten App verfügbar." });
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const stamp = new Date().toISOString().slice(0, 10);
      const path = await save({
        title: "Dailo-Sicherung speichern",
        defaultPath: `Dailo-Sicherung-${stamp}.sqlite`,
        filters: [{ name: "Dailo-Sicherung", extensions: ["sqlite"] }],
      });
      if (!path) return;
      await api.exportBackup(path);
      toast({ message: "Sicherung gespeichert." });
    } catch (e) {
      toast({ message: errorMessage(e), tone: "error" });
    }
  };

  const restore = async (path: string, label: string) => {
    const ok = await confirmDialog({
      title: "Sicherung wiederherstellen?",
      message: (
        <>
          Alle aktuellen Daten werden durch den Stand von <b className="font-medium text-ink">{label}</b> ersetzt.
          <br />
          Der jetzige Stand wird vorher automatisch gesichert, sodass du jederzeit zurück kannst.
        </>
      ),
      confirmLabel: "Wiederherstellen",
      danger: true,
    });
    if (!ok) return;
    try {
      const safety = await api.restoreBackup(path);
      await afterRestore(safety);
    } catch (e) {
      toast({ message: errorMessage(e), tone: "error" });
    }
  };

  const importDb = async () => {
    if (!isTauri) return toast({ message: "Nur in der installierten App verfügbar." });
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const path = await open({
        title: "Dailo-Sicherung auswählen",
        multiple: false,
        directory: false,
        filters: [{ name: "Dailo-Sicherung", extensions: ["sqlite", "db"] }],
      });
      if (typeof path !== "string") return;
      await restore(path, path.split("/").pop() ?? path);
    } catch (e) {
      toast({ message: errorMessage(e), tone: "error" });
    }
  };

  const list = backups ?? [];
  const visible = showAll ? list : list.slice(0, 4);

  return (
    <Section
      title="Daten & Sicherung"
      description="Alle Daten liegen ausschließlich lokal auf diesem Mac. Einmal täglich wird automatisch eine Sicherung angelegt."
    >
      <Card className="divide-y divide-line">
        <div className="px-4 py-3">
          <div className="text-[13px]">Speicherort</div>
          <div className="mt-1 flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-md bg-surface-2 px-2 py-1 font-mono text-[11.5px] text-ink-2 [user-select:text]" title={info?.dbPath}>
              {info?.dbPath ?? "…"}
            </code>
            <Button small onClick={() => api.revealInFinder(false).catch((e) => toast({ message: errorMessage(e), tone: "error" }))}>
              <FolderOpen size={14} /> Im Finder zeigen
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <Button onClick={exportDb}>
            <Download size={14} /> Sicherung exportieren …
          </Button>
          <Button onClick={importDb}>
            <Upload size={14} /> Aus Datei wiederherstellen …
          </Button>
        </div>
        <div className="px-4 py-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[13px]">Automatische Sicherungen</span>
            <button
              type="button"
              onClick={() => api.revealInFinder(true).catch(() => {})}
              className="text-[12px] text-ink-3 hover:text-ink-2"
            >
              Ordner öffnen
            </button>
          </div>
          {list.length === 0 && <div className="text-[12px] text-ink-3">Noch keine Sicherungen vorhanden.</div>}
          <div className="space-y-0.5">
            {visible.map((b) => (
              <BackupRow key={b.path} backup={b} onRestore={() => restore(b.path, fmtDate(b.modified))} />
            ))}
          </div>
          {list.length > 4 && (
            <button type="button" onClick={() => setShowAll((s) => !s)} className="mt-1.5 text-[12px] text-accent-text hover:underline">
              {showAll ? "Weniger anzeigen" : `Alle ${list.length} anzeigen`}
            </button>
          )}
        </div>
      </Card>
    </Section>
  );
}

// --- Datenschutz & Speicherplatz ---------------------------------------------------

const RETENTION: { key: string; label: string; days: number | null }[] = [
  { key: "all", label: "Für immer", days: null },
  { key: "365", label: "1 Jahr", days: 365 },
  { key: "180", label: "6 Monate", days: 180 },
  { key: "90", label: "3 Monate", days: 90 },
];
const KEEP = ["7", "14", "30", "90"];

function Segmented({ options, value, onChange, label }: { options: { key: string; label: string }[]; value: string; onChange: (k: string) => void; label: string }) {
  return (
    <div className="flex flex-wrap rounded-lg bg-surface-2 p-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          onClick={() => value !== o.key && onChange(o.key)}
          className={`h-7 rounded-md px-3 text-[12px] font-medium transition-all ${
            value === o.key ? "bg-surface text-ink shadow-card" : "text-ink-2 hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function PrivacySection() {
  const settings = useStore((s) => s.settings);
  const setLocal = useStore((s) => s.setSettingLocal);
  const toast = useStore((s) => s.toast);
  const refresh = useStore((s) => s.refresh);
  const backups = useLive(() => api.listBackups(), []);
  const retention = settings.history_retention ?? "all";
  const keep = settings.backup_keep ?? "14";
  const totalSize = (backups ?? []).reduce((a, b) => a + b.size, 0);

  const changeRetention = async (key: string) => {
    const opt = RETENTION.find((r) => r.key === key)!;
    if (opt.days !== null) {
      let count = 0;
      try {
        count = await api.retentionPreview(opt.days);
      } catch (e) {
        return toast({ message: errorMessage(e), tone: "error" });
      }
      const ok = await confirmDialog({
        title: `Verlauf nur ${opt.label} aufbewahren?`,
        message: (
          <>
            {count > 0 ? (
              <>
                <b className="font-medium text-ink">{count} {count === 1 ? "Eintrag" : "Einträge"}</b> (erledigte und übersprungene Aufgaben, Statistik-Daten und Tagesnotizen), die älter als {opt.label} sind, werden sofort und endgültig gelöscht. Die Statistik reicht danach nur noch so weit zurück.
              </>
            ) : (
              <>Aktuell ist nichts älter als {opt.label}. Ab jetzt wird Älteres automatisch gelöscht.</>
            )}
            <br />
            Offene Aufgaben werden nie gelöscht. Ältere Stände können noch in Sicherungen enthalten sein.
          </>
        ),
        confirmLabel: count > 0 ? "Löschen und übernehmen" : "Übernehmen",
        danger: count > 0,
      });
      if (!ok) return;
    }
    try {
      const removed = await api.setHistoryRetention(key);
      setLocal("history_retention", key);
      refresh();
      toast({ message: removed ? `${removed} alte Einträge gelöscht` : `Verlauf: ${opt.label}` });
    } catch (e) {
      toast({ message: errorMessage(e), tone: "error" });
    }
  };

  const changeKeep = async (k: string) => {
    try {
      await api.setBackupKeep(k);
      setLocal("backup_keep", k);
      refresh();
    } catch (e) {
      toast({ message: errorMessage(e), tone: "error" });
    }
  };

  const deleteAll = async () => {
    const ok = await confirmDialog({
      title: "Alle Sicherungen löschen?",
      message: (
        <>
          Alle {backups?.length ?? 0} Sicherungsdateien werden endgültig gelöscht. Deine aktuellen Aufgaben bleiben unverändert.
          <br />
          Ab morgen legt Dailo wieder täglich eine neue Sicherung an. Kopien in Time Machine oder exportierte Dateien sind davon nicht betroffen.
        </>
      ),
      confirmLabel: "Alle löschen",
      danger: true,
    });
    if (!ok) return;
    try {
      const n = await api.deleteAllBackups();
      refresh();
      toast({ message: `${n} ${n === 1 ? "Sicherung" : "Sicherungen"} gelöscht` });
    } catch (e) {
      toast({ message: errorMessage(e), tone: "error" });
    }
  };

  return (
    <Section title="Datenschutz & Speicherplatz" description="Lege fest, wie lange Dailo deinen Verlauf und deine Sicherungen aufbewahrt.">
      <Card className="divide-y divide-line">
        <div className="px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[13px]">Verlauf aufbewahren</div>
              <div className="text-[12px] text-ink-3">Erledigte und übersprungene Aufgaben, Statistik-Daten, Tagesnotizen</div>
            </div>
            <Segmented label="Verlauf aufbewahren" options={RETENTION} value={retention} onChange={changeRetention} />
          </div>
        </div>
        <div className="px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-[13px]">Automatische Sicherungen behalten</div>
              <div className="flex items-center gap-1.5 text-[12px] text-ink-3">
                <HardDrive size={12} />
                {backups?.length ?? 0} Sicherungen · {fmtSize(totalSize)} belegt
              </div>
            </div>
            <Segmented label="Sicherungen behalten" options={KEEP.map((k) => ({ key: k, label: `${k} Tage` }))} value={keep} onChange={changeKeep} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div>
            <div className="text-[13px]">Alle Sicherungen löschen</div>
            <div className="text-[12px] text-ink-3">Entfernt alle automatischen Sicherungen und Sicherheitskopien</div>
          </div>
          <Button small variant="default" onClick={deleteAll} disabled={!backups?.length} className="text-danger">
            <Trash size={13} /> Alle löschen
          </Button>
        </div>
        <div className="flex gap-2.5 px-4 py-3 text-[12px] leading-relaxed text-ink-3">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-ink-2" />
          <div>
            Dailo speichert nur, was du selbst einträgst, plus wann du Aufgaben erledigst und welche Daily Aufgaben verpasst wurden (für Serien und Quoten). Es gibt keine Verbindung ins Internet, kein Tracking und keine Analyse außerhalb dieses Macs. Gelöschte Inhalte werden in der Datenbankdatei überschrieben, nicht nur ausgeblendet.
          </div>
        </div>
      </Card>
    </Section>
  );
}

function BackupRow({ backup, onRestore }: { backup: BackupInfo; onRestore: () => void }) {
  return (
    <div className="group/bk -mx-2 flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-surface-2">
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] text-ink-2">{fmtDate(backup.modified)}</div>
        <div className="text-[11px] text-ink-3">
          {backup.kind === "auto" ? "Tägliche Sicherung" : "Sicherung vor Wiederherstellung/Update"} · {fmtSize(backup.size)}
        </div>
      </div>
      <Button small variant="ghost" onClick={onRestore} className="opacity-0 group-hover/bk:opacity-100 focus-visible:opacity-100">
        <RotateCcw size={13} /> Wiederherstellen
      </Button>
    </div>
  );
}

// --- Tastaturkürzel & Info -------------------------------------------------------

function Shortcuts() {
  const rows: [string, string][] = [
    ["⌘ N", "Neue Aufgabe"],
    ["⌘ 1 – 6", "Bereiche wechseln"],
    ["← →", "Vorheriger / nächster Tag (Wochenübersicht)"],
    ["↑ ↓", "Aufgabe wählen"],
    ["Leertaste", "Gewählte Aufgabe abhaken"],
    ["Enter", "Aufgabe anlegen · Aufgabe auf-/zuklappen"],
    ["⌘ →", "Gewählte Aufgabe auf morgen"],
    ["S", "Gewählte Aufgabe starten / pausieren"],
    ["⌫", "Gewählte Aufgabe löschen (mit Rückgängig)"],
    ["⌥ ↑ ↓", "Gewählte Aufgabe in der Reihenfolge verschieben"],
    ["Esc", "Eingabe oder Menü schließen"],
  ];
  return (
    <Section title="Tastaturkürzel">
      <Card className="divide-y divide-line">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-4 px-4 py-2.5 text-[13px]">
            <span className="text-ink-2">{v}</span>
            <kbd className="tabular shrink-0 rounded-md border border-line-strong bg-surface-2 px-2 py-0.5 font-sans text-[12px] text-ink-2">{k}</kbd>
          </div>
        ))}
      </Card>
    </Section>
  );
}

function About() {
  const version = useStore((s) => s.version);
  return (
    <div className="text-center text-[12px] text-ink-3">
      Dailo {version} · Deine Daten bleiben auf diesem Gerät.
    </div>
  );
}
