# reIS 5.9.0 baseline (the bar to beat)

Captured 2026-12-15 (week 13, ZS 2026/27) with headless Chromium via `scripts/shot.mjs`, fresh profile per shot,
viewport 1440x900 unless noted. Screenshots: `.shots/baseline/` (gitignored, contain personal data).
Personal data (names, IDs, grades) is left out of this file; URL IDs are placeholders.

## Numbers

| Metric | Value |
|---|---|
| Time to schedule, cold start (goto `/auth/` until the first `[data-lesson-block]` exists in any frame) | 7462 / 8908 / 9302 ms, **median 8.9 s** |
| Same for plain IS timetable page (`rozvrhy_view.pl`, until `table`) | 792 / 734 / 717 ms, median 0.73 s |
| Before ~9 s reIS shows a skeleton of grey placeholder blocks (see the 6 s capture `.shots/reis-home.png`) | |
| Build on disk (`du -sh ~/reIS-5.9.0`) | **9.0 MB** (chunks 5.6 MB, assets 2.2 MB incl. a 1.3 MB pdf.worker, content-scripts 252 KB, emoji 368 KB, eduroam 232 KB) |
| JS loaded on `/auth/` | content.js 257 KB + main 3,326 KB + index 424 KB + service 12.6 KB + feedback 1.5 KB = **4.02 MB raw (~1.16 MB gzip-equivalent)**, all of it parsed on every load |
| CSS loaded on `/auth/` | index 338 KB + main 16.5 KB = **355 KB raw (~53 KB gz)** |
| Fonts loaded | 6x Inter woff2 = 180 KB |
| Network on one cold load (page + iframe, service worker not counted) | **~311 requests**: 133 to `/auth/student/*` (63x `terminy_info.pl`, 28x `terminy_seznam.pl`, 15x `list.pl`, 10x `spoluzaci.pl`, 8x `pruchod_studiem.pl`, ...), 40x `dok_server`, 9x `syllabus.pl`, 60x jsDelivr (reis-data), 8 GET + 2 POST to Supabase (`track_daily_usage_v2`, `track_feature_usage_v2` = usage telemetry), **2x POST `katalog/rozvrhy_view.pl`** (reIS POSTs to IS to get the timetable) |
| Console on every load | `[reIS:error] SklubMenu.refresh: no menu found on the page` + ~19x 404 and 6x 403 resource errors |

Measured with: `for i in 1 2 3; do node scripts/shot.mjs --ext ~/reIS-5.9.0 --url https://is.mendelu.cz/auth/ --out /tmp/ttr-$i.png --ready '[data-lesson-block]' --wait 500; done`
(`[data-lesson-block]` is the absolutely positioned wrapper of each lesson card inside `chrome-extension://.../main.html`; skeleton
blocks do not carry it.) Warm-start time (cached data, existing profile) was not measured: shot.mjs always uses a fresh profile.

Not measured: memory and CPU, service-worker traffic.

## Global shell (all views)

- reIS replaces `/auth/` completely with a full-viewport iframe of `main.html` (React + Tailwind/daisyUI, dark theme `mendelu-dark`
  forced even though the browser asks for light, with no light theme on first run).
- Left rail (80 px): Domů, Zkoušky (badge = count), Předměty, Mapa, Student, Starý IS; Teams + Outlook links at bottom; Profil.
  Top bar right: notifications bell with a red badge (9).
- Only `/auth/` is taken over. Every other IS page stays stock (old green UIS), so leaving reIS for anything is a jarring style jump.
- **Flaky takeover:** with 4 cold starts in parallel, 2 of 4 stayed on the plain IS home page after 20 s, with no reIS UI at all
  (`reis-exams.png` first attempt). Sequential runs were fine. Cause unknown; probably load or timing related.
- First run: a modal "Vítej v reISu!" (CZ/EN switch, eduroam setup CTA, "Teď ne") blocks everything; screenshot
  `reis-welcome-modal.png` shows the lessons already rendered behind it.
- reIS shows its own banner "reIS končí: prosíme, odinstaluj si ho" pinned in today's column header.
- Onboarding tooltips ("Klikni na hodinu a uvidíš detail předmětu", "Klikni a uvidíš akci", "Tažením vyber více souborů") sit on
  top of content and are not dismissed by using the feature. They show up in nearly every capture.

## Views

### 1. Home / week schedule: `reis-home.png`, `reis-home-mobile.png` (390x844), `reis-welcome-modal.png`
**Shows:** Mo–Fr week grid 7:00–21:00, prev/next week, "Dnes", date range, "13. týden", "Stáže" button. Today's column is tinted.
Day headers have a chef-hat icon that opens the canteen menu. Cards show subject, room (pin icon) and time range, with a colored
left edge (blue = lecture, green = seminar, red = exam/zápočet), and overlapping events split into lanes. It shows the real
occurrences for this week (parity-aware), not the semester template, so it is more accurate than the IS timetable.
**Strengths:** the real week at a glance; exams merged into the calendar; clear lecture/seminar/exam color coding; readable type
(Inter); one click to the subject detail.
**Weaknesses / bugs:**
- **8.9 s median to first lesson** on cold start (plain IS: 0.7 s). Skeleton until then.
- Inconsistent and made-up data: the same Thursday "Zápočet – průběžný" card rendered once as `17:40–19:10` with the subject name
  and room, and on other loads as `17:40–18:50` with neither. IS only gives exam *start* times, so reIS invents the end time, and
  not deterministically.
- Narrow overlapping lanes truncate badly: "Zápoč… 15:00", "AP / 11:00", "BAS / 12:00". Abbreviations come with no room and
  no end time; "UICT" is shown instead of the full name.
- Grid runs to 21:00 with ~2 h of empty rows; the 21 label is clipped at the bottom. Vertical space is wasted at 900 px.
- Pastel light cards on a dark navy grid: low-saturation colors, and card text in a grey secondary color. The cards look washed
  out, and lecture vs seminar is only a 3 px edge.
- Notification badge "9" plus the banner, tooltips and modal on first run make the screen noisy.
- **Mobile (390 px) is broken:** the 80 px rail stays, 5 day columns are squeezed into ~230 px, titles cut to 3 letters
  ("Kon", "Zák"), times unreadable, the header overlaps ("Stáže" sits on the search icon and the bell), and the day-header banner
  is cut to "✨re". There is no single-day or agenda mode.

### 2. Lesson detail: `reis-lesson-detail.png`
**Shows:** a right-side drawer (~600 px) over a dimmed schedule. Type chip (Cvičení), date chip, subject name + external link,
teacher, room, time. Tabs: Soubory (count), Spolužáci (count), Úspěšnost, Sylabus, Záznamník (count). Soubory lists files from
dok_server grouped by folder, with date, author, file-type chip (PDF/PPTX/DOCX), download and preview buttons, and multi-select.
**Strengths:** really useful aggregation (files, classmates, pass rates, syllabus, teacher notebook all in one place); file type
chips; inline PDF preview.
**Weaknesses:** the drawer is the same generic subject drawer, with nothing lesson-specific beyond the header (no note on what
this session covers, no attendance, no "next occurrence"). A drag-select hint tooltip covers a file row. A green selection
rectangle animation plays over the list on open (onboarding demo), which looks like a glitch. The file list is a long flat
"Ostatní" folder sorted neither by date nor by lecture number. Closing needs the X (Escape not verified).

### 3. Zkoušky (exams): `reis-exams.png`
**Shows:** "Aktualizováno právě teď" + refresh, link "IS MENDELU". A horizontal timeline of registered terms: cards with subject,
type (ZKOUŠKA / ZÁPOČET – PRŮBĚŽNÝ / PRŮBĚŽNÝ TEST 1), date · time in green mono, and a dot per card on a rail (red = next).
It scrolls sideways with an arrow. Below: the empty state "Momentálně se není na co přihlásit."
**Strengths:** a fast chronological overview of what you are registered for; type labels; a freshness indicator.
**Weaknesses / bugs:**
- **The empty state contradicts IS:** at the same moment, IS `terminy_seznam.pl` lists 39 rows under "Kam se mohu přihlásit?"
  (including alternative slots with registration open until the next day). reIS either filters them out or loses them.
  Either way it tells the student there is nothing to do when there is.
- Cards show no room, capacity (e.g. 60/75), unregister deadline or teacher. All of that is in IS.
- ~75 % of the viewport is empty space under a single row of cards; truncated subject names ("Teoretické základy inf…").
- Horizontal scrolling hides later exams; there is no list or calendar alternative and no export.

### 4. Předměty (subjects): `reis-subjects.png`
**Shows:** study programme + term header, "Zápisy" and "Evaluace" buttons, a credits bar ("0 / 180 kreditů", "31 kr. zapsáno",
focus requirement line). "AKTUÁLNĚ ZAPSÁNO" is a 2-column list: semester label, subject, credits, completion type
(ZK / ZÁP / ZAK). Then Odevzdávárny (collapsible, "Odevzdáno (1)") and a "Studijní plán" row.
**Strengths:** compact; credits progress; links to the submission boxes and study plan.
**Weaknesses:** no grades, attempts or per-subject status at all (passed? registered for an exam?), so it adds nothing over
e-index on results. The "1. sem." label is in a different monospace font. Completion-type codes are tiny, low-contrast and
unexplained (ZAK vs ZÁP). The green-tinted panel on navy lowers contrast. The credits bar at 0/180 is visually empty and
meaningless mid-semester (it ignores the 31 enrolled credits). The 2-column zig-zag order is hard to scan. Half the page is empty.

### 5. Subject detail: `reis-subject-detail.png`
**Shows:** the same right drawer as lesson detail: chips "Povinný", "Zkouška (6 Kreditů)", name + link, guarantor and teachers
with roles ("Zobrazit více (2)"), and the same 5 tabs with Soubory open.
**Strengths:** teachers with roles; the same rich tabs.
**Weaknesses:** the same onboarding overlay bug (a green rectangle and a tooltip over the files). No grade or exam-term section in
the drawer; you have to cross over to Zkoušky. "Kreditů" is capitalised mid-chip. The drawer covers the list, which shows through
dimmed but cannot be used.

### 6. Canteen menu: `reis-canteen.png` (Wed, tab X), `reis-canteen-sklub.png` (today, tab S-klub)
**Shows:** a popover anchored to the day header chef-hat: "Jídelníček" + date, tabs **X, JAK, KA, S-klub, Pizza**. Menza tabs list
soup + mains as plain lines with icons. The S-klub tab shows a single "Denní menu s polévkou 189 Kč", location "Budova Z,
přízemí", open/closed status ("Zavřeno – otevírá zítra v 8:00") and "Celé menu a ceny na mapě".
**Strengths:** menu right where you plan your day; open/closed status; per-day menus for the week.
**Weaknesses / bugs:**
- **S-klub dishes are missing:** the console logs `SklubMenu.refresh: no menu found on the page` on every load, so S-klub falls
  back to a generic line. This is exactly the S-klub part of our scope.
- Menza tabs have no prices, allergens or meal numbers. Tab names (X, JAK, KA) are cryptic.
- The popover covers the lessons of that day and the next one; it is only reachable through a 16 px icon with no text label.
  There is no week overview and no "today's menu" on the home screen without a click.
- Past days (Monday) have no icon at all, with nothing to say why.

### 7. Student: `reis-student.png`
**Shows:** a flyout from the rail: Lidé, Potvrzení o studiu, Portál studenta ↗, Záznamník učitele ↗, Testy ↗.
**Strengths:** quick links. **Weaknesses:** a menu, not a view. 3 of 5 items just leave reIS for stock IS in a new tab. It covers the
schedule, and there is no profile or study info (programme, year, average).

### 8. Starý IS: `reis-stary-is.png`
**Shows:** "Původní IS Mendelu – všechny stránky na jednom místě. Otevírají se v nové kartě." A filter box and 94 IS pages
grouped in cards (Moje studium, Elektronická agenda, Technologie…, Správa IS), each with an external-link icon.
**Strengths:** searchable directory of every IS app; a good escape hatch.
**Weaknesses:** everything opens in a new tab to the unstyled old IS, so reIS does not modernise the rest of the IS at all (our
scope item 4). Plain link list with no favourites, recents or descriptions. Long single-column scroll per group.

## Plain IS equivalents (`--ext none`)
- `is-home.png`, `is-home-mobile.png`: UIS header, notice boxes, "Vývěska" board, grid of app tiles. Responsive but
  a long scroll on mobile.
- `is-timetable.png`: semester template table (rows per day, columns per 50-min slot), cyan/green cells, room/group/teacher,
  week-number superscripts. Shows every parity at once, not "this week". It is fast (0.7 s).
- `is-exams.png`, `is-exams-full.png` (5103 px tall): tabs, filter selects, three tables: "Kde jsem přihlášen?",
  "Kam se mohu přihlásit?" (39 rows), "Kam se přihlásit nemohu?". Complete data (room, capacity, deadlines) but a wall of tables.
- `is-eindex.png`: e-index "Aktuální podrobný přehled": the per-subject results table (kód, předmět, ukončení, pokus, výsledek,
  zadáno, kredity). This is the real grades source.
- `is-moje-studium.png`: Portál studenta hub (studies table, app links).
- `is-teacher-notebook.png` (`list.pl`): "List záznamníku učitele", attendance per week.
- `is-success-rates.png` (`hodnoceni.pl`): the success-rate statistics entry (faculty picker).

## Summary: where reIS is weakest (our openings)
1. Cold start of ~9 s to schedule and ~4 MB of JS, with 300+ requests per load and telemetry POSTs.
2. Data correctness: invented exam end times that differ between loads; an empty "nothing to register" state while IS lists 39 terms; S-klub menu parsing broken.
3. Mobile is unusable.
4. Only `/auth/` is modernised; everything else drops back to stock IS (Starý IS = link list).
5. Grades are missing from Předměty and the subject drawer.
6. Onboarding overlays and tooltips obscure content; forced dark theme only.

## Reproduce (run from the project root)
Placeholders: `<STUDIUM>`, `<OBDOBI>`, `<ROZVRH_STUDENT>`. Get them from the links on `/auth/student/moje_studium.pl` (E-index /
Přihlašování na zkoušky / Osobní rozvrh). `<SUBJECT>` = any enrolled subject name as shown in Předměty.
`.research/tools/shot-css.mjs` is a research copy of `scripts/shot.mjs` with an extra `{"css":"<selector>","nth":N}` click
step (needed for the icon-only chef-hat button and for lesson cards).

```sh
E=~/reIS-5.9.0
# reIS
node scripts/shot.mjs --ext $E --url https://is.mendelu.cz/auth/ --out .shots/baseline/reis-home.png --wait 25000 --steps '[{"click":"Teď ne"}]'
node scripts/shot.mjs --ext $E --url https://is.mendelu.cz/auth/ --out .shots/baseline/reis-home-mobile.png --width 390 --height 844 --wait 20000 --steps '[{"click":"Teď ne"}]'
node scripts/shot.mjs --ext $E --url https://is.mendelu.cz/auth/ --out .shots/baseline/reis-welcome-modal.png --ready '[data-lesson-block]' --wait 500
node .research/tools/shot-css.mjs --ext $E --url https://is.mendelu.cz/auth/ --out .shots/baseline/reis-lesson-detail.png --wait 20000 --steps '[{"click":"Teď ne"},{"css":"[data-lesson-block] .cursor-pointer","nth":3,"after":5000}]'
node scripts/shot.mjs --ext $E --url https://is.mendelu.cz/auth/ --out .shots/baseline/reis-exams.png --wait 20000 --steps '[{"click":"Teď ne"},{"click":"Zkoušky","exact":true,"after":4000}]'
node scripts/shot.mjs --ext $E --url https://is.mendelu.cz/auth/ --out .shots/baseline/reis-subjects.png --wait 20000 --steps '[{"click":"Teď ne"},{"click":"Předměty","exact":true,"after":4000}]'
node scripts/shot.mjs --ext $E --url https://is.mendelu.cz/auth/ --out .shots/baseline/reis-subject-detail.png --wait 20000 --steps '[{"click":"Teď ne"},{"click":"Předměty","exact":true,"after":3000},{"click":"<SUBJECT>","after":4000}]'
node .research/tools/shot-css.mjs --ext $E --url https://is.mendelu.cz/auth/ --out .shots/baseline/reis-canteen.png --wait 20000 --steps '[{"click":"Teď ne"},{"css":"[aria-label=\"Jídelníček\"]","nth":1,"after":5000}]'
node .research/tools/shot-css.mjs --ext $E --url https://is.mendelu.cz/auth/ --out .shots/baseline/reis-canteen-sklub.png --wait 20000 --steps '[{"click":"Teď ne"},{"css":"[aria-label=\"Jídelníček\"]","nth":0,"after":4000},{"click":"S-klub","exact":true,"after":4000}]'
node scripts/shot.mjs --ext $E --url https://is.mendelu.cz/auth/ --out .shots/baseline/reis-student.png --wait 20000 --steps '[{"click":"Teď ne"},{"click":"Student","exact":true,"after":4000}]'
node scripts/shot.mjs --ext $E --url https://is.mendelu.cz/auth/ --out .shots/baseline/reis-stary-is.png --wait 20000 --steps '[{"click":"Teď ne"},{"click":"Starý IS","exact":true,"after":4000}]'
# plain IS
node scripts/shot.mjs --ext none --url https://is.mendelu.cz/auth/ --out .shots/baseline/is-home.png --wait 2000
node scripts/shot.mjs --ext none --url https://is.mendelu.cz/auth/ --out .shots/baseline/is-home-mobile.png --width 390 --height 844 --wait 2000
node scripts/shot.mjs --ext none --url "https://is.mendelu.cz/auth/katalog/rozvrhy_view.pl?rozvrh_student_obec=1?zobraz=1;format=html;rozvrh_student=<ROZVRH_STUDENT>;zpet=../student/moje_studium.pl?_m=3110,lang=cz,studium=<STUDIUM>,obdobi=<OBDOBI>;lang=cz" --out .shots/baseline/is-timetable.png --wait 2000
node scripts/shot.mjs --ext none --url "https://is.mendelu.cz/auth/student/terminy_seznam.pl?studium=<STUDIUM>;obdobi=<OBDOBI>;lang=cz" --out .shots/baseline/is-exams.png --wait 2000   # add --full for is-exams-full.png
node scripts/shot.mjs --ext none --url "https://is.mendelu.cz/auth/student/pruchod_studiem.pl?studium=<STUDIUM>;obdobi=<OBDOBI>;lang=cz" --out .shots/baseline/is-eindex.png --wait 2000
node scripts/shot.mjs --ext none --url "https://is.mendelu.cz/auth/student/moje_studium.pl?lang=cz" --out .shots/baseline/is-moje-studium.png --wait 2000
node scripts/shot.mjs --ext none --url "https://is.mendelu.cz/auth/student/list.pl?studium=<STUDIUM>;obdobi=<OBDOBI>;lang=cz" --out .shots/baseline/is-teacher-notebook.png --wait 2000
node scripts/shot.mjs --ext none --url "https://is.mendelu.cz/auth/student/hodnoceni.pl?_m=3167" --out .shots/baseline/is-success-rates.png --wait 2000
```
Notes: run reIS captures **sequentially**, because parallel cold starts sometimes never show reIS. `nth` for the chef-hat counts only
days that have the icon (0 = today when today has one). Lesson `nth` depends on the week's data. Do not click anything in the
exams view beyond the nav item (unregister actions live there).
