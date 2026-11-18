# Dailo – Anleitung

Persönliche Aufgabenplanung für macOS – Heute, die nächsten Tage, allgemeine Aufgaben und tägliche Routinen. Alle Daten bleiben lokal auf deinem Mac.

---

## 1. Installation

1. Lade `Dailo_<version>_universal.dmg` von der **Releases**-Seite dieses Repositorys herunter (rechts auf der GitHub-Startseite) und öffne sie.
2. Ziehe **Dailo** in den Ordner **Programme**.
3. **Erster Start:** Dailo ist nicht über ein (kostenpflichtiges) Apple-Entwicklerkonto signiert, deshalb blockiert macOS den ersten Start:
   - Dailo öffnen → Meldung mit **Fertig** schließen → **Systemeinstellungen → Datenschutz & Sicherheit** → ganz unten bei „Dailo wurde blockiert …“ auf **Dennoch öffnen** klicken und bestätigen.
   - Meldet macOS *„Dailo ist beschädigt und kann nicht geöffnet werden“*, liegt das nur am Download-Vermerk. Im Terminal einmalig:
     ```bash
     xattr -dr com.apple.quarantine /Applications/Dailo.app
     ```

Danach startet Dailo ganz normal per Doppelklick, über Spotlight oder das Dock.

Voraussetzung: macOS 11 (Big Sur) oder neuer – Apple-Chip (M1 und neuer) und Intel-Macs.

---

## 2. Bedienung

### Bereiche (Seitenleiste)

| Bereich | Wofür |
|---|---|
| **Heute** (⌘1) | Startansicht: alle Aufgaben des heutigen Tages, Fortschritt, unerledigte Aufgaben früherer Tage |
| **Wochenübersicht** (⌘2) | Leiste mit 7 Tagen; ein Tag anklicken zeigt seine Aufgaben. Pfeile blättern 7 Tage weiter, das Kalendersymbol springt zu einem beliebigen Datum |
| **Allgemein** (⌘3) | Aufgaben ohne festen Tag („Fahrrad reparieren“) |
| **Daily Aufgaben** (⌘4) | Tägliche Routinen verwalten |
| **Statistik** (⌘5) | Serien, Erfüllungsquote, Verlauf, Aktivitätskalender, Wochentage, Tageszeit, Kategorien, Schwierigkeit, Daily-Quoten, Ausblick |
| **Einstellungen** (⌘6) | Kategorien, Hell/Dunkel, Akzentfarbe, Datensicherung, Datenschutz |

### Aufgaben

- **Anlegen:** Titel ins Feld oben tippen → **Enter**. Das Etikett-Symbol rechts im Feld wählt eine Kategorie für neue Aufgaben.
- **Abhaken:** Kreis links anklicken. Erledigte Aufgaben wandern in den einklappbaren Bereich **Erledigt**.
- **Aufklappen:** Aufgabe anklicken. Dort bearbeitest du Titel, **Notizen**, **Unteraufgaben** (eigene Haken, per Ziehen sortierbar, Klick auf den Text zum Umbenennen), **Aufwand** und **Kategorie**.
- **Aufwand (optional):** Schwierigkeit 1–10 und geschätzte Dauer (Schnellwahl oder eigene Minuten). Erneutes Klicken auf den gewählten Wert entfernt ihn. Über jeder Liste steht die Summe der geschätzten Zeit.
- **Sortieren:** Rechts über der Liste – *Manuell*, *Kürzeste/Längste zuerst*, *Leichteste/Schwerste zuerst*, *Nach Kategorie*. Aufgaben ohne Angabe stehen am Ende. Die Einstellung gilt für alle Listen; Ziehen zum Umsortieren nur bei „Manuell“.
- **Reihenfolge:** Aufgabe mit der Maus nach oben/unten ziehen.
- **Menü `…`** (erscheint beim Darüberfahren): Verschieben, Kategorie, Löschen.
- **Löschen:** über das Menü. Unten erscheint **Rückgängig** – damit lässt sich jede gelöschte Aufgabe zurückholen.

### Verschieben vs. Kopieren

- **Verschieben** (Tagesaufgaben): Aufgabe in der Wochenübersicht auf einen Tag in der Leiste **ziehen** – oder Menü `…` → *Auf morgen* / *Anderer Tag …*. Die Aufgabe verschwindet am alten Tag und erscheint vollständig (Unteraufgaben, Notizen, Kategorie, Status) am neuen Tag. *Später erledigen* verschiebt sie in die allgemeinen Aufgaben.
- **Einplanen = Kopieren** (allgemeine Aufgaben): Aufgabe auf einen Tag in der Leiste ziehen – oder Menü `…` → *Für heute / Für morgen / Anderer Tag …*. Am Tag entsteht eine **unabhängige Kopie**; das Original bleibt in „Allgemein“ und zeigt „eingeplant: Fr 20.11.“.

### Daily Aufgaben

- Unter **Daily Aufgaben** legst du Routinen an (z. B. „Supplemente nehmen“). Jede wird ab sofort **jeden Tag automatisch als eigene Aufgabe** erstellt – gekennzeichnet mit ↻ *Daily*.
- Abhaken gilt nur für diesen einen Tag.
- **Verpasste Daily Aufgaben** (am Tag nicht erledigt) werden beim Tageswechsel entfernt und nie nachgeholt. Erledigte bleiben in der Historie.
- Schalter = pausieren/aktivieren. Änderungen an einer Vorlage gelten ab morgen; die heutige Aufgabe bleibt, wie sie ist.
- In zukünftigen Tagen der Wochenübersicht siehst du die Daily Aufgaben als gestrichelte Vorschau.

### Unerledigtes von früheren Tagen

Normale Aufgaben bleiben an ihrem Tag. In **Heute** erscheint oben dezent „Offen von früheren Tagen“ – mit **Auf heute** (einzeln) oder **Alle auf heute**.

### Tastaturkürzel

| Kürzel | Aktion |
|---|---|
| ⌘N | Neue Aufgabe |
| ⌘1 – ⌘6 | Bereich wechseln |
| ← / → | Vorheriger / nächster Tag (Wochenübersicht) |
| Enter | Aufgabe anlegen · Aufgabe auf-/zuklappen |
| Esc | Eingabe oder Menü schließen |

### Statistik

Oben wählst du den Zeitraum (7 Tage bis Gesamt). Serien gelten immer über die gesamte Zeit:

- **Aktuelle Serie:** Tage in Folge mit mindestens einer erledigten Aufgabe (ein noch laufender heutiger Tag unterbricht sie nicht).
- **Perfekte Tage:** alles Geplante erledigt, keine Daily verpasst. **Alle Dailys:** jede Daily Aufgabe erledigt.
- **Erfüllungsquote:** erledigt ÷ geplant (inkl. verpasster Daily Aufgaben) über abgeschlossene Tage.
- Dazu: Verlauf, Aktivitätskalender der letzten 12 Monate, Belastung je Wochentag, Tageszeit beim Abhaken, Kategorien, Schwierigkeit, Quote und Serie je Daily Aufgabe und ein Ausblick auf die nächsten 14 Tage. Über jede Säule fahren zeigt die genauen Werte.

**Erkenntnisse:** Ganz oben steht der *Fakt des Tages* – jeden Tag ein anderer, bevorzugt einer, den du länger nicht gesehen hast. *Neuer Fakt* zeigt sofort den nächsten, *Alle Erkenntnisse anzeigen* listet alles, was Dailo erkennt, nach Themen (Rhythmus, Planung, Routinen, Entwicklung, Aufwand, Kategorien, Rekorde, Gewohnheiten); neu erkannte sind markiert. Grundlage sind rund 50 feste Rechenregeln (`src/lib/insights.ts`), die nur dann etwas sagen, wenn genug Daten vorliegen und der Effekt deutlich ist. Keine KI, kein Internet – alles wird beim Öffnen der Statistik lokal berechnet. Gespeichert werden dafür keine zusätzlichen Daten, nur welche Kennungen (z. B. `rhythmus.chronotyp`) schon angezeigt wurden.

---

## 3. Wo liegen meine Daten?

| Was | Ort |
|---|---|
| Datenbank | `~/Library/Application Support/app.dailo.desktop/dailo.sqlite` |
| Automatische Sicherungen | `~/Library/Application Support/app.dailo.desktop/Backups/` |

(`~/Library` ist im Finder versteckt: **Gehe zu → Gehe zum Ordner …** (⇧⌘G) und den Pfad einfügen – oder in Dailo unter **Einstellungen → Daten & Sicherung → Im Finder zeigen**.)

Es werden keinerlei Daten ins Internet übertragen. Dailo funktioniert vollständig offline.

---

## 4. Datensicherung

**Automatisch:** Beim ersten Start jedes Tages legt Dailo eine Sicherung an (`dailo-auto-JJJJ-MM-TT.sqlite`). Wie viele erhalten bleiben (7/14/30/90), stellst du unter *Einstellungen → Datenschutz & Speicherplatz* ein. Dort kannst du auch **alle Sicherungen löschen**.

**Verlauf aufbewahren:** *Für immer* (Standard), *1 Jahr*, *6 Monate* oder *3 Monate*. Bei kürzeren Zeiträumen werden ältere erledigte Aufgaben und Statistik-Einträge automatisch gelöscht – vorher zeigt Dailo an, wie viele es sind. Offene Aufgaben werden nie gelöscht.

**Was wird gespeichert?** Nur, was du eingibst, plus der Zeitpunkt des Abhakens und welche Daily Aufgaben verpasst wurden (Titel + Datum, für Quoten und Serien). Gelöschte Inhalte werden in der Datenbankdatei überschrieben (`secure_delete`). Keine Internetverbindung, kein Tracking.

**Speicherbedarf (gemessen):** Selbst bei 15 Aufgaben pro Tag mit Notizen und Unteraufgaben wächst die Datenbank um etwa 2 MB pro Jahr (10 Jahre ≈ 20 MB). Jede Sicherung ist eine vollständige Kopie, 14 Sicherungen nach einem Jahr also ≈ 30 MB.

**Manuell exportieren:** Einstellungen → *Sicherung exportieren …* → Speicherort wählen (z. B. USB-Stick, iCloud Drive). Es entsteht eine einzelne `.sqlite`-Datei.

**Wiederherstellen:**
- Einstellungen → *Aus Datei wiederherstellen …* (eigene exportierte Datei) **oder** bei einer automatischen Sicherung auf *Wiederherstellen*.
- Vor jeder Wiederherstellung sichert Dailo automatisch den **aktuellen** Stand (`dailo-sicherung-…-vor-wiederherstellung.sqlite`). Du kannst also jederzeit zurück.
- Beschädigte oder fremde Dateien werden abgelehnt, ohne deine Daten anzufassen.

**Sicherheit im Alltag:** Jede Änderung wird sofort in die Datenbank geschrieben (SQLite im WAL-Modus mit vollständiger Synchronisierung). Schließen, Absturz oder Herunterfahren führen nicht zu Datenverlust. Vor künftigen Datenbank-Updates legt die App automatisch eine Sicherung an.

**Time Machine** sichert den Datenordner zusätzlich automatisch mit, sofern aktiviert.

---

## 5. Für Entwickler

Siehe [README → Selbst bauen](../README.md#selbst-bauen). Kurzfassung:

```bash
npm install
npm run tauri dev                                        # Entwicklungsmodus
npm run tauri build -- --target universal-apple-darwin   # .app + .dmg (Apple-Chip + Intel)
npm run test:rust && npm test                            # Tests
npm run build && npm run test:e2e                        # UI-Test (WebKit, Screenshots → screenshots/)
```

Struktur:

```
src-tauri/src/
  db.rs        Verbindung, Pragmas, Migrationen (PRAGMA user_version)
  repo.rs      Datenlogik + Tests (Erstellen / Verschieben / Kopieren, Daily-Erzeugung, Statistik)
  backup.rs    Automatische Sicherung, Export, Wiederherstellung + Tests
  commands.rs  Tauri-Befehle
src/
  lib/         API, Store, Datumslogik, Statistik, Erkenntnisse (insights.ts), Test-Backend (mock.ts)
  components/  Aufgabenzeile, Listen, Wochenleiste, Diagramme, Menüs, Dialoge
  views/       Heute, Woche, Allgemein, Daily, Statistik, Einstellungen
```

Neue Datenbankversion: in `db.rs` `SCHEMA_VERSION` erhöhen und einen `if version < N { … }`-Block ergänzen – bestehende Daten werden nur ergänzt, nie verworfen; vorher wird automatisch gesichert.
