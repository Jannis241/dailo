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
| **Heute** (⌘1) | Startansicht: alle Aufgaben des heutigen Tages, Fortschritt, unerledigte Aufgaben früherer Tage, Notiz zum Tag. Die Zahl daneben zeigt, was heute noch offen ist – Erledigtes und Übersprungenes zählt nicht mit |
| **Wochenübersicht** (⌘2) | Leiste mit 7 Tagen; ein Tag anklicken zeigt seine Aufgaben. Pfeile blättern 7 Tage weiter, das Kalendersymbol springt zu einem beliebigen Datum |
| **Allgemein** (⌘3) | Aufgaben ohne festen Tag („Fahrrad reparieren“) |
| **Daily Aufgaben** (⌘4) | Tägliche Routinen verwalten |
| **Statistik** (⌘5) | Serien, Erfüllungsquote, Verlauf, Aktivitätskalender, Wochentage, Tageszeit, Kategorien, Schwierigkeit, Übersprungenes & Verschobenes, Stimmung, Daily-Quoten, Ausblick |
| **Einstellungen** (⌘6) | Kategorien, Hell/Dunkel, Akzentfarbe, Datensicherung, Datenschutz |

### Aufgaben

- **Anlegen:** Titel ins Feld oben tippen → **Enter**. Das Etikett-Symbol rechts im Feld wählt eine Kategorie für neue Aufgaben – sie bleibt in allen Ansichten gewählt, bis du sie änderst oder Dailo schließt.
- **Wie früher übernehmen:** Gab es eine Aufgabe mit diesem Namen schon (Groß-/Kleinschreibung egal), schlägt Dailo sie beim Tippen unter dem Feld vor – mit Kategorie, Dauer und Schwierigkeit vom letzten Mal. **↑/↓** und **Enter** (oder ein Klick) legt die Aufgabe mit diesen Werten an, **Esc** schließt die Vorschläge, **Enter** ohne Auswahl legt sie wie gewohnt ohne Werte an. Funktioniert in *Heute*, der *Wochenübersicht* und bei *Allgemein*. Hatte die frühere Aufgabe keine Kategorie, gilt die im Feld gewählte.
- **Abhaken:** Kreis links anklicken. Erledigte Aufgaben wandern in den einklappbaren Bereich **Erledigt**.
  - Hakst du eine Aufgabe in **„Offen von früheren Tagen“** ab, zählt sie **heute** als erledigt: Sie kommt auf heute, ihr ursprünglicher Tag zählt sie als verschoben (also ehrlich als dort nicht geschafft).
  - Hakst du eine Aufgabe an einem **zukünftigen Tag** ab (vorgearbeitet), kommt sie ebenfalls auf heute und zählt heute. Umplanen in der Zukunft zählt nicht als Verschiebung.
  - Hakst du in der Wochenübersicht direkt an einem **vergangenen Tag** ab, zählt sie an diesem Tag – zum Nachtragen, wenn du sie damals erledigt, aber vergessen hast abzuhaken.
  - In beiden ersten Fällen erscheint eine Meldung mit **Rückgängig**.
- **Aufklappen:** Aufgabe anklicken. Dort bearbeitest du Titel, **Notizen**, **Unteraufgaben** (eigene Haken, per Ziehen sortierbar, Klick auf den Text zum Umbenennen), **Aufwand** und **Kategorie**.
- **Aufwand (optional):** Schwierigkeit 1–10 und geschätzte Dauer (Schnellwahl oder eigene Minuten). In der Zeile steht die **geschätzte** Dauer mit einer Uhr 🕒, die **gemessene** Zeit aus „In Arbeit“ mit einer Stoppuhr ⏱. Über der Liste eines Tages steht neben der noch geplanten Zeit, wie viel du an diesem Tag **schon geschafft** hast (✓ … geschafft): alle an diesem Tag gemessene Zeit – auch an allgemeinen Aufgaben oder Aufgaben anderer Tage, die laufende zählt live mit – plus die geschätzte Dauer abgehakter Aufgaben, an denen nie Zeit gemessen wurde. Der Tooltip zeigt, wie viel davon gemessen und wie viel geschätzt ist.
- **Welcher Tag?** Gemessene Zeit zählt an dem Tag, an dem sie gelaufen ist – eine Sitzung über Mitternacht wird aufgeteilt. Von Hand nachgetragene Zeit zählt am Tag der Aufgabe (nie in der Zukunft; bei allgemeinen Aufgaben am Tag des Nachtragens). Korrigierst du die Zeit nach unten, wird zuerst am Tag der Aufgabe, dann an den jüngsten Tagen abgezogen. Diese Regeln gelten überall – auch für Arbeitszeit, Wochenvergleich und Erkenntnisse in der Statistik. Erneutes Klicken auf den gewählten Wert entfernt ihn. Über jeder Liste steht die Summe der geschätzten Zeit.
- **Sortieren:** Rechts über der Liste – *Manuell*, *Kürzeste/Längste zuerst*, *Leichteste/Schwerste zuerst*, *Nach Kategorie*. Aufgaben ohne Angabe stehen am Ende. Die Einstellung gilt für alle Listen. Ziehen geht auch bei einer automatischen Sortierung: Dann wird die gerade angezeigte Reihenfolge in allen Listen zu deiner eigenen, nur die gezogene Aufgabe wandert an ihren neuen Platz, und die Sortierung steht danach auf „Manuell“.
- **Reihenfolge:** Aufgabe mit der Maus nach oben/unten ziehen.
- **Menü `…`** (erscheint beim Darüberfahren): Starten/Pausieren, Verschieben, Überspringen, Löschen. Die Kategorie wählst du in der aufgeklappten Aufgabe.
- **Löschen:** über das Menü. Unten erscheint **Rückgängig** – damit lässt sich jede gelöschte Aufgabe zurückholen.
- **Mehrere auf einmal:** **⌘-Klick** auf Aufgaben wählt sie einzeln aus, **⇧-Klick** alles zwischen der zuletzt angeklickten und dieser (innerhalb einer Liste). Unten erscheint eine Leiste mit *Abhaken*, *Verschieben* (bei allgemeinen Aufgaben *Einplanen*), *Überspringen* und *Löschen* – jeweils mit **Rückgängig**. **Esc**, ✕ oder ein Klick daneben hebt die Auswahl auf. Daily Aufgaben bleiben beim Verschieben an ihrem Tag.
- **Mehr als sonst?** Ist für heute deutlich mehr Zeit geplant, als du an diesem Wochentag typischerweise erledigst (laut deinen Schätzungen der letzten Wochen), steht über der Liste dezent *mehr als sonst (meist ≈ 3 h)*.

### In Arbeit & Zeitmessung

Markiere, woran du gerade arbeitest – das trennt das Jetzt vom Rest und misst nebenbei, wie lange du wirklich brauchst.

- **Starten:** ▶ in der Zeile (erscheint beim Darüberfahren) oder `…` → *Starten*. Die Aufgabe steht dann oben im Bereich **In Arbeit**, die Zeit läuft (bei geschätzter Dauer z. B. „12:30 / 45 min“). In der Seitenleiste zeigt ein kleiner Hinweis, woran du arbeitest – ein Klick springt dorthin.
- **Immer nur eine Aufgabe** ist in Arbeit. Startest du eine andere, geht die bisherige zurück in die offenen Aufgaben; ihre Zeit bleibt gespeichert.
- **Pause** (⏸ oder `…` → *Pausieren*) hält die Zeit an, die Aufgabe bleibt oben. **Weiter** setzt fort. Zurück in die Liste legst du sie, indem du sie aus „In Arbeit“ **nach unten zu den offenen Aufgaben ziehst** (die Zeile darüber wird beim Ziehen zur Ablagezone; lässt du sie auf einer Aufgabe los, landet sie genau dort) – oder über `…` → *Nicht mehr in Arbeit*.
- **Abhaken** hält die Zeit automatisch an. Auch Überspringen, Löschen oder Verschieben auf einen anderen Tag beenden „In Arbeit“.
- **Welche Aufgaben?** Aufgaben von heute (auch Daily Aufgaben) und allgemeine Aufgaben. Eine Aufgabe aus „Offen von früheren Tagen“ kommt beim Starten auf heute (der alte Tag zählt sie als verschoben). Bei einer Aufgabe eines zukünftigen Tages fragt Dailo, ob sie auf heute soll.
- **Daily über Mitternacht:** Arbeitest du an einer Daily Aufgabe über Mitternacht hinaus, bleibt sie in Arbeit und steht bei „Offen von früheren Tagen“. Hakst du sie ab, zählt sie für ihren eigenen Tag. Beendest du sie, ohne abzuhaken, gilt sie als verpasst – die gemessene Zeit bleibt in der Statistik.
- **Vergessen anzuhalten?** Die Zeit läuft auch weiter, wenn Dailo geschlossen ist. Läuft sie länger als 3 Stunden oder über Mitternacht, fragt Dailo nach: *Stimmt so, weiterlaufen* oder das tatsächliche Ende eintragen (*Ende übernehmen*, danach ist die Aufgabe pausiert).
- **Nachtragen & korrigieren:** In der aufgeklappten Aufgabe steht unter *Gearbeitete Zeit* die bisherige Zeit (mit Vergleich zur Schätzung). **Doppelklick auf die Zeit** (oder Tab + Enter) macht sie direkt bearbeitbar: Minuten („90“) oder Stunden:Minuten („1:30“), **Enter** speichert, **Esc** bricht ab. Gemessene Sitzungen bleiben dabei erhalten; gespeichert wird nur die Differenz – und nur, wenn du wirklich etwas geändert hast.
- In der Statistik zählt Arbeitszeit an dem Tag und zu der Uhrzeit, an dem du tatsächlich gearbeitet hast. Der Vergleich *Schätzung vs. Realität* nutzt die gesamte Zeit einer Aufgabe.

### Überspringen – bewusst nicht gemacht

Für Aufgaben, die du an einem Tag nicht geschafft hast und auch nicht mehr machen willst, die du aber nicht einfach löschen möchtest:

- **Menü `…` → Überspringen.** Die Aufgabe wandert in den einklappbaren Bereich **Übersprungen** unter „Erledigt“ und ist nicht mehr offen. Sie bleibt an ihrem Tag erhalten.
- **Grund (freiwillig):** Direkt danach erscheint unten eine Meldung mit *Keine Zeit · Nicht mehr nötig · Keine Lust · Anderes*. Du kannst sie einfach ignorieren. Später änderst du den Grund in der aufgeklappten Aufgabe oder über `…` → *Grund …*.
- **Rückgängig** in der Meldung, später über `…` → *Wieder öffnen*. Hakst du eine übersprungene Aufgabe doch noch ab, gilt sie als erledigt. Verschiebst du sie auf einen anderen Tag, ist sie dort wieder offen.
- **Geht bei:** Aufgaben von heute und früheren Tagen, auch bei Daily Aufgaben von heute (z. B. „Sport heute bewusst ausgelassen“).
- **Geht nicht bei:** allgemeinen Aufgaben und Aufgaben an zukünftigen Tagen. Die löschst oder verschiebst du einfach.
- **In der Statistik** zählt Übersprungenes ehrlich als *nicht geschafft*: Die Erfüllungsquote sinkt, der Tag ist nicht perfekt, und eine übersprungene Daily beendet ihre Serie. Überspringen räumt also nur die Liste auf. Im Unterschied zu einer *verpassten* Daily (einfach vergessen) wird eine übersprungene als *bewusst ausgelassen* gezählt.
- Der Fortschrittsring des Tages füllt sich für Übersprungenes grau, damit ein Tag, an dem nichts mehr offen ist, auch so aussieht.

### Verschieben zählt als nicht geschafft

Was du dir für einen Tag vorgenommen hast und dann auf später schiebst, hast du an diesem Tag nicht gemacht – auch das zählt ehrlich mit:

- Verschiebst du eine offene Aufgabe **von heute oder einem vergangenen Tag** weg (auf einen anderen Tag, mit *Auf heute* aus „Offen von früheren Tagen“ oder mit *Später erledigen* in die allgemeinen Aufgaben), bleibt am ursprünglichen Tag ein Eintrag im Bereich **Übersprungen**, z. B. „Einkaufen – Verschoben auf morgen“. Ein Klick darauf springt dorthin, wo die Aufgabe jetzt steht; ist sie dort erledigt, steht „dort erledigt“ dabei.
- Am ursprünglichen Tag zählt sie als **nicht geschafft**, am neuen Tag ganz normal – erledigst du sie dort, zählt sie dort als erledigt.
- **Umplanen in der Zukunft** (z. B. von nächstem Mittwoch auf Freitag) ist nur Planung und zählt nicht.
- **Rückgängig machen:** direkt über **Rückgängig** in der Meldung – oder jederzeit später mit **Zurückholen** am Eintrag im Bereich „Übersprungen“. Die Aufgabe steht dann wieder offen am ursprünglichen Tag, und die Verschiebung zählt nicht mehr. Wurde sie danach noch weiterverschoben (z. B. Mo → Di → Do), fallen auch diese späteren Verschiebungen weg. Eine Aufgabe, die du am neuen Tag schon erledigt hast, bleibt dort (kein Zurückholen).
- Auch Zurückschieben auf den ursprünglichen Tag entfernt den Eintrag. Wird eine Aufgabe mehrmals verschoben, zählt sie an jedem dieser Tage einzeln. Löschst du eine Aufgabe, verschwinden auch ihre Verschiebe-Einträge.
- Der Fortschrittsring zeigt Verschobenes grau („1 verschoben“), genau wie Übersprungenes.
- Verschiebungen vor Version 1.1 wurden nicht gespeichert und zählen daher nicht rückwirkend.

### Notiz zum Tag & Stimmung

- Unter den Aufgaben jedes Tages (in **Heute** und in der **Wochenübersicht**) steht die **Notiz zum Tag** – ein freies Textfeld, das beim Schreiben mitwächst. Zum Journaln, für Gedanken zum Tag oder als Erinnerung für einen zukünftigen Tag. Gespeichert wird automatisch.
- **Stimmung:** Rechts in der Notiz wählst du mit einem Klick, wie es dir ging (😞 bis 😄). Erneuter Klick entfernt sie. Nur für heute und vergangene Tage.
- **Erinnerung:** Hast du dir *im Voraus* etwas für einen Tag notiert, zeigt *Heute* an diesem Tag oben eine dezente Zeile „Für heute notiert: …“ – ein Klick springt zur Notiz.
- Tage mit Notiz sind in der Tagesleiste der Wochenübersicht mit einem kleinen Notiz-Symbol markiert.
- Der Notiztext wird **nie ausgewertet**. Für Statistik und Erkenntnisse zählt nur die Stimmung (1–5).

### Verschieben vs. Kopieren

- **Verschieben** (Tagesaufgaben): Aufgabe in der Wochenübersicht auf einen Tag in der Leiste **ziehen** – oder Menü `…` → *Auf morgen* / *Anderer Tag …*. Die Aufgabe verschwindet am alten Tag und erscheint vollständig (Unteraufgaben, Notizen, Kategorie, Status) am neuen Tag. *Später erledigen* verschiebt sie in die allgemeinen Aufgaben.
- **Einplanen = Kopieren** (allgemeine Aufgaben): Aufgabe auf einen Tag in der Leiste ziehen – oder Menü `…` → *Für heute / Für morgen / Anderer Tag …*. Am Tag entsteht eine **unabhängige Kopie**; das Original bleibt in „Allgemein“ und zeigt „eingeplant: Fr 20.11.“.

### Daily Aufgaben

- Unter **Daily Aufgaben** legst du Routinen an (z. B. „Supplemente nehmen“). Jede wird ab sofort **jeden Tag automatisch als eigene Aufgabe** erstellt – gekennzeichnet mit ↻ *Daily*.
- Abhaken gilt nur für diesen einen Tag.
- **Verpasste Daily Aufgaben** (am Tag nicht erledigt) werden beim Tageswechsel entfernt und nie nachgeholt. Erledigte bleiben in der Historie. Hattest du an einer verpassten Daily schon Zeit gemessen, bleibt diese Zeit in der Statistik erhalten.
- **Löschen:** Eine gelöschte Daily Aufgabe wird nicht mehr erstellt, ihr Verlauf (Quote, Serien) bleibt aber in der Statistik – dort mit „gelöscht“ markiert.
- Schalter = pausieren/aktivieren. Änderungen an einer Vorlage gelten ab morgen; die heutige Aufgabe bleibt, wie sie ist.
- In zukünftigen Tagen der Wochenübersicht siehst du die Daily Aufgaben als gestrichelte Vorschau.

### Unerledigtes von früheren Tagen

Normale Aufgaben bleiben an ihrem Tag. In **Heute** erscheint oben dezent „Offen von früheren Tagen“ – mit **Auf heute** (einzeln) oder **Alle auf heute**. Was du nicht mehr machen willst, räumst du mit **Alle überspringen** (oder einzeln über `…` → *Überspringen*) auf. Rückgängig ist jeweils möglich. Hakst du hier eine Aufgabe ab, zählt sie heute als erledigt (siehe *Abhaken*).

### Tastaturkürzel

| Kürzel | Aktion |
|---|---|
| ⌘N | Neue Aufgabe |
| ⌘1 – ⌘6 | Bereich wechseln (auch während du in einem Feld tippst – nichts geht verloren) |
| ← / → | Vorheriger / nächster Tag (Wochenübersicht) |
| Enter | Aufgabe anlegen · Aufgabe auf-/zuklappen |
| Esc | Eingabe, Vorschläge oder Menü schließen · Auswahl aufheben |
| ⌘-Klick / ⇧-Klick | Aufgaben auswählen (einzeln / Bereich) |

### Statistik

Oben wählst du den Zeitraum (7 Tage bis Gesamt). Serien gelten immer über die gesamte Zeit:

- **Aktuelle Serie:** Tage in Folge mit mindestens einer erledigten Aufgabe (ein noch laufender heutiger Tag unterbricht sie nicht).
- **Perfekte Tage:** alles Geplante erledigt – nichts übersprungen, nichts verschoben, keine Daily verpasst. **Alle Dailys:** jede Daily Aufgabe erledigt.
- **Erfüllungsquote:** erledigt ÷ geplant über abgeschlossene Tage. Geplant = Aufgaben des Tages + verpasste Dailys + von dort weg verschobene Aufgaben; Übersprungenes und Verschobenes zählen also als nicht geschafft.
- **Übersprungen & verschoben:** wie viel übersprungen und verschoben wurde, Anteil am Geplanten, wie viel Verschobenes später doch erledigt wurde, Gründe fürs Überspringen, Kategorien und die am häufigsten nicht gemachten Aufgaben. Verlauf und Wochentage zeigen *erledigt · übersprungen/verschoben · offen geblieben* getrennt (Details im Tooltip), die Daily-Tabelle nennt bewusst ausgelassene Tage.
- **Stimmung:** Durchschnitt, Verteilung und deine Erfüllungsquote an guten im Vergleich zu schlechten Tagen.
- **Wochenvergleich:** diese Woche (Montag bis heute) gegenüber denselben Tagen der Vorwoche – erledigt, Erfüllungsquote, Arbeitszeit, nicht geschafft.
- **Arbeitszeit** (aus „In Arbeit“): gearbeitete Stunden im Verlauf, Ø pro Arbeitstag, Anzahl und Länge der Fokus-Sitzungen (ab 1 Minute), Aufteilung nach Kategorie, Arbeitszeit nach Uhrzeit (mit deiner Kernzeit) und je Wochentag sowie wie oft du eine Aufgabe unterbrichst.
- **Schätzung vs. Realität:** für erledigte Aufgaben mit geschätzter Dauer und gemessener Zeit – wie lange du typischerweise im Verhältnis zur Schätzung brauchst (Median, z. B. „1,3×“), wie oft du gut schätzt (±25 %), aufgeteilt nach Schwierigkeit und Kategorie, und welche Aufgaben am stärksten unterschätzt wurden. Darunter **Planung vs. Arbeit:** geplante gegenüber tatsächlich gearbeiteter Zeit an Tagen, an denen du Zeit gemessen hast.
- **Liegezeit:** wie lange Aufgaben vom Anlegen bis zum Erledigen brauchen (typisch, Anteil am selben Tag, allgemeine Aufgaben) und welche offenen am längsten warten.
- **Persönliche Rekorde:** meiste Aufgaben an einem Tag und in einer Woche, meiste Arbeitszeit an einem Tag, längste Fokus-Sitzung.
- **Rückblick:** die letzte abgeschlossene Woche (Mo–So) oder der letzte Monat im Vergleich zum Abschnitt davor – erledigt, Quote, Arbeitszeit, perfekte Tage, bester Tag, häufigste Kategorie, Stimmung.
- **Wiederkehrende Aufgaben:** Aufgaben (ohne Dailys), die du immer wieder erledigst – wie oft, in welchem Rhythmus (z. B. „etwa alle 3 Tage“), wann zuletzt, ob sie schon eingeplant ist oder *wieder dran* wäre, dazu geschätzte gegenüber gemessener Dauer.
- **Zufluss & Erledigt:** neu angelegte gegenüber erledigten Aufgaben im Verlauf, ob deine Liste wächst oder schrumpft, und wie sich die offenen allgemeinen Aufgaben entwickeln.
- **Kategorien:** als Summe oder (Umschalter *Verlauf*) gestapelt über die Zeit – so siehst du, wie sich deine Schwerpunkte verschieben.
- **Stimmung im letzten Jahr:** ein Kalender mit einem Feld pro Tag (warm = schlecht, grau = okay, blau = gut).
- **Wie lange Offenes schon wartet:** offene allgemeine und liegen gebliebene Aufgaben nach Alter (bis 1 Woche, 1–4 Wochen, 1–3 Monate, über 3 Monate).
- Dazu: Verlauf, Aktivitätskalender der letzten 12 Monate, Belastung je Wochentag, Tageszeit beim Abhaken, Kategorien, Schwierigkeit, Quote, Serie und Ø Zeit (mit Trend) je Daily Aufgabe und ein Ausblick auf die nächsten 14 Tage. Über jede Säule fahren zeigt die genauen Werte.

**Erkenntnisse:** Ganz oben steht der *Fakt des Tages* – jeden Tag ein anderer, bevorzugt einer, den du länger nicht gesehen hast. *Neuer Fakt* zeigt sofort den nächsten, *Alle Erkenntnisse anzeigen* listet alles, was Dailo erkennt, nach Themen (Rhythmus, Planung, Routinen, Entwicklung, Aufwand, Kategorien, Rekorde, Gewohnheiten, Übersprungen & verschoben, Stimmung, Zeit & Fokus); neu erkannte sind markiert. Beispiele: „Lange Aufgaben überspringst du dreimal so oft“, „Meistens fehlt die Zeit“, „Am häufigsten aufgeschoben: Bericht schreiben“, „Aufgeschoben ist nicht aufgehoben“ (wie viel Verschobenes du später erledigst), „Freitags schiebst du am meisten auf“, „Gute Tage, starke Tage“, „Mit Sport geht's dir besser“, „Volle Tage drücken die Stimmung“, „Du brauchst 1,3× so lange wie geschätzt“, „Schweres unterschätzt du“, „Deine Kernzeit: 9–12 Uhr“, „Unterbrechen kostet Zeit“, „Du nimmst dir oft zu viel vor“, „Gym ist wieder dran“, „Gym dauert gemessen 1,5 Stunden statt 1 Stunde“, „Deine Tageskapazität: ≈ 3 Stunden“ oder „Deine Liste wächst“. Grundlage sind rund 95 feste Rechenregeln (`src/lib/insights.ts`), die nur dann etwas sagen, wenn genug Daten vorliegen und der Effekt deutlich ist. Keine KI, kein Internet – alles wird beim Öffnen der Statistik lokal berechnet. Gespeichert werden dafür keine zusätzlichen Daten, nur welche Kennungen (z. B. `rhythmus.chronotyp`) schon angezeigt wurden.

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

**Verlauf aufbewahren:** *Für immer* (Standard), *1 Jahr*, *6 Monate* oder *3 Monate*. Bei kürzeren Zeiträumen werden ältere erledigte und übersprungene Aufgaben, Statistik-Einträge (auch Verschiebungen) und Tagesnotizen samt Stimmung automatisch gelöscht – vorher zeigt Dailo an, wie viele es sind. Offene Aufgaben und Notizen für zukünftige Tage werden nie gelöscht.

**Was wird gespeichert?** Nur, was du eingibst (inkl. Tagesnotizen und Stimmung), plus der Zeitpunkt des Abhakens bzw. Überspringens (mit dem freiwilligen Grund), Beginn und Ende deiner Arbeitssitzungen (nur wenn du „In Arbeit“ nutzt), von welchem Tag eine Aufgabe weg verschoben wurde und welche Daily Aufgaben verpasst wurden (Titel + Datum, für Quoten und Serien). Gelöschte Inhalte werden in der Datenbankdatei überschrieben (`secure_delete`). Keine Internetverbindung, kein Tracking.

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
