# Dailo – Anleitung

Persönliche Aufgabenplanung für macOS – Heute, die nächsten Tage, allgemeine Aufgaben und Routinen. Alle Daten bleiben lokal auf deinem Mac.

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
| **Wochenübersicht** (⌘2) | Die 7 Tage der Leiste untereinander, jeder mit seinen offenen Aufgaben. Ein Tag in der Leiste springt zu ihm, ein Klick auf den Tageskopf öffnet ihn mit allem. Pfeile blättern 7 Tage weiter, das Kalendersymbol springt zu einem beliebigen Datum |
| **Allgemein** (⌘3) | Aufgaben ohne festen Tag („Fahrrad reparieren“) |
| **Routinen** (⌘4) | Routinen verwalten – jeden Tag oder an festen Wochentagen |
| **Statistik** (⌘5) | Serien, Erfüllungsquote, Verlauf, Aktivitätskalender, Wochentage, Tageszeit, Kategorien, Schwierigkeit, Übersprungenes & Verschobenes, Stimmung, Routinen-Quoten, Ausblick |
| **Einstellungen** (⌘6) | Hell/Dunkel, Akzentfarbe, ab wann „Tag abschließen“ erscheint, Kategorien, Datensicherung, Datenschutz |

### Aufgaben

- **Anlegen:** Titel ins Feld oben tippen → **Enter**. Das Etikett-Symbol rechts im Feld wählt eine Kategorie für neue Aufgaben – sie bleibt in allen Ansichten gewählt, bis du sie änderst oder Dailo schließt. Ganz unten in dieser Auswahl (und bei den Kategorien einer aufgeklappten Aufgabe unter **+ Neu**) legst du eine neue Kategorie direkt an: Name tippen, **Enter** – die Farbe wählt Dailo (änderbar in den Einstellungen).
- **Wo die neue Aufgabe landet:** direkt unter dem Feld, ganz oben in der Liste – in Heute, an einem geöffneten Tag und in Allgemein. Tippst du mehrere hintereinander (ohne das Feld zu verlassen; eine Kategorie zwischendurch zu wählen zählt nicht als Verlassen), bleiben sie in deiner Reihenfolge: A, B, C stehen auch so da. Verlässt du das Feld, beginnt die nächste wieder ganz oben. In der Wochenliste steht das Feld unter dem Tag – dort kommt die neue Aufgabe hinter die eigenen Aufgaben des Tages (über die Routinen).
- **Wie früher übernehmen:** Gab es eine Aufgabe mit diesem Namen schon (Groß-/Kleinschreibung egal), schlägt Dailo sie beim Tippen unter dem Feld vor – mit Kategorie, Schwierigkeit und Dauer vom letzten Mal. Hast du die Zeit bei dieser Aufgabe schon mindestens zweimal gemessen („In Arbeit“), nimmt Dailo statt der alten Schätzung den **Durchschnitt der letzten (bis zu 5) gemessenen Male**, auf 5 Minuten gerundet – im Vorschlag steht dann z. B. „1 h 30 · Ø gemessen (4×)“. Ändern kannst du die Dauer danach wie immer in der Aufgabe. **↑/↓** und **Enter** (oder ein Klick) legt die Aufgabe mit diesen Werten an, **Esc** schließt die Vorschläge, **Enter** ohne Auswahl legt sie wie gewohnt ohne Werte an. Funktioniert in *Heute*, der *Wochenübersicht* und bei *Allgemein*. Hatte die frühere Aufgabe keine Kategorie, gilt die im Feld gewählte.
- **Abhaken:** Kreis links anklicken. Erledigte Aufgaben wandern in den einklappbaren Bereich **Erledigt**.
  - Hakst du eine Aufgabe in **„Offen von früheren Tagen“** ab, zählt sie **heute** als erledigt: Sie kommt auf heute, ihr ursprünglicher Tag zählt sie als verschoben (also ehrlich als dort nicht geschafft).
  - Hakst du eine Aufgabe an einem **zukünftigen Tag** ab (vorgearbeitet), kommt sie ebenfalls auf heute und zählt heute. Umplanen in der Zukunft zählt nicht als Verschiebung.
  - Hakst du in der Wochenübersicht direkt an einem **vergangenen Tag** ab, zählt sie an diesem Tag – zum Nachtragen, wenn du sie damals erledigt, aber vergessen hast abzuhaken.
  - In beiden ersten Fällen erscheint eine Meldung mit **Rückgängig**.
- **Die Liste:** Aufgaben stehen als ruhige Zeilen mit feiner Trennlinie; eine Karte wird daraus erst beim Aufklappen (und für die Aufgabe „In Arbeit“). Unter dem Namen stehen – falls vorhanden – Routine, Kategorie, geschätzte Dauer 🕒, gemessene Zeit ⏱, Unteraufgaben (z. B. 1/3) und ein Symbol für Notizen. Die Schwierigkeit steht nur in der aufgeklappten Aufgabe.
- **Aufklappen & zuklappen:** Aufgabe anklicken – auch ein Klick auf den Namen klappt nur auf oder zu. Aufgeklappt bearbeitest du **Notizen**, **Unteraufgaben** (eigene Haken, per Ziehen sortierbar), die **gearbeitete Zeit** und unter **Aufwand & Kategorie** Schwierigkeit, Dauer und Kategorie.
- **Umbenennen = Doppelklick:** Doppelklick auf den Namen einer Aufgabe, einer Unteraufgabe, einer Routine oder auf die gearbeitete Zeit macht den Text bearbeitbar. **Enter** speichert, **Esc** bricht ab. (Per Tastatur: Tab bis zum Namen, dann Enter.)
- **Aufwand (optional):** Schwierigkeit in 5 Stufen (*sehr leicht, leicht, mittel, schwer, sehr schwer*) und geschätzte Dauer (Schnellwahl oder eigene Minuten). Erneutes Klicken auf einen gewählten Wert entfernt ihn. Frühere Werte von 1–10 wurden beim Update auf Version 1.5 umgerechnet (1–2 → 1, 3–4 → 2, 5–6 → 3, 7–8 → 4, 9–10 → 5).
- **Zeile über der Liste:** wie viele Aufgaben offen sind, ihre geschätzte Dauer (z. B. „≈ 2 h 30 min · 2 ohne Dauer“ – die Summe enthält nur Aufgaben mit Dauer) und wie viel du an diesem Tag **schon geschafft** hast (✓ … geschafft): alle an diesem Tag gemessene Zeit – auch an allgemeinen Aufgaben oder Aufgaben anderer Tage, die laufende zählt live mit – plus die geschätzte Dauer abgehakter Aufgaben, an denen nie Zeit gemessen wurde. Der Tooltip zeigt, wie viel davon gemessen und wie viel geschätzt ist.
- **Realistisch:** Hast du schon mindestens 8 Aufgaben mit Schätzung erledigt und dabei die Zeit gemessen, kennt Dailo deinen persönlichen **Schätzfaktor** (Median aus gemessen ÷ geschätzt, über die letzten 100). Weicht er spürbar ab (mehr als ±10 %), steht neben der geplanten Zeit „realistisch ≈ …“ – z. B. bei 1,3× aus 2 h 30 realistisch ≈ 3 h 15. Gilt für heute und künftige Tage.
- **Welcher Tag?** Gemessene Zeit zählt an dem Tag, an dem sie gelaufen ist – eine Sitzung über Mitternacht wird aufgeteilt. Von Hand nachgetragene Zeit zählt am Tag der Aufgabe (nie in der Zukunft; bei allgemeinen Aufgaben am Tag des Nachtragens). Korrigierst du die Zeit nach unten, wird zuerst am Tag der Aufgabe, dann an den jüngsten Tagen abgezogen. Diese Regeln gelten überall – auch für Arbeitszeit, Wochenvergleich und Erkenntnisse in der Statistik.
- **Sortieren:** Rechts über der Liste – *Manuell*, *Kürzeste/Längste zuerst*, *Leichteste/Schwerste zuerst*, *Nach Kategorie*. Aufgaben ohne Angabe stehen am Ende. Die Einstellung gilt für alle Listen. Ziehen geht auch bei einer automatischen Sortierung: Dann wird die gerade angezeigte Reihenfolge in allen Listen zu deiner eigenen, nur die gezogene Aufgabe wandert an ihren neuen Platz, und die Sortierung steht danach auf „Manuell“.
- **Reihenfolge:** Aufgabe mit der Maus nach oben/unten ziehen.
- **Menü:** **Rechtsklick** auf eine Aufgabe (oder `…`, erscheint beim Darüberfahren): *Auf heute / Auf morgen*, **Auch morgen**, *Woanders hin …*, *Überspringen*, *Löschen* – bei einer Aufgabe in Arbeit zusätzlich *Nicht mehr in Arbeit*. Starten und Pausieren gehen direkt in der Zeile (▶ / ⏸).
- **Tastatur:** **↑/↓** wählt eine Aufgabe (ohne Auswahl: die erste bzw. letzte), **Leertaste** hakt sie ab, **Enter** klappt auf/zu, **⌘→** verschiebt auf morgen (bei allgemeinen Aufgaben: für morgen einplanen), **S** startet oder pausiert, **⌫** löscht (mit Rückgängig), **⌥↑/⌥↓** schiebt sie in der Reihenfolge nach oben/unten. Danach ist automatisch die nächste Aufgabe gewählt.
- **Löschen:** über das Menü. Unten erscheint **Rückgängig** – damit lässt sich jede gelöschte Aufgabe zurückholen.
- **Mehrere auf einmal:** **⌘-Klick** auf Aufgaben wählt sie einzeln aus, **⇧-Klick** alles zwischen der zuletzt angeklickten und dieser (innerhalb einer Liste). Unten erscheint eine Leiste mit *Abhaken*, *Verschieben* (bei allgemeinen Aufgaben *Einplanen*; mit *Auch morgen* und *Woanders hin …*), *Überspringen* und *Löschen* – jeweils mit **Rückgängig**. **Esc**, ✕ oder ein Klick daneben hebt die Auswahl auf. Routinen bleiben beim Verschieben an ihrem Tag.
- **Mehr als sonst?** Ist für heute deutlich mehr Zeit geplant, als du an diesem Wochentag typischerweise erledigst (laut deinen Schätzungen der letzten Wochen), steht über der Liste dezent *mehr als sonst (meist ≈ 3 h)*. In der Tagesleiste (Wochenübersicht, Allgemein) bekommen heute und künftige Tage, für die das gilt, ein kleines Tacho-Symbol oben links. Verglichen wird dabei Geschätztes mit Geschätztem – der Schätzfaktor fließt hier bewusst nicht ein, sonst würde er doppelt zählen.

### In Arbeit & Zeitmessung

Markiere, woran du gerade arbeitest – das trennt das Jetzt vom Rest und misst nebenbei, wie lange du wirklich brauchst.

- **Starten:** ▶ in der Zeile (erscheint beim Darüberfahren) oder `…` → *Starten*. Die Aufgabe steht dann oben im Bereich **In Arbeit**, die Zeit läuft (bei geschätzter Dauer z. B. „12:30 / 45 min“). In der Seitenleiste zeigt ein kleiner Hinweis, woran du arbeitest – ein Klick springt dorthin.
- **Immer nur eine Aufgabe** ist in Arbeit. Startest du eine andere, geht die bisherige zurück in die offenen Aufgaben; ihre Zeit bleibt gespeichert.
- **Pause** (⏸ oder `…` → *Pausieren*) hält die Zeit an, die Aufgabe bleibt oben. **Weiter** setzt fort. Zurück in die Liste legst du sie, indem du sie aus „In Arbeit“ **nach unten zu den offenen Aufgaben ziehst** (die Zeile darüber wird beim Ziehen zur Ablagezone; lässt du sie auf einer Aufgabe los, landet sie genau dort) – oder über `…` → *Nicht mehr in Arbeit*.
- **Abhaken** hält die Zeit automatisch an. Auch Überspringen, Löschen oder Verschieben auf einen anderen Tag beenden „In Arbeit“.
- **Welche Aufgaben?** Aufgaben von heute (auch Routinen) und allgemeine Aufgaben. Eine Aufgabe aus „Offen von früheren Tagen“ kommt beim Starten auf heute (der alte Tag zählt sie als verschoben). Bei einer Aufgabe eines zukünftigen Tages fragt Dailo, ob sie auf heute soll.
- **Routine über Mitternacht:** Arbeitest du an einer Routine über Mitternacht hinaus, bleibt sie in Arbeit und steht bei „Offen von früheren Tagen“. Hakst du sie ab, zählt sie für ihren eigenen Tag. Beendest du sie, ohne abzuhaken, gilt sie als verpasst – die gemessene Zeit bleibt in der Statistik.
- **Vergessen anzuhalten?** Die Zeit läuft auch weiter, wenn Dailo geschlossen ist. Läuft sie länger als 3 Stunden oder über Mitternacht, fragt Dailo nach: *Stimmt so, weiterlaufen* oder das tatsächliche Ende eintragen (*Ende übernehmen*, danach ist die Aufgabe pausiert).
- **Nachtragen & korrigieren:** In der aufgeklappten Aufgabe steht unter *Gearbeitete Zeit* die bisherige Zeit (mit Vergleich zur Schätzung). **Doppelklick auf die Zeit** (oder Tab + Enter) macht sie direkt bearbeitbar: Minuten („90“) oder Stunden:Minuten („1:30“), **Enter** speichert, **Esc** bricht ab. Gemessene Sitzungen bleiben dabei erhalten; gespeichert wird nur die Differenz – und nur, wenn du wirklich etwas geändert hast.
- In der Statistik zählt Arbeitszeit an dem Tag und zu der Uhrzeit, an dem du tatsächlich gearbeitet hast. Der Vergleich *Schätzung vs. Realität* nutzt die gesamte Zeit einer Aufgabe.

### Überspringen – bewusst nicht gemacht

Für Aufgaben, die du an einem Tag nicht geschafft hast und auch nicht mehr machen willst, die du aber nicht einfach löschen möchtest:

- **Menü `…` → Überspringen.** Die Aufgabe wandert in den einklappbaren Bereich **Nicht gemacht** unter „Erledigt“ und ist nicht mehr offen. Sie bleibt an ihrem Tag erhalten.
- **Grund (freiwillig):** Direkt danach erscheint unten eine Meldung mit *Keine Zeit · Nicht mehr nötig · Keine Lust · Anderes*. Du kannst sie einfach ignorieren. Später änderst du den Grund in der aufgeklappten Aufgabe oder über `…` → *Grund …*.
- **Rückgängig** in der Meldung, später über `…` → *Wieder öffnen*. Hakst du eine übersprungene Aufgabe doch noch ab, gilt sie als erledigt. Verschiebst du sie auf einen anderen Tag, ist sie dort wieder offen.
- **Geht bei:** Aufgaben von heute und früheren Tagen, auch bei Routinen von heute (z. B. „Sport heute bewusst ausgelassen“).
- **Geht nicht bei:** allgemeinen Aufgaben und Aufgaben an zukünftigen Tagen. Die löschst oder verschiebst du einfach.
- **In der Statistik** zählt Übersprungenes ehrlich als *nicht geschafft*: Die Erfüllungsquote sinkt, der Tag ist nicht perfekt, und eine übersprungene Routine beendet ihre Serie. Überspringen räumt also nur die Liste auf. Im Unterschied zu einer *verpassten* Routine (einfach vergessen) wird eine übersprungene als *bewusst ausgelassen* gezählt.
- Der Fortschrittsring des Tages füllt sich für Übersprungenes grau, damit ein Tag, an dem nichts mehr offen ist, auch so aussieht.

### Verschieben zählt als nicht geschafft

Was du dir für einen Tag vorgenommen hast und dann auf später schiebst, hast du an diesem Tag nicht gemacht – auch das zählt ehrlich mit:

- Verschiebst du eine offene Aufgabe **von heute oder einem vergangenen Tag** weg (auf einen anderen Tag, mit *Auf heute* aus „Offen von früheren Tagen“ oder über *Woanders hin … → Allgemein* in die allgemeinen Aufgaben), bleibt am ursprünglichen Tag ein Eintrag im Bereich **Nicht gemacht**, z. B. „Einkaufen – Verschoben auf morgen“. Ein Klick darauf springt dorthin, wo die Aufgabe jetzt steht; ist sie dort erledigt, steht „dort erledigt“ dabei.
- Am ursprünglichen Tag zählt sie als **nicht geschafft**, am neuen Tag ganz normal – erledigst du sie dort, zählt sie dort als erledigt.
- **Umplanen in der Zukunft** (z. B. von nächstem Mittwoch auf Freitag) ist nur Planung und zählt nicht.
- **Schon zum dritten Mal?** Schiebst du eine Aufgabe zum dritten Mal von einem begonnenen Tag weg, fragt die Meldung einmalig: *Schon 3× verschoben – lieber bewusst überspringen?* **Überspringen** holt sie an ihren Tag zurück und überspringt sie dort (zählt dort ehrlich als nicht gemacht). Ignorierst du die Frage, bleibt sie verschoben.
- **Rückgängig machen:** direkt über **Rückgängig** in der Meldung – oder jederzeit später mit **Zurückholen** am Eintrag im Bereich „Nicht gemacht“. Die Aufgabe steht dann wieder offen am ursprünglichen Tag, und die Verschiebung zählt nicht mehr. Wurde sie danach noch weiterverschoben (z. B. Mo → Di → Do), fallen auch diese späteren Verschiebungen weg. Eine Aufgabe, die du am neuen Tag schon erledigt hast, bleibt dort (kein Zurückholen).
- Auch Zurückschieben auf den ursprünglichen Tag entfernt den Eintrag. Wird eine Aufgabe mehrmals verschoben, zählt sie an jedem dieser Tage einzeln. Löschst du eine Aufgabe, verschwinden auch ihre Verschiebe-Einträge.
- Der Fortschrittsring zeigt Verschobenes grau („1 verschoben“), genau wie Übersprungenes.
- Verschiebungen vor Version 1.1 wurden nicht gespeichert und zählen daher nicht rückwirkend.

### Notiz zum Tag & Stimmung

- Unter den Aufgaben jedes Tages (in **Heute** und in der **Wochenübersicht**) steht die **Notiz zum Tag** – ein freies Textfeld, das beim Schreiben mitwächst. Zum Journaln, für Gedanken zum Tag oder als Erinnerung für einen zukünftigen Tag. Gespeichert wird automatisch.
- **Stimmung:** Rechts in der Notiz wählst du mit einem Klick, wie es dir ging (😞 bis 😄). Erneuter Klick entfernt sie. Nur für heute und vergangene Tage.
- **Erinnerung:** Hast du dir *im Voraus* etwas für einen Tag notiert, zeigt *Heute* an diesem Tag oben eine dezente Zeile „Für heute notiert: …“ – ein Klick springt zur Notiz.
- Tage mit Notiz sind in der Tagesleiste der Wochenübersicht mit einem kleinen Notiz-Symbol markiert.
- Der Notiztext wird **nie ausgewertet**. Für Statistik und Erkenntnisse zählt nur die Stimmung (1–5).

### Tag abschließen

Abends an einer Stelle entscheiden, was mit Offenem passiert – ohne Zwang, ohne Mitteilung.

- **Wann:** Ab **20 Uhr** steht oben in *Heute* der Knopf **Tag abschließen**, solange noch etwas offen ist oder die Stimmung fehlt. Die Uhrzeit änderst du unter *Einstellungen → Darstellung* (16–23 Uhr).
- **Die Karte** zeigt jede offene Aufgabe mit **Morgen · Überspringen · Allgemein** – dieselben Aktionen wie im Menü, sie zählen auch genauso (Morgen und Allgemein heute als verschoben, Überspringen als bewusst nicht gemacht). Routinen haben nur *Überspringen*; lässt du sie offen, gelten sie um Mitternacht wie bisher als verpasst. Nach einem Klick steht dort z. B. „→ morgen“ mit **Rückgängig**. *Alle auf morgen* verschiebt alle übrigen Aufgaben auf einmal.
- Darunter stehen **Stimmung und Notiz zum Tag** – dieselben wie unten in Heute. Beides kannst du jederzeit auch ohne die Karte eintragen.
- Was du nicht anfasst, bleibt offen und steht morgen wie gewohnt bei „Offen von früheren Tagen“. Gespeichert wird nichts zusätzlich.

### Woanders hin: verschieben oder kopieren

Es gibt nur zwei Fragen: **Wohin?** (ein Tag oder *Allgemein*) und **Bleibt sie auch hier?**

- **Auf morgen** verschiebt eine Tagesaufgabe; **Auch morgen** legt eine Kopie auf morgen – die Aufgabe bleibt heute ganz normal offen (z. B. etwas, das du heute und morgen machst).
- **Woanders hin …** öffnet die Ziel-Auswahl: *Heute*, *Morgen*, ein Tag im Kalender oder **Allgemein** (ohne Tag). Das Häkchen **Auch hier behalten** entscheidet: aus = verschieben, an = kopieren. Bei Tagesaufgaben ist es aus, bei allgemeinen Aufgaben an („In Allgemein behalten“) – so wird eine allgemeine Aufgabe eingeplant und bleibt in Allgemein. Nimmst du das Häkchen weg, wandert sie ganz auf den Tag.
- **Ziehen:** In der Wochenübersicht eine Aufgabe auf einen anderen Tag der Liste, auf einen Tag in der Leiste oder auf das Feld **Allgemein** (📥, hinter den Tagen) ziehen = verschieben. Innerhalb eines Tages ändert Ziehen die Reihenfolge. **Mit gedrückter ⌥-Taste** wird – wie im Finder – kopiert; die gezogene Aufgabe zeigt dann „+ Kopie“. In *Allgemein* legt Ziehen auf einen Tag immer eine Kopie an (einplanen).
- **Eine Kopie** ist eine neue, offene Aufgabe mit Titel, Notizen, Kategorie, Aufwand und Unteraufgaben (alle unerledigt) – ohne gemessene Zeit. Das Original zeigt „eingeplant: Fr 20.11.“.
- **Eingeplante Kopie erledigt:** Steht das Original noch offen in *Allgemein*, fragt eine Meldung *Auch „…“ in Allgemein abhaken?* – **Abhaken** erledigt es dort auch. Ignorierst du sie, bleibt das Original offen (für Aufgaben, die über mehrere Tage gehen).
- **Verschieben** nimmt alles mit (Unteraufgaben, Notizen, Status, Zeit). Von einem schon begonnenen Tag weg zählt es dort als nicht geschafft (siehe oben) – Kopieren dagegen nicht.

### Routinen

- Unter **Routinen** („Deine Routinen“) legst du Routinen an (z. B. „Supplemente nehmen“). Jede wird ab sofort **automatisch als eigene Aufgabe** erstellt – gekennzeichnet mit ↻ *Routine*.
- **Wochentage:** In der aufgeklappten Routine wählst du unter *Wochentage*, an welchen Tagen sie erscheint (Standard: jeden Tag; mindestens ein Tag bleibt gewählt). An der Routine steht dann z. B. „Mo · Mi · Fr“ oder „Mo–Fr“. Wie jede Änderung an einer Vorlage gilt das ab morgen – die heutige Aufgabe bleibt.
- **Quote und Serien zählen nur geplante Tage:** Ein Wochentag, an dem die Routine nicht dran ist, unterbricht ihre Serie nicht – und auch ein pausierter Zeitraum nicht. Ein geplanter, aber verpasster oder übersprungener Tag beendet sie. Dasselbe gilt für die Serie *Alle Routinen*.
- **Aus der Statistik:** Unter *Wiederkehrende Aufgaben* steht beim Darüberfahren **Als Routine anlegen** – das legt eine Routine mit Titel, Kategorie und Dauer (gemessen, sonst geschätzt) an und öffnet sie, damit du die Wochentage wählst. Die erste Aufgabe dazu erscheint sofort heute.
- Abhaken gilt nur für diesen einen Tag.
- **Verpasste Routinen** (am Tag nicht erledigt) werden beim Tageswechsel entfernt und nie nachgeholt. Erledigte bleiben in der Historie. Hattest du an einer verpassten Routine schon Zeit gemessen, bleibt diese Zeit in der Statistik erhalten.
- **Vorlage ändern:** Klick auf das Etikett **↻ Routine** an der Aufgabe öffnet direkt ihre Vorlage.
- **Löschen:** Eine gelöschte Routine wird nicht mehr erstellt, ihr Verlauf (Quote, Serien) bleibt aber in der Statistik – dort mit „gelöscht“ markiert.
- Schalter = pausieren/aktivieren. Änderungen an einer Vorlage gelten ab morgen; die heutige Aufgabe bleibt, wie sie ist.
- An zukünftigen Tagen der Wochenübersicht steht eine eingeklappte Zeile „↻ 3 Routinen“ (nur die, die an diesem Wochentag dran sind) – ein Klick zeigt die Vorschau.

### Unerledigtes von früheren Tagen

Normale Aufgaben bleiben an ihrem Tag. In **Heute** erscheint oben dezent „Offen von früheren Tagen“ – mit **Auf heute** (einzeln) oder **Alle auf heute**. Was du nicht mehr machen willst, räumst du mit **Alle überspringen** (oder einzeln über `…` → *Überspringen*) auf. Rückgängig ist jeweils möglich. Hakst du hier eine Aufgabe ab, zählt sie heute als erledigt (siehe *Abhaken*).

### Tastaturkürzel

| Kürzel | Aktion |
|---|---|
| ⌘N | Neue Aufgabe |
| ⌘1 – ⌘6 | Bereich wechseln (auch während du in einem Feld tippst – nichts geht verloren) |
| ← / → | Vorheriger / nächster Tag (Wochenübersicht) |
| ↑ / ↓ | Aufgabe wählen |
| Leertaste | Gewählte Aufgabe abhaken |
| ⌘→ | Gewählte Aufgabe auf morgen |
| S | Gewählte Aufgabe starten / pausieren |
| ⌫ | Gewählte Aufgabe löschen (mit Rückgängig) |
| ⌥↑ / ⌥↓ | Gewählte Aufgabe in der Reihenfolge verschieben |
| Enter | Aufgabe anlegen · Aufgabe auf-/zuklappen |
| Esc | Eingabe, Vorschläge oder Menü schließen · Auswahl aufheben |
| ⌘-Klick / ⇧-Klick | Aufgaben auswählen (einzeln / Bereich) |
| Doppelklick | Namen, Unteraufgabe oder Zeit bearbeiten |
| Rechtsklick | Menü einer Aufgabe |
| ⌥ beim Ziehen | Kopieren statt verschieben |

### Statistik

Oben wählst du den Zeitraum (7 Tage bis Gesamt). Serien gelten immer über die gesamte Zeit:

- **Aktuelle Serie:** Tage in Folge mit mindestens einer erledigten Aufgabe (ein noch laufender heutiger Tag unterbricht sie nicht).
- **Perfekte Tage:** alles Geplante erledigt – nichts übersprungen, nichts verschoben, keine Routine verpasst. **Alle Routinen:** jede Routine erledigt – die Serie zählt nur Tage, an denen Routinen geplant waren.
- **Erfüllungsquote:** erledigt ÷ geplant über abgeschlossene Tage. Geplant = Aufgaben des Tages + verpasste Routinen + von dort weg verschobene Aufgaben; Übersprungenes und Verschobenes zählen also als nicht geschafft.
- **Übersprungen & verschoben:** wie viel übersprungen und verschoben wurde, Anteil am Geplanten, wie viel Verschobenes später doch erledigt wurde, Gründe fürs Überspringen, Kategorien und die am häufigsten nicht gemachten Aufgaben. Verlauf und Wochentage zeigen *erledigt · übersprungen/verschoben · offen geblieben* getrennt (Details im Tooltip), die Routinen-Tabelle nennt bewusst ausgelassene Tage.
- **Stimmung:** Durchschnitt, Verteilung und deine Erfüllungsquote an guten im Vergleich zu schlechten Tagen.
- **Wochenvergleich:** diese Woche (Montag bis heute) gegenüber denselben Tagen der Vorwoche – erledigt, Erfüllungsquote, Arbeitszeit, nicht geschafft.
- **Arbeitszeit** (aus „In Arbeit“): gearbeitete Stunden im Verlauf, Ø pro Arbeitstag, Anzahl und Länge der Fokus-Sitzungen (ab 1 Minute), Aufteilung nach Kategorie, Arbeitszeit nach Uhrzeit (mit deiner Kernzeit) und je Wochentag sowie wie oft du eine Aufgabe unterbrichst.
- **Schätzung vs. Realität:** für erledigte Aufgaben mit geschätzter Dauer und gemessener Zeit – wie lange du typischerweise im Verhältnis zur Schätzung brauchst (Median, z. B. „1,3×“), wie oft du gut schätzt (±25 %), aufgeteilt nach Schwierigkeit und Kategorie, und welche Aufgaben am stärksten unterschätzt wurden. Darunter **Planung vs. Arbeit:** geplante gegenüber tatsächlich gearbeiteter Zeit an Tagen, an denen du Zeit gemessen hast.
- **Liegezeit:** wie lange Aufgaben vom Anlegen bis zum Erledigen brauchen (typisch, Anteil am selben Tag, allgemeine Aufgaben) und welche offenen am längsten warten.
- **Persönliche Rekorde:** meiste Aufgaben an einem Tag und in einer Woche, meiste Arbeitszeit an einem Tag, längste Fokus-Sitzung.
- **Rückblick:** die letzte abgeschlossene Woche (Mo–So) oder der letzte Monat im Vergleich zum Abschnitt davor – erledigt, Quote, Arbeitszeit, perfekte Tage, bester Tag, häufigste Kategorie, Stimmung.
- **Wiederkehrende Aufgaben:** Aufgaben (ohne Routinen), die du immer wieder erledigst – wie oft, in welchem Rhythmus (z. B. „etwa alle 3 Tage“), wann zuletzt, ob sie schon eingeplant ist oder *wieder dran* wäre, dazu geschätzte gegenüber gemessener Dauer.
- **Zufluss & Erledigt:** neu angelegte gegenüber erledigten Aufgaben im Verlauf, ob deine Liste wächst oder schrumpft, und wie sich die offenen allgemeinen Aufgaben entwickeln.
- **Kategorien:** als Summe oder (Umschalter *Verlauf*) gestapelt über die Zeit – so siehst du, wie sich deine Schwerpunkte verschieben.
- **Stimmung im letzten Jahr:** ein Kalender mit einem Feld pro Tag (warm = schlecht, grau = okay, blau = gut).
- **Wie lange Offenes schon wartet:** offene allgemeine und liegen gebliebene Aufgaben nach Alter (bis 1 Woche, 1–4 Wochen, 1–3 Monate, über 3 Monate).
- Dazu: Verlauf, Aktivitätskalender der letzten 12 Monate, Belastung je Wochentag, Tageszeit beim Abhaken, Kategorien, Schwierigkeit (1–5), Quote, Serie (über die geplanten Tage) und Ø Zeit (mit Trend) je Routine und ein Ausblick auf die nächsten 14 Tage. Über jede Säule fahren zeigt die genauen Werte.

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

**Was wird gespeichert?** Nur, was du eingibst (inkl. Tagesnotizen und Stimmung), plus der Zeitpunkt des Abhakens bzw. Überspringens (mit dem freiwilligen Grund), Beginn und Ende deiner Arbeitssitzungen (nur wenn du „In Arbeit“ nutzt), von welchem Tag eine Aufgabe weg verschoben wurde und welche Routinen verpasst wurden (Titel + Datum, für Quoten und Serien). Gelöschte Inhalte werden in der Datenbankdatei überschrieben (`secure_delete`). Keine Internetverbindung, kein Tracking.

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

Siehe auch [README → Selbst bauen](../README.md#selbst-bauen). Kurzfassung:

```bash
npm install
npm run tauri dev                                        # App im Entwicklungsmodus
npm run dev:web                                          # Browser-Vorschau mit Hot Reload (echtes Backend, Daten in .dailo-dev/)
npm run dev:web -- --demo                                #   … frisch mit ~4 Monaten Demo-Verlauf
npm run tauri build -- --target universal-apple-darwin   # .app + .dmg (Apple-Chip + Intel)
npm run test:rust && npm test                            # Backend- und Frontend-Tests
npm run build && npm run test:e2e                        # UI-Tests (WebKit, Screenshots → screenshots/)
ONLY="Tastatur" npm run test:e2e                         #   … nur Szenarien, deren Name das enthält
npm run build && npm run screenshots                     # README-Screenshots aus Demo-Daten
```

### Aufbau

```
src-tauri/src/
  db.rs        Verbindung, Pragmas, Migrationen (PRAGMA user_version)
  repo.rs      Datenlogik + Tests (Erstellen / Verschieben / Kopieren, Routinen-Erzeugung, Zeit, Statistik)
  backup.rs    Automatische Sicherung, Export, Wiederherstellung + Tests
  commands.rs  Tauri-Befehle (dünne Schicht über repo.rs)
  models.rs    Datenmodelle der Schnittstelle – daraus entstehen die TypeScript-Typen
  lib.rs       App-Start und die Liste aller Befehle (invoke_handler)
  testing.rs   Hilfen für den Test-Server (nur mit Feature „test-server“)
src-tauri/examples/test_server.rs   das echte Backend über HTTP – für UI-Tests, Screenshots, Browser-Vorschau
src/
  lib/generated/  aus Rust erzeugte Typen (nicht von Hand ändern)
  lib/         API, Store, Datumslogik, Statistik, Analysen, Erkenntnisse (insights.ts)
  components/  Aufgabenzeile, Listen, Wochenleiste, Ziel-Auswahl, Diagramme, Menüs, Dialoge
  views/       Heute, Woche, Allgemein, Routinen, Statistik, Einstellungen
scripts/
  e2e.mjs, readme-screenshots.mjs, dev-web.mjs   UI-Tests (unabhängige Szenarien), Screenshots, Browser-Vorschau
  test-backend.mjs   startet den Test-Server, Demo-Daten, Hilfen für die Uhr
```

### Eine Logik, keine Kopien

- **Backend nur einmal:** Die UI-Tests, die Screenshots und die Browser-Vorschau laufen gegen das **echte Rust-Backend**. Der Test-Server (`examples/test_server.rs`) ruft über Tauris Test-Laufzeit genau dieselbe Befehlsliste auf wie die App (`invoke_handler()` in `lib.rs`), nur ohne Fenster und mit einer eigenen Datenbank. Er wird nur mit dem Feature `test-server` gebaut – in der fertigen App ist nichts davon enthalten. Im Browser spricht `src/lib/api.ts` per HTTP mit ihm, in der App per `invoke`.
- **Typen nur einmal:** Die Datenmodelle stehen in `models.rs`. `npm run test:rust` erzeugt daraus die TypeScript-Typen in `src/lib/generated/` (ts-rs); `src/lib/types.ts` exportiert sie nur weiter. Ändert sich ein Modell: Tests laufen lassen und die erzeugten Dateien mit einchecken – die CI prüft, dass sie aktuell sind.
- **Eine Uhr:** Alle Zeitstempel und „heute“ kommen von `utc_now()` / `local_today()` in `repo.rs`. Für UI-Tests mit festen Daten verschiebt der Test-Server diese Uhr um ganze Tage (`/__today`) und die Tests verschieben `Date` im Browser um genauso viel (`shiftBrowserClock`) – Timer und Animationen laufen dabei normal.

### Test-Server direkt verwenden

```bash
cargo run --manifest-path src-tauri/Cargo.toml --example test_server --features test-server -- --port 4188 --dir /tmp/dailo-test --today 2026-11-18
curl -X POST http://127.0.0.1:4188/invoke/list_day -d '{"date":"2026-11-18"}'
```

Endpunkte (alle POST): `/invoke/<befehl>` mit den Argumenten als JSON (wie `invoke` in der App), `/__reset` (frische Datenbank), `/__today` (festes Datum, leer = echtes), `/__exec` (SQL, z. B. Demo-Daten). Beim ersten Start wird der Server kompiliert, das dauert ein paar Minuten. (Port 4190 ist im Browser gesperrt, daher 4188.)

### Neue Datenbankversion

In `db.rs` `SCHEMA_VERSION` erhöhen und einen `if version < N { … }`-Block ergänzen. Bestehende Daten werden nur ergänzt, nie verworfen; vor jedem Update wird automatisch gesichert. Einen Test für die Migration ergänzen (siehe `backup.rs`, Migration ab Version 1).

### Neuer Befehl

1. Funktion in `repo.rs` (+ Test), dünner Befehl in `commands.rs`, in `invoke_handler()` in `lib.rs` eintragen.
2. Aufruf in `src/lib/api.ts` – `src/lib/contract.test.ts` prüft Name und Parameter gegen Rust.
3. Neue Datenmodelle in `models.rs` mit `#[cfg_attr(test, derive(TS), ts(export))]` versehen und in `types.ts` weiterexportieren.
