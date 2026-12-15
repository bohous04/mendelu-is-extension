# How reIS 5.9.0 gets and parses its data

This is a reverse-engineering report on the reIS 5.9.0 bundle in `~/reIS-5.9.0`. The bundle is minified and has no source maps. The goal is to show where reIS's data comes from, so our own MV3 extension can use the same IS sources and avoid the dead ones.

**How this was done.** We ran prettier over the bundles in `.research/raw/pretty/` and read the code by hand. We ran REA (`analyze-javascript-application`, evidence in `.research/raw/rea-evidence-1`) as well. Its endpoint facts were mostly noise: WebGL extension names and IndexedDB store names. It also hit resource limits on `main-B_jkW0nm.js` and missed every template-literal IS URL. So grep and manual reading were the main sources.

We checked every IS claim below against live IS with `curl -b ~/mendelu-cookies.txt`, using **GET only**. The dumps are in `.research/raw/live/` and `.research/raw/menus/`. A headless Chromium `DOMParser` probe ran reIS's own selectors against those dumps. The probe script is in this session's scratchpad. It prints counts and shapes only, never values.

Identifiers in this file are placeholders: `<studium>`, `<obdobi>`, `<uid>`, `<predmet>`, `<termin>`.

---

## 0. Architecture (how data flows)

| Piece | File | Role |
|---|---|---|
| Content script | `content-scripts/content.js` (13.9k lines pretty) | Runs **only** on `https://is.mendelu.cz/auth/`, `/auth/?*` and `/auth/index.pl*` at `document_start`. It hides the page and **wipes the IS home page**. In its place it injects a full-screen `<iframe id="reis-app-frame" src=chrome-extension://…/main.html>`. **It is the data engine.** All IS scraping runs here as same-origin `fetch(..., {credentials:"include"})`, so the IS session cookie goes along automatically. |
| App iframe | `main.html` → `chunks/main-B_jkW0nm.js` (155k lines, React + zustand) | UI only. Talks to the content script through `postMessage`: `REIS_READY`, `REIS_REQUEST_DATA`, `REIS_FETCH`, `REIS_ACTION`, then `REIS_SYNC_UPDATE`, `REIS_DATA`, `REIS_FETCH_RESULT`, `REIS_ACTION_RESULT`, `REIS_NAV_MENU`. Origins are checked on both sides. When it sits in an iframe (`ju()` is true), its fetch helper `Nn()` → `_u()` sends `REIS_FETCH` to the content script, which does the real fetch. It persists data in IndexedDB `reis_db` in the extension origin. |
| Background SW | `background.js` | (a) `REIS_BG_FETCH`: a generic **cross-origin** fetch proxy. The content script uses it for any non-IS URL, with 3 tries and 500 ms / 1000 ms backoff; 4xx is not retried. (b) A `chrome.alarms` alarm `reis-bg-poke` **every 15 min**. It sends `REIS_BG_POKE` to every open IS tab, and the content script then runs a sync (`lt("poke")`). (c) Supabase telemetry (`track_feature_usage_v2`). (d) Header rewrites for OSM tiles. (e) Dynamic content-script registration for other schools. **It does no IS scraping.** |
| Popup | `popup.html` / `chunks/popup-*.js` | Only opens IS. |

Consequences for us:

- reIS **does not restyle IS pages**. It replaces only the IS home page (`/auth/`) with its own SPA. Every other IS page renders unchanged. `#reis-off` in the URL hash turns this off.
- Everything is scraped from the **live session cookie** (`UISAuth` on `is.mendelu.cz`). There is no API token, and reIS never touches the password. Section 6 has the details.
- Requests set fake "navigate" headers (`sec-fetch-*`, `sec-ch-ua: Edge 141 / Android`, `content-type: application/x-www-form-urlencoded`). Browsers drop the forbidden ones, so this is cosmetic. We don't need it.

### Sync orchestrator (content script, `jw()`)

Triggers:

| Trigger | When |
|---|---|
| `boot` | When the iframe loads |
| `tick` | `setInterval`, every **15 min** |
| `poke` | The background alarm, every 15 min |
| `user` | The refresh button, or a change of study |

`tick` and `poke` are skipped when the tab is hidden. They are also skipped when less than 10 min (`La = 600 s`) have passed since the last run. `navigator.locks` (`"reis-sync"`) lets only one tab sync at a time.

The orchestrator runs these jobs in parallel with `Promise.allSettled`:

| Job | IS source | TTL gate (in-memory, `Se`) |
|---|---|---|
| schedule | `rozvrhy_view.pl` JSON | `SEMESTER` = 24 h |
| exams | `terminy_seznam.pl` (cz + en) | **none** (every sync) |
| subjects + attendance | `list.pl` (cz + en) | `DAILY` = 6 h |
| studyPlan | `studijni_povinnosti.pl` (cz + en) | 24 h |
| pastSubjects | `dok_server/strom_od.pl?id=6` (cz + en) | 24 h |
| studyStats | `pruchod_studiem.pl?vyber=stat_info` | 6 h |
| studyComparison | `pruchod_studiem.pl?vyber=zobrazeni_percentilu` | 6 h |
| cvicneTests | `elis/student/seznam_osnov.pl` | 6 h |
| unfinished | `registrace.pl` (feature-flagged) | 6 h |
| odevzdavarny | `odevzdavarny.pl` | (own logic) |

A second phase follows (`Lw()`). Per subject, with concurrency 3, it fetches the file folder (`slozka.pl`, TTL 3 h) and the syllabus (`syllabus.pl`, 24 h). Per subject, with concurrency 2, it fetches the zaznamnik (`list.pl …prubezne=1` / `test=1`). Then it fetches classmates (`spoluzaci.pl`).

The TTL map (`Ur`) lives **in memory only**. Reloading the tab clears it, so a page reload does a full sync. Persistence happens in IndexedDB:

- The **iframe's** `reis_db`, in the extension origin, with stores such as `schedule/current`, `subjects/current`, `exams`, `grade_history/all`, `study_plan/current` and `meta/*`.
- The **content script's** own `reis_db`, in the **is.mendelu.cz origin**, holding `meta/reis_user_params`, `meta/user_id`, `past_semester_*`, `classmates`, `cvicne_tests` and `odevzdavarny`.

On failure, reIS keeps the last good data. A failed job never wipes its slice. `unreadable` flags go to the UI. `error: "IS Mendelu unreachable"` appears only when exams *and* every core job it attempted failed.

### Common failure handling (`U()` in content.js, `Nn()` in main)

- An HTTP **401/403** redirects the top window to `/system/login.pl?lang=cz` and throws. **Verified:** without a cookie, `/auth/*` returns **403** plus the login page. This also applies to `rozvrhy_view.pl?format=json`.
- **Login-form detection:** `/name="credential_1"/` in the HTML.
- **Signed-in check:** the HTML contains `logout.pl`.
- **"Page not understood":** each parser also builds a *shape* object, for example `{rows, tables, tmtab_1, syllabusLinks, folderLinks, signedIn, loginForm}`. Rows present but nothing parsed counts as `unrecognised`. That raises an `UnrecognisedPage` error and the `unreadable` flag. No rows means legitimately empty. This is a good pattern to copy.
- Diagnostics go to a 50-entry ring buffer with numbers, emails and query strings scrubbed (`Bs()`).
- **Dual language:** most pages are fetched in both `lang=cz` and `lang=en`, then merged by code or ID, so the UI can switch language without refetching.

---

## 1. IS session / identity / study context

### `GET /auth/student/studium.pl[?studium=<studium>;lang=cz]` (`mr()`)

| Field | How it is read | Live |
|---|---|---|
| `studium`, `obdobi` | Regex `studium=(\d+);obdobi=(\d+)` (first match in the HTML) | ✔ |
| `studentId` / `<uid>` | Regex `(Identifikační číslo uživatele\|User's identification number):</td><td…>(\d+)`. The page language follows the user's IS setting; it was English for this account. | ✔ |
| `fullName` | `id="prihlasen\|logs?"` "Přihlášen:" or `.user-info a` | |
| `studies[]` | `<option value="(\d+)">label` (multi-study select) | |
| `studyStatus` | `Stav studia:</td><td>…`. "zapsán" without "přeruš/ukonč/absolv" is the active study. | |
| `isErasmus` | Text contains "Erasmus+" or "exchange programs" | |

- **Multi-study:** the user's preferred study is stored in `chrome.storage.local["reis_preferred_study"] = {studentId, studium}`. Without it, reIS picks the first study whose status is active. Switching study is just `GET studium.pl?studium=<id>`, and IS keeps the choice server-side.
- **Identity change** (a different `studentId`) wipes all IndexedDB stores.

### Other identity sources

- **`GET /auth/student/moje_studium.pl?[studium=<studium>;]lang=cz`** (`Wp()`): `#titulek b[0]` matches `^(\S+)\s+(\S+)\s+(\S+)\s+\[sem\s+(\d+),\s+roč\s+(\d+)\]`, which gives faculty, programme, form, semester and year. `b[1]` is the period label. **Live:** `#titulek` is present and the pattern matches.
- **`GET /auth/wifi/certifikat.pl?_m=177`** (`Vp()`): the username comes from `(pro uživatele|for user) <b>…</b>`. The email is `<username>@mendelu.cz`.
- **User params cache:** `meta/reis_user_params` in IndexedDB, plus 60 s in memory.
- **IS navigation menu:** taken from the IS home DOM (`.menu-drzak[title]`, `.polozky-obr svg[data-sysid]`), plus `GET /auth/?lang=<other>` for the second language. It is sent to the app as `REIS_NAV_MENU`.

### Logout

A form POST to `/auth/system/logout.pl` with `odhlaseni=…`. This is user-initiated; **we must not trigger it in research.**

### Session cookie

- The cookie is **`UISAuth`** on `is.mendelu.cz`. It is **not HttpOnly** (the Netscape cookie file has no `#HttpOnly_` prefix).
- In the extension, the cookie is attached by same-origin fetch from the content script.
- The Capacitor (mobile) build stores the token and replays it as a `Cookie: UISAuth=…` header, or through `document.cookie`. That is irrelevant for an MV3 extension.
- **No re-auth logic:** on expiry reIS only redirects to the login page.

---

## 2. Schedule / timetable

### Endpoint: IS returns JSON natively

`/auth/katalog/rozvrhy_view.pl` (`na()`, `Iw()`).

reIS sends a **POST** to `…/rozvrhy_view.pl?lang=<cz|en>` with this form body:

```
rozvrh_student=<uid>  rezervace=0  poznamky_base=1  poznamky_parovani=1  poznamky_jiny_areal=1
poznamky_dl_omez=1  typ_vypisu=konani  konani_od=DD.MM.YYYY  konani_do=DD.MM.YYYY  format=json
lang=<cz|en>  nezvol_all=2  poznamky=1  poznamky_zmeny=1  poznamky_dalsi_ucit=1  zobraz=1  zobraz2=Zobrazit
zpet=../student/moje_studium.pl?_m=3110,studium=<studium>,obdobi=<obdobi>;lang=<lang>
```

**Verified: the same parameters work as a GET query string.** This request returned `200 application/json`:

```
GET /auth/katalog/rozvrhy_view.pl?rozvrh_student=<uid>&…&typ_vypisu=konani&konani_od=14.12.2026&konani_do=21.12.2026&format=json&lang=cz&zobraz=1
```

So we can stay strictly GET-only.

- `rozvrh_student` is the numeric user ID from `studium.pl`, cached in `meta/user_id` (`Aw()`/`zw()`).
- **Date range** (`Dw()`): the whole academic year.

  | Current month | Range |
  |---|---|
  | September–December | 1 Sep this year – 31 Aug next year |
  | January–February | 1 Sep last year – 31 Aug this year |
  | March–August | 1 Feb – 31 Aug |

  One request covers the whole semester. The `fetchWeekSchedule` default without a range is today + 7 days.
- **Two languages:** cz and en are fetched in parallel and merged on `id+date+startTime`. `courseNameEn` and `roomEn` come from the en response.
- **Empty result:** a non-JSON response containing "nevyhovuje žádná rozvrhová akce" or "No class match the selected criteria" means `[]`. Any other non-JSON response is a failure. When that response is also not the login page, it marks schedule `unreadable`.

### Response shape (live)

The top-level keys are `{modificationDate:"YYYYMMDD", blockLessons:[…], periodicLessons:[], daysOff:[]}`. reIS uses only `blockLessons`. Each entry looks like this:

```
id, date:"YYYYMMDD", startTime:"HH:MM", endTime:"HH:MM", courseName, courseCode, courseId,
room, roomStructured:{name,id}, teachers:[{fullName,shortName,id}], periodId, studyId,
campus, isDefaultCampus:"true"|"false", facultyCode, isSeminar:"true"|"false", isConsultation:"true"|"false"
```

Booleans are **strings**. reIS adds `courseNameCs/En`, `roomCs/En` and its own flags: `isExam`, `isCustom`, `examEvent`.

### Cadence, caching, failures

- The SEMESTER TTL is 24 h in memory, so in practice it refetches on every tab load and every 24 h after that.
- It is also refetched on demand through the `refresh_schedule` action.
- The result is persisted as `schedule/current` in the iframe's IndexedDB.
- On failure, the previous schedule is kept. An empty array is never written over a non-empty schedule.

### Related pages

- **Teaching weeks:** `GET /auth/ca/prehled_tydnu.pl?studium=<studium>;lang=cz`, fetched from the iframe. It parses rows into `{week: N, from, to}`; the current week is the one with `<b>` in its first cell. Cached in `meta/teaching_weeks`. **Live:** 200, `tmtab_1`, 12 weeks.
- **Exams in the calendar:** registered exam terms are merged into the calendar from exam data, not from the timetable.
- **Timetable search** (other students, rooms, teachers) also POSTs to `rozvrhy_view.pl` with `format=html`/`json`. It is out of our scope.

---

## 3. Exams (terms, registration status)

### Endpoint

`GET /auth/student/terminy_seznam.pl?studium=<studium>;lang=<cz|en>` (`xr()`/`gi()`). It is fetched in both languages and merged by subject code and section.

### HTML structure (live, cz)

| Table | Meaning | Columns (live) | reIS code column |
|---|---|---|---|
| `#table_1` | **Registered** terms | 13: Poř., Kód, Předmět, Období, Datum termínu, Kde, Druh (forma), Vypsal, Přihlášeno, Typ termínu, Přihlašování od/do, Info, Odhlásit | `td[1]` code, `td[2]` name |
| `#table_2` | **Available**, can register | 14: Poř., **Stav**, Kód, Předmět, … , Operace, Přihlásit | `codeCol=2` |
| `#table_3` | Listed but **cannot register** (blocked) | 12: Poř., Kód, Předmět, …, Operace | `codeCol=1`, `cannotRegister=true` |

### Per row (`ih()` for table_1, `Hs()` for table_2/3)

Rows need at least 6 (table_1) or 8 (table_2/3) `td`. The date column is found by regex `\d{2}[./]\d{2}[./]\d{4}`, not by a fixed index. Relative to it:

| Offset | Field |
|---|---|
| `+1` | room |
| `+2` | "Druh (forma)", e.g. `zkouška (písemná)`. The section name is the part before `(`, the form is the part inside it. |
| `+3` | teacher. ID from `a[href*="clovek.pl"]` → `id=(\d+)`. |
| `+4` | capacity `"occupied/total(reserve)"`. `full` is occupied ≥ total. |

Other fields:

- **Term ID:** `termin=(\d+)` from `a[href*="prihlasit_ihned=1"]` (table_2), `a[href*="odhlasit_ihned=1"]` (table_1), or `a[href*="terminy_info"]`.
- **Registration window:** the first cell whose `innerHTML.split(<br>)` has ≥ 3 parts: registration start, registration end, deregistration deadline (`--` means none).
- **Attempt type:** icon `data-sysid`/`sysid`. `termin-radny` is regular; `termin-opravny-1|2|3` are retakes 1–3.
- **Live sysids seen:** `termin-vhodny`, `termin-nevhodny`, `prohlizeni-info` (detail), `studevid-nesplnene-povinnosti` (block reason), `terminy-pes` (watchdog), `cekarna` (waiting list).
- `canRegisterNow` means a `prihlasit_ihned=1` link exists and the term is not full.
- `watchdogUrl` is `a[href*="aktivace="]`, `blockReasonUrl` is the `studevid-nesplnene-povinnosti` anchor, and `detailUrl` is the `prohlizeni-info` anchor.
- **Subject name:** the period prefix is stripped with `^[ZL]S\s*\d{4}/\d{4}\s*-\s*[A-Z]+\s*-?\s*`. The section `type` is `exam` if the name contains "zkouška"/"examination", otherwise `test`.
- The result is validated with zod. Invalid subjects are dropped.

### Enrichment (content script, after the parse)

- **Duration:** `GET /auth/student/terminy_info.pl?termin=<termin>;studium=;obdobi=;lang=cz`. reIS checks that the breadcrumb `li.breadcrumb-item.active[aria-current=page] span` reads "Informace o termínu", then parses `Délka trvání akce:` as "N hodin M minut". Concurrency 3, 20 s total budget. Registered terms go first. **Live:** 200, label present.
- **Block reasons:** `GET <zobraz_duvod url>` with `lang` forced to `cz`. The table after `<b>Důvod:</b>` is classified by regex:

  | Kind | Text pattern |
  |---|---|
  | `noCredit` | "Nemáte udělen úspěšný zápočet" |
  | `otherTerm` | "Existuje přihlášení na termín stejného druhu" |
  | `full` | "Tento termín je již obsazený" |
  | `notYetOpen` | "Na tento termín se ještě nelze přihlašovat" (+ the date when it opens) |
  | `attempts` | "Nevyhovující typ termínu" |

  Results are cached 24 h in `chrome.storage.local["exam_block_reasons"]`. Concurrency 3, 20 s budget.
- **New-terms detection** uses `meta/exam_terms_known` and `exam_terms_new`.

### Cadence and failures

- Exams are fetched on **every sync**, with no TTL: boot, every 15 min, poke, manual. They can also be refreshed alone through `refresh_exams`.
- If cz fails and en succeeds, reIS retries cz once and otherwise serves English-only data.
- If both fail, the error propagates and `unreadable.exams` is set if the page was not understood.

### ⚠️ Mutating GET links: never follow them

reIS **registers and unregisters through plain GET**, then checks the result:

```
terminy_seznam.pl?termin=<termin>;studium=;obdobi=;prihlasit_ihned=1;lang=cz   (register)
terminy_seznam.pl?termin=<termin>;studium=;obdobi=;odhlasit_ihned=1;lang=cz    (unregister)
```

- Success of a registration is checked by looking for an `odhlasit_ihned` link for that term. Failure is checked by the text "Termín je již plný" or "nelze přihlásit".
- **Swapping a term** is a POST to `/auth/student/terminy_prihlaseni.pl` with `odhlas_termin`, `termin` and `odhlasit_prihlasit=Přihlásit na termín`.
- **Watchdog:** `aktivace=` links. They are also GET and also mutating.

In our extension, any crawler or prefetch must **block-list** `prihlasit_ihned`, `odhlasit_ihned`, `aktivace=`, `terminy_prihlaseni.pl` and `logout.pl`. Live table_1 also links `terminy_prihlaseni.pl` (GET), which is the swap form. Treat it as off-limits.

---

## 4. Subjects list and subject detail

### Subjects list: `GET /auth/student/list.pl?lang=<cz|en>;studium=<studium>;obdobi=<obdobi>`

reIS builds the query with `;` separators (`Yg()`, `zt()`). It fetches cz and en, plus cz without `obdobi`, which it uses to read the `select[name="obdobi"]` period list.

- **Table:** `#tmtab_1 tr.uis-hl-table`. **Live:** 15 rows; 9 have a syllabus link and 9 a folder link. reIS needs **both** links to emit a subject.
- **Code and name:** the text of `a[href*="/auth/katalog/syllabus.pl"]` is `"<CODE> <Name> (…)"`. The code is the text before the first space; the name drops a trailing `(…)`.
- `subjectId` is `predmet=(\d+)` from the syllabus link. `folderUrl` is `a[href*="../dok_server/slozka.pl"]` resolved against `/auth/`.
- **Flags:**
  - `hasPrubezne`: `td[title="Průběžné hodnocení"] a`
  - `hasTest`: `td[title^="Výsledky"] a` (live title "Výsledky testů")
  - `autoHref`: `td[title="Automatické hodnocení"] a`

  All three titles are present live. The links point to `list.pl?…;predmet=;prubezne=1`, `…;test=1` and `…;automaticke=1`.
- **Attendance comes from the same page** (`Kg()`): `[data-sysid^="doch-"]` icons per row. Each icon's `title="D. M. YYYY, HH.MM-HH.MM, Room - Účast"` is split on `, `.

  | sysid | Meaning |
  |---|---|
  | `doch-pritomen` | present |
  | `doch-neomluven` | absent |
  | `doch-omluven` | excused |
  | `doch-pozde` | late |
  | `doch-drivejsi-odchod` | early-leave |
  | `doch-vyloucen` | excluded |
  | `doch-pritomen-jinde` | elsewhere |

  All seven were seen live.
- **Period list:** `select[name="obdobi"] option`. Live: **0 found** for this account (probably first semester with no history), so it must be treated as optional. Past periods go to `meta/past_semester_<studium>_<obdobi>` and are never refetched once present.
- **Past subjects:** `GET /auth/dok_server/strom_od.pl?id=6;lang=` → `a[href*="slozka.pl"]` whose text matches `^([A-Z][A-Z0-9]+(?:-[A-Z0-9]+)+)\s+(.+)$`. This feeds folder links for older subjects.
- **TTL** 6 h; saved as `subjects/current`.

### Subject detail (drawer) sources

**Syllabus:** `GET /auth/katalog/syllabus.pl?predmet=<predmet>;lang=<cz|en>` (`ab()`/`ib()`).

- `requirementsText` is the row after the label "Požadavky na ukončení", "Requirements for completion" or "Metody hodnocení:". The fallback is "Zvláštní podmínky a podrobnosti:". The label is found with `Je()`, which searches `td.odsazena b, b, span, strong, h1-3`, then takes `closest("tr").nextElementSibling td`. `<br>` becomes a newline.
- `requirementsTable` is the table after "Rozložení požadavků na ukončení", "Podíl kritérií na hodnocení" or "Zp. a kritéria hodnocení".
- `courseInfo` is built from two-column rows: "Název předmětu", credits, completion, "Garant" (person ID from `clovek.pl?id=`), "Vyučující" with roles, and status. Objectives and content are also extracted.
- **Live:** 200. "Požadavky na ukončení", "Rozložení požadavků na ukončení", "Název předmětu", "Garant" and "Vyučující" are all present.
- TTL 24 h. A failure returns a sentinel (`"Error: Failed to fetch syllabus"`), which is not cached.

**Files:** `GET <folderUrl>;lang=` (`slozka.pl?id=…`).

- Columns are found by header text (Název, Vložil, Datum dokumentu / Poslední změna, Komentář, Ozn.). Pagination follows `on=` links, up to 99 pages. Subfolders are recursed to depth 2.
- File type comes from `data-sysid="mime-…"`. Download: `slozka.pl?download=<n>;id=<id>;z=1;lang=`.
- TTL 3 h.

**Zaznamnik (running assessment):** `GET list.pl?studium=;obdobi=;predmet=<predmet>;prubezne=1;lang=cz` and `…;test=1`. Fetched only when `hasPrubezne`/`hasTest`; concurrency 2.

- **prubezne** (`lb()`): sections are `big b|h2 b|h3 b|h4 b` headings. Under each, an "arch" is a bold label plus the next table. That table's header gives the columns and its first body row gives the values. "nemáte dosud" means empty. Live: 200, "nemáte dosud" present.
- **test** (`db()`): the table whose header contains "Název testu". Columns by header: Dosaženo bodů, Max. bodů, Úspěšnost (%), Odevzdáno, Správce. "Neexistuje žádný Vámi napsaný test" means empty, which was the live result.

**Other subject-detail sources**

| Source | Endpoint | Notes |
|---|---|---|
| Classmates | `GET /auth/student/spoluzaci.pl?studium=;obdobi=;lang=cz` | Reads the seminar group from `a[href*="skupina="]` (skipping `vyucujici=`/`email=`), then fetches `spoluzaci.pl?predmet=;;studium=;obdobi=;skupina=`. TTL 24 h, retried once after 2 s. |
| Study plan | `GET /auth/studijni/studijni_povinnosti.pl?studium=<studium>;razeni=obdobi;lang=<cz|en>` | Semester blocks are rows matching `\d+\.\s+semestr` or the whole-plan group names. Groups have the prefix "Skupina předmětů". Subject rows are `tr.predmety_vse`/`tr.uis-hl-table` with ≥ 6 visible `td`: code (with `predmet=`), name, type, credits, enrolment count (`Nx`), and status text (SPLNĚNO / NESPLNĚNO / ZAPSÁNO / NEZAPSÁNO + date). "Kredity:" with "(\d+) získaných … ze (\d+) povinných" gives credits. Live: `tmtab_1` present, 62 subject rows, "Kredity:" present. |
| Practice tests | `GET /auth/elis/student/seznam_osnov.pl?studium=;lang=` | Table `tmtab_1` with ≥ 8 `td` per row. |
| Assignments | `GET /auth/student/odevzdavarny.pl?studium=;obdobi=;lang=` | |
| Unfinished subjects | `GET /auth/student/registrace.pl?studium=;lang=cz` | The table containing `input[name="_predm_neuk_pridat"]` with headers Kód / Předmět / Obdobi / Poznámka. **Read only.** reIS never submits it, and neither should we. |
| Success rates, similar subjects | reis-data CDN | **Dead**, see section 7. |

---

## 5. Grades / assessment

### Grade history

The iframe fetches it in `ppe()`/`nj()`:

```
GET /auth/student/pruchod_studiem.pl?vyber=podrobne_vsechna_obdobi;studium=<studium>;obdobi=<obdobi>;lang=<cz|en>
```

- **Structure:** every `<b>` whose text matches `^((?:ZS|LS)\s+\d{4}/\d{4}[^:]*)` is a period heading. The table is the next sibling (or a sibling's descendant) within 15 nodes.
- **Rows:** `tbody tr` that contain `a[href*="syllabus.pl?predmet="]`.

  | Cell | Field |
  |---|---|
  | `td[0]` | code |
  | link text | name |
  | `td[4]` | completion type (Uk.) |
  | `td[5]` | attempt |
  | `div.flex-container` text | result, e.g. `"výborně (A)"`; the letter comes from `\(([A-F])\)$` |
  | `td[9]` | credits |

- **Live:** 1 period heading, 9 rows, 11 `td`. Headers: Kód, Předmět, Povinnost, Jaz., Uk., Pokus, Výsledek, Zadáno, Zadal, Kredity, Způsob. No letter grades yet; the semester is still running.
- The en fetch supplies `courseNameEn`. Stored as `grade_history/all`.
- **Cadence:** on app mount and after every finished sync. There is no TTL; it refetches each time.

### Study stats

`GET pruchod_studiem.pl?vyber=stat_info;studium=;obdobi=;lang=cz` (`jy()`). It reads two-column label → value tables, keyed by exact Czech labels:

- per period: "Počet zapsaných/získaných/nezískaných kreditů za dané studijní období", "Průměr z odstudovaných předmětů…"
- whole study: "…za celé studium", "Vážený průměr…", "…registračních poukázek"

Live: one per-period table and one whole-study table. TTL 6 h.

### Percentile comparison

`GET pruchod_studiem.pl?vyber=zobrazeni_percentilu;studium=;obdobi=;lang=cz` → `#perc_5 tr.lbn td[0..3]`: rank/total, percentile, GPA, next better GPA. TTL 6 h.

### Running points

See the zaznamnik in section 4. That is where per-subject points come from.

---

## 6. S-klub and canteen menus

### SKM canteens (Menza JAK, Výdejna X, Výdejna KA, Pizzerie)

From the iframe through the background proxy (`S$()` → `_u()` → `REIS_FETCH` → `REIS_BG_FETCH`):

```
GET https://skm.mendelu.cz/stravovani/28603-jidelni-listek   (cz)
GET https://skm.mendelu.cz/en/catering/28604-menu            (en)
```

Both are public and return 200 live.

**Parse** (`Q2e()`/`Y2e()`):

- Outlets are elements with `id` `vydejna-x`→X, `vydejna-ka`→KA, `menza-jak`→JAK (en: `canteen-jak`).
- In each outlet, every `h3` (a date such as "Úterý 15. 12. 2026") is followed by `table.jidelnicek`.
- Rows: `td.j-kategorie` sets the current category ("Polévka" / "Hlavní jídlo"). A `tr.jidlo` row gives the dish name from `.j-nazev .j-slozeni`, falling back to `.j-nazev span`.
- **Pizzeria** (`#pizzerie table.jidelnicek`): the price column is the `th` whose `.j-jedlik[title="Student"]`. Prices come from `.j-cena`.

Live markup matches. The HTML uses single-quoted attributes (`class='jidelnicek j-bezCeny'`), so DOMParser is needed, not regex.

**Cadence:**

- fetched once when the app loads (if feature `canteenMenu` is on), and again when the language changes
- kept in zustand memory only
- `refreshMenuIfStale` exists, but nothing in the bundle calls it
- **on failure:** keeps the old menu, or sets `menuError`

### S-klub (Pixie restaurant)

**Menu source:** `GET https://sklubpixie.cz/page-4`, a public site-builder page (200, about 380 KB). The menu is **not in the DOM**. It sits in an embedded JSON state blob.

reIS finds the substring `["Menu `, scans to the matching `]` while respecting string escapes, and `JSON.parse`s that array of strings. The strings are flattened on `\n`.

**Format of the flattened lines** (verified live):

| Line | Meaning |
|---|---|
| `Menu 7.12.-11.12.2026` | First line, the week range. Regex `^Menu\s+(\d{1,2})\.(\d{1,2})\.?\s*-\s*(\d{1,2})\.(\d{1,2})\.?\s+(\d{4})` |
| `Pondělí: <soup> (allergens)` | Day lines, `^(Pondělí\|Úterý\|…\|Neděle)\s*:\s*(.*)$`. The day becomes the date, the rest is the soup. |
| `A) 120g <dish> (1,3,7)` | Dish lines, `^[A-Z]\)\s*(.+)$` |

Trailing allergen lists `\(\s*\d+(?:,\s*\d+)*\s*\)$` are stripped. A year rollover (Dec→Jan) is handled.

Live on 2026-12-15 the page still showed **last week's** menu (7.–11.12.). Our UI should check that the week range includes today and show "menu not published yet" when it doesn't.

**Cadence:** `refreshSklubMenu(10 min TTL)`, kept in memory.

**🔴 Gated by Supabase:**

- The menu is fetched only when Supabase table `venues` contains `id='sklub'` (`loadSocietyPins()` → `j6e()`).
- That call is triggered only from map loading (`reloadMapEvents`).
- S-klub's opening hours, closure dates, lunch price, location and photos **all come from Supabase `venues`**, not from the S-klub website.
- So in reIS, the S-klub menu depends on Supabase. We should fetch `sklubpixie.cz/page-4` directly and hard-code the venue metadata.

---

## 7. Dead or third-party backends (avoid)

| Backend | Status (checked 2026-12-15) | What reIS uses it for |
|---|---|---|
| `cdn.jsdelivr.net/gh/reis-mendelu/reis-data@main/*` and `raw.githubusercontent.com/reis-mendelu/reis-data/*` | **404, dead** (`meta.json` returns 404 on both) | Subject **success rates** (`/subjects/<CODE>.json`, 30-day TTL), **similar subjects** (`/similar/<CODE>.json`), Erasmus config (`/erasmus/config.json`), campus map rooms (`/map/rooms-<id>.geojson`) and 3D models (`/map/3d/<id>.glb`). |
| Supabase `zvbpgkmnrqyprtkyxkwn.supabase.co` | ⚠️ **Still answers.** `/rest/v1/venues?select=id` with the public key embedded in the bundle returned `200 [{"id":"sklub"}]`, and `map_pins` returned `[]`. But it is unowned, from a discontinued project, and can disappear at any time. | Telemetry (`track_feature_usage_v2`); student-society events, pins and accounts (`spolky_*`, `societies`, `map_pins`); **venues (S-klub metadata)**; `study_aids`; `reis_questions` polls; IS notices mute list (`is_notice_mutes`); suggestions / feedback; support / payment state (GoPay). |
| `hei.api.uni-foundation.eu` | 404 at the base path | Erasmus partner universities. |
| `photon.komoot.io`, `tile.openstreetmap.org` | Third-party | Map geocoding and tiles. |

**Contradiction:** the task brief calls Supabase dead, but it currently answers. Either way, our plan should not depend on it: none of our 4 scoped features need it once the S-klub metadata is hard-coded.

**None of the core IS features** (schedule, exams, subjects, grades, attendance, study plan) depend on Supabase or reis-data. Only these do: success rates and similar subjects in the subject drawer, and the S-klub gating.

---

## 8. Recommendations for our extension

1. **Same transport model.** Do same-origin `fetch(url, {credentials:"include"})` from a content script on `is.mendelu.cz`, or from extension pages with `host_permissions` for `https://is.mendelu.cz/*`. That carries the `UISAuth` cookie. Parse with `DOMParser`.
   - Note that `DOMParser` is **not available in the MV3 service worker**. Parse in the content script or an offscreen document, or move the fetches to the content script as reIS does.
   - Public menus (skm, sklubpixie) can be fetched from the service worker with host permissions and parsed elsewhere.
2. **Schedule:** use the GET form of `rozvrhy_view.pl?…format=json`, with `rozvrh_student=<uid>` from `studium.pl`. Use an academic-year range and both languages. Booleans are strings and the date format is `YYYYMMDD`.
3. **Exams:** parse `#table_1`, `#table_2` and `#table_3` of `terminy_seznam.pl`, locating columns by the date cell and not by index. **Hard block-list** the mutating GETs: `prihlasit_ihned`, `odhlasit_ihned`, `aktivace=`, `terminy_prihlaseni.pl`, `logout.pl`. Duration and block reasons are optional enrichment, with a concurrency cap of 3.
4. **Subjects:** `list.pl` `#tmtab_1 tr.uis-hl-table` gives subjects, IDs, folders, assessment links and attendance in one request. Syllabus on demand. Running assessment via `list.pl…prubezne=1` / `test=1`.
5. **Grades:** `pruchod_studiem.pl?vyber=podrobne_vsechna_obdobi`, plus `stat_info` for credits and GPA.
6. **Session handling:**
   - 403 or a `credential_1` login form means logged out.
   - Show a "log in to IS" state instead of force-redirecting the tab, which reIS does.
   - Copy reIS's "shape" diagnostics so a changed page layout ends as "unreadable", not "empty".
7. **Cadence:** reIS polls every 15 min, with a 10 min minimum gap and only when the tab is visible. Exams have no TTL; schedule and plan 24 h; subjects and stats 6 h. This is a reasonable baseline. A less aggressive variant is fine, because IS has no push mechanism.
8. **Menus:**
   - SKM from `skm.mendelu.cz` (cz + en).
   - S-klub from `sklubpixie.cz/page-4`, using the embedded `["Menu …"]` JSON blob, with **no** Supabase gating. Hard-code S-klub hours and location.
   - Check that the week range covers today.
