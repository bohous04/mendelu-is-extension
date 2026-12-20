# Live IS map (is.mendelu.cz) for the extension

Measured 2026-12-15 against the live IS with a student session (a first-semester student).
Mapped independently of reIS: only `curl -b` GETs (plus one unauthenticated `OPTIONS`, see
"CORS"). Raw dumps are in `.research/raw/` (gitignored, contain personal data).

Placeholders used below: `<STUDIUM>` (study id, 6 digits), `<OBDOBI>` (period id, 3 digits),
`<PERSON_ID>` (the student's IS person id = "Identifikační číslo uživatele"), `<PREDMET>`
(subject id), `<TERMIN>` (exam term id), `<AKCE>` (timetable event id), `<FAKULTA>`
(faculty id, PEF = 2, CSA = 631).

## TL;DR

| Need | Best source | Time | Size |
|---|---|---|---|
| Timetable as concrete dated events | `katalog/rozvrhy_view.pl?rozvrh_student=<PERSON_ID>;zobraz=1;format=list;typ_vypisu=konani;konani_od=D.M.YYYY;konani_do=D.M.YYYY;lang=cz` | 0.4-1.5 s (whole semester 1.5 s) | 35-175 KB |
| Weekly template timetable | same, `typ_vypisu=souhrn` (or `format=html` for the grid) | 0.6-1.5 s | 37-57 KB |
| Week numbers + odd/even | `ca/prehled_tydnu.pl` | 0.4 s | 17 KB |
| Exams: registered / available / unavailable | `student/terminy_seznam.pl` (`zalozka=1`) | **~2.0-2.5 s** | **308 KB** |
| Exams: history, subjects without term | `terminy_seznam.pl?zalozka=2` / `zalozka=3` | 0.7 / 1.7 s | 64 / 26 KB |
| Exam term detail | `student/terminy_info.pl?termin=<TERMIN>` | 0.4 s | 18 KB |
| Subjects + final results (e-index) | `student/pruchod_studiem.pl` (`vyber=...`) | 0.4-0.9 s | 46 KB |
| Attendance + links to continuous assessment | `student/list.pl` | 0.9-1.0 s | 89 KB |
| Continuous assessment per subject | `student/list.pl?predmet=<PREDMET>;prubezne=1` | 0.3-0.8 s | 15 KB |
| e-test results per subject | `student/list.pl?predmet=<PREDMET>;test=1` | 0.3-0.9 s | 15 KB |
| Automatic whole-subject grading | `student/list.pl?predmet=<PREDMET>;automaticke=1;akce=<AKCE>` | 0.35 s | 26 KB |
| Pass-rate statistics of a subject | `student/hodnoceni.pl?fakulta=..;obdobi=..;predmet=..` | 0.4 s | 16 KB |
| Submission boxes (odevzdávárny) | `student/odevzdavarny.pl` | 0.5 s | 28 KB |

**No machine-readable calendar export exists** (no iCal/ICS/CSV/XML/JSON). Found instead:
- the timetable "dated list" (`typ_vypisu=konani`) — an HTML table of concrete occurrences that
  already applies free days, odd/even weeks and "výuka od N. týdne". This is effectively the
  export we wanted; one request covers the whole semester.
- an **XLSX** export of the same list via GET (`export_do_xls=1`), but it drops the ids
  (subject/room/teacher links) — HTML is strictly better for us.
- **PDF** (`format=pdf`, 8 s, useless for parsing).
- "Konfigurace přenosu událostí do Office 365" (`ca/konfigurace_prenosu_udalosti.pl`): a
  server-side push of "Výuka studenta" and "Termíny studenta" into the user's O365 calendar.
  Not an API, it is a settings form (mutating) — not touched. Worth mentioning to the user as
  a zero-code alternative for calendar sync.

## General conventions

- Base: `https://is.mendelu.cz/auth/...` (authenticated area). Perl CGI scripts (`*.pl`).
- Query separator is `;` in IS-generated links; `&` also works (verified).
- **Always add `lang=cz`.** Without it the language follows the request (curl got English,
  `Content-Language: en`). Our parsers will match Czech header texts, so pin the language.
- Encoding: every HTML response is `Content-Type: text/html; charset=UTF-8` (plus `<meta>`
  UTF-8). No `Content-Encoding` even when `gzip`/`br` is requested — sizes above are on the wire.
- Caching headers: `Expires: now`, `Cache-control: no-cache`, `Pragma: no-cache`. We must cache
  ourselves.
- `X-Frame-Options: SAMEORIGIN` → IS pages cannot be iframed in an extension page.
- No pagination anywhere on the pages we need; every listing is one full table.
- `studium`/`obdobi` are optional on the student-portal pages: without them IS uses the active
  study and the current period (verified on `terminy_seznam.pl`, `pruchod_studiem.pl`,
  `list.pl`). Pass them explicitly once known so a period switch is deterministic.
- Page skeleton (new "univergo" design, jQuery 3.7.1):
  - `<title>` = app name (e.g. `Přihlašování na zkoušky`), good for "which page am I on".
  - `#header .right .info` (date/time + name), `#pfp img[src^="/auth/lide/foto.pl?id="]`.
  - `.user-info a[href*="/auth/lide/clovek.pl?id="]` → **`<PERSON_ID>`**; `.user-info .ident`
    → short study label, e.g. `<FAC> <PROGRAMME-CODE> prez [sem N, roč N]`.
  - `#stranka` = content root. Student-portal pages start with `#titulek` ("Portál studenta",
    `input[name=studium]`, study label, `období – ZS 2026/2027 - PEF`) followed by
    `table.portal_menu` (portal sub-navigation).
  - Help texts: `div.small > span.small`. Messages: `div.uis_msg.{info,tip,ko}`.
  - Data tables: `<table id="tmtab_N">` or `id="table_N"` (N = order on the page, **not**
    stable across tabs of the same app: exam tab 3 uses `tmtab_1`, tabs 1-2 use `table_N`).
    Header row `tr.zahlavi` with `th.zahlavi`; body rows usually `tr.uis-hl-table.lbn`
    (sometimes only `tr.lbn`, zebra `tr.sudy`), cells `td.odsazena`.
  - Icons are `span.uf-icon[data-sysid][aria-label]` with inline SVG. **`data-sysid` is the
    most stable semantic hook** (e.g. `termin-radny`, `doch-pritomen`), `aria-label`/`title`
    carry the human text.
  - Legend: `div.uisLegend > .uisLegendTitle + .uisLegendContent`.
- Parsing strategy recommendation: locate a table by the text of the preceding heading or by
  its header cells (`th` texts), then map columns by header text, not by index. Use
  `tbody > tr`, not the row class.

### Discovering ids

1. `GET /auth/student/moje_studium.pl?lang=cz` (0.6-1.4 s). All portal links carry
   `studium=<STUDIUM>;obdobi=<OBDOBI>`. The "Osobní rozvrh" link carries
   `rozvrh_student=<PERSON_ID>`. The studies table (`th` "Zvolit", "Fakulta", "Studium",
   "Stav studia", "Přihlašování na zkoušky", ...) has one row per study; the active one has
   icon `data-sysid="stav-aktivni"`.
2. Or from any page: `.user-info a[href*="clovek.pl?id="]` → `<PERSON_ID>`; `#titulek
   input[name=studium]` → `<STUDIUM>`.
3. Other periods: e-index `vyber=vsechna_obdobi` / `podrobne_vsechna_obdobi`.

## 1. Timetable

### URL

```
/auth/katalog/rozvrhy_view.pl?rozvrh_student=<PERSON_ID>;zobraz=1;format=<html|list|pdf>;
    typ_vypisu=<souhrn|konani|vyjimky>[;konani_od=D.M.YYYY;konani_do=D.M.YYYY];lang=cz
```

- The on-page form is `method=post`, but the script accepts the same fields as GET params
  (verified for all three `typ_vypisu` and all formats).
- `rozvrh_student` is **required**: without it the script renders a huge all-events table
  (956 KB, 3 s). Moje-studium link also adds `rozvrh_student_obec=1` (not needed).
- Optional checkboxes (GET-able): `poznamky=1` + `poznamky_base`, `poznamky_jiny_areal`,
  `poznamky_zmeny`, `poznamky_dl_omez`, `poznamky_dalsi_ucit` (notes legend), `nezvol_all=2`
  / `zvol_all=1` (show unchosen/all variants — we do not want these for a personal view).
- Footer text: `Platnost: <from> - <to>` and `Poslední změna: <datetime>` — useful as a cache
  key / "changed" indicator.

### `format=list` (recommended)

One table `#tmtab_1`, header (Czech):
`Den | Od | Do | Předmět | Kód | Fak. | Akce | Místnost | Vyučující | Omezení | Kapacita`

- `Den`: `Po` (souhrn) or `Po 14.12.2026` (konani/vyjimky).
- `Od`/`Do`: `11.00`, `12.50` (dot separator, no leading zero; end is the real end, slots are
  50 min + 10 min break).
- `Předmět`: `a[href*="katalog/syllabus.pl?predmet=<PREDMET>"]` + optional `<sup>(1,4)</sup>`
  note refs (only in `souhrn`).
- `Akce`: `Přednáška` / `Cvičení` (others possible: seminář, ...).
- `Místnost`: `a[href*="mistnosti/?zobrazit_mistnost=<ROOM_ID>"]` with text like `Q02`;
  out-of-campus events have plain text (e.g. `Mimo areál CSA (TAK)`).
- `Vyučující`: `i > a[href*="lide/clovek.pl?id=..."]` (abbreviated name).
- `Omezení`: group restriction string, e.g. `1b-(oi4 | 2,3)`.

`typ_vypisu=konani` (dated occurrences) verified behaviour:
- Free days removed (a holiday Tuesday had no rows; a "Volný den" note day had no rows).
- Odd/even weeks applied (a "Lichý týden" exercise appeared only in odd weeks).
- Whole semester (21.9.–20.12.) = 135 rows in 1.5 s / 175 KB. A range with no teaching
  (exam period) returns the table with zero rows (not an error).
- Caveat: notes like "Výuka probíhá 12:30-14:00" are free text and are **not** applied to
  `Od/Do` — show notes from the `souhrn` legend next to events.

`typ_vypisu=vyjimky`: only exceptions within the range (same columns).

### `format=html` (grid)

- Grid table: header `th.zahlavi` per hour (`8.00-8.50`, colspan 10) plus a 2-col break;
  1 column = 5 minutes. A 110-min event = `colspan="22"`.
- Day rows start with `td.zahlavi` = `Po/Út/St/Čt/Pá`; overlapping events add extra rows
  whose first `td.zahlavi` is empty; days separated by `tr.rozvrh-sep`.
- Event cell: `td.rozvrh-pred.pred-vyb` (lecture) / `td.rozvrh-cvic.cvic-vyb` (exercise), inside
  `div`: room link, ` / ` restriction, `<br>`, subject link + `<sup>(notes)</sup>`, `<br>`,
  `<i>` teacher link.
- Legend `div.uisLegend`: event-type colours and the numbered notes table
  (`(1) Volný den: 28. 9. 2026`, `(3) Lichý týden (dle kalendáře)`, `(8) Výuka od 7. týdne`,
  `(9) Areál: ...`, `(6) Dále vyučují: ...`).
- Only needed if we want IS's own layout; the list format is simpler and complete.

### Exports

- XLSX: add `export_do_xls=1` to a `format=list` URL → `Content-Disposition: attachment;
  filename="export.xlsx"`, mis-labelled `Content-Type: application/x-perl`; one sheet, same 11
  columns, times as decimal numbers (`11`, `12.5`), no ids. `tisk_seznamu=1` is the print view.
- PDF: `format=pdf` → `application/pdf`, ~8 s.
- iCal/CSV/XML/JSON: none found (searched all fetched pages and the CA area).

### Teaching weeks

`/auth/ca/prehled_tydnu.pl?studium=<STUDIUM>;obdobi=<OBDOBI>;lang=cz` — text
`Období: ZS 2026/2027 - PEF, 21. 9. 2026 - 20. 12. 2026`, table `#tmtab_1`:
`Číslo týdne | Od | Do | Kalendářní týden` (`1. týden | 21.09.2026 | 27.09.2026 | lichý`).
Academic-year schedule: `/auth/student/harmonogram.pl?obdobi=<OBDOBI>;fakulta=<FAKULTA>` (not
dumped).

## 2. Exams (Přihlašování na zkoušky) — READ ONLY

```
/auth/student/terminy_seznam.pl?studium=<STUDIUM>;obdobi=<OBDOBI>;zalozka=<1|2|3>;lang=cz
```

`zalozka`: 1 = current terms (default), 2 = historical terms of the period, 3 = subjects
without any term. Tab links are in the second `table.portal_menu`.

Filter form (`filtr_predmet`, `filtr_druh`, `filtr_vypsal`, submit `jen_predmet`) is POST;
not needed — filter client-side.

### Tab 1 (308 KB, ~2-2.5 s — the slowest page; cache it)

Three tables, each preceded by a heading text:

| Heading | Table | Columns |
|---|---|---|
| `Kde jsem přihlášen?` | `#table_1` | `Poř. | Kód | Předmět | Období | Datum termínu | Kde | Druh (forma) | Vypsal | Přihlášeno | Typ termínu | Přihlašování od/do, Odhlašování do | Info | Odhlásit` |
| `Kam se mohu přihlásit?` | `#table_2` | `Poř. | Stav | Kód | Předmět | ... | Operace | Přihlásit` |
| `Kam se přihlásit nemohu?` | `#table_3` | `Poř. | Kód | Předmět | ... | Operace` |

Cell formats:
- `Datum termínu`: `16.12.2026 15:00 (st)`.
- `Kde`: `a[href*="mistnosti/index.pl?zobrazit_mistnost=..."]`, text `Q01 (ČP)` /
  `Studovna PEF (ČP)`.
- `Druh (forma)`: `zkouška`, `zápočet - průběžný`, `průběžný test 1`, `zápis na cvičení`,
  optionally followed by `(písemná)` / `(praktická)`.
- `Přihlášeno`: `60/100` (registered/capacity).
- `Typ termínu`: icon only, `data-sysid` = `termin-radny` (řádný), `termin-opravny-1`,
  `termin-opravny-2`, `termin-povinny`.
- The three registration dates are in **one** cell separated by `<br/>`:
  `od<br/>do<br/>odhlašování do`, `--` when unset, format `15.12.2026 12:00`.
- `Stav` (table 2): `data-sysid="termin-vhodny"` / `termin-nevhodny` (no timetable clash /
  clash).
- Other icons: `dekorace-terminy-prihlasene`, `cekarna` (waiting list), `termin-absolvovany`.
- Info: `a[href^="terminy_info.pl?termin=<TERMIN>"]` (`data-sysid="prohlizeni-info"`).

### !!! Mutating GET links on this page (the extension must never fetch, prefetch or "click" these)

| href pattern | icon `data-sysid` / label | Effect |
|---|---|---|
| `terminy_seznam.pl?termin=..;prihlasit_ihned=1` | `small-arrow-right-double` "Ihned se přihlásit na termín" | **registers immediately** |
| `terminy_seznam.pl?termin=..;odhlasit_ihned=1` | `small-arrow-right-double` "Ihned se odhlásit z termínu" | **unregisters immediately** |
| `terminy_seznam.pl?termin=..;aktivace=1` | `terminy-pes` "Hlídat termín" | turns on a watchdog |
| `terminy_prihlaseni.pl?termin=..` | `base-op` "Přejít do aplikace Přihlášení/Odhlášení" | registration app: the GET shows the term and one POST form (opened once, 2026-12-20, with the owner's approval; see below) |
| `terminy_seznam.pl?termin=..;zobraz_duvod=1` | `studevid-nesplnene-povinnosti` "Zobrazit důvod" | probably read-only, not opened |
| `onclick="favourite(id, v)"` | `hvezda-(ne)svitici` | `$.post("/auth/oblibeny_predmet_conf.pl", {user, sysid, value})` |

The registration app of a free term while another term of the same subject and kind is held (the swap; ids are
placeholders): the term's detail table, then the page's only form,

```html
<form method="post" action="/auth/student/terminy_prihlaseni.pl" enctype="application/x-www-form-urlencoded">
  <input value="cz" name="lang" type="hidden"/><input value="<TERMIN>" name="termin" type="hidden"/>
  <input value="<STUDIUM>" name="studium" type="hidden"/><input value="<OBDOBI>" name="obdobi" type="hidden"/>
  <div class="uis_msg info">Jste přihlášen na jiném termínu stejného druhu, který se koná DD.MM.YYYY HH:MM.</div>
  <span class="small">… Pokud se na tento termín přihlásíte, budete z původního termínu odhlášeni.</span>
  <input value="<HELD TERMIN>" name="odhlas_termin" type="hidden"/>
  <input value="Přihlásit na termín" name="odhlasit_prihlasit" type="submit"/>
</form>
```

No token; UTF-8. IS+ sends exactly this form (`swapRegistration` in `src/lib/registration.ts`); the POST itself was
never sent by an agent, so IS's answer to it is known only from reIS ("Operace byla úspěšně provedena").

So "GET = safe" does **not** hold in IS. Any generic link crawler, `<link rel=prefetch>`,
hover-preview or "open all" feature in the extension must use an allow-list of scripts+params.

### Tab 2 (history)

Heading `Moje absolvované termíny`, `#table_1`, columns
`Poř. | Zúč. | Kód | Předmět | Období | Datum termínu | Kde | Druh (forma) | Vypsal | Přihlášeno | Typ termínu | dates | Info`.
Rows are `tr.lbn` (no `uis-hl-table`). `Zúč.` holds an icon (`termin-absolvovany`). No grade
column — the grade is in the e-index.

### Tab 3

Heading `Kam se ještě nemohu přihlásit?`, `#tmtab_1`: `Kód | Předmět | Garant`.

### Term detail

`/auth/student/terminy_info.pl?termin=<TERMIN>;studium=<STUDIUM>;obdobi=<OBDOBI>;lang=cz`
→ unnamed 2-column key/value `<table>` after the text `Informace o termínu`. Keys:
`Termín pro předmět:`, `Termín vypsal:`, `Druh termínu:`, `Délka trvání akce:` (`70 minut`),
`Typ termínu:`, `Typ Vašeho termínu:`, `Termín vypisován na:` (`16. 12. 2026, 15:00 (st)`),
`Místo konání:`, `Studenti se přihlašují od:`/`do:`, `Studenti se odhlašují do:`,
`Právě přihlášeno na termínu:`, `Kapacita termínu:`, `Rezerva:`, `Program:`, `Forma:`,
`Způsob studia:`, `Místo výuky:`, `Skupina studentů:`, `Testy k termínu:`,
`Požadován zápočet:`, `Poznámka:` (`-- nezadáno --` when empty). Then a table with a
`Kdo jde se mnou na termín` link (not followed). Duration is only here → needed for calendar
end times of exams (N extra requests, 0.4 s each; cache by `<TERMIN>`).

## 3. Subjects and grades

### E-index — `student/pruchod_studiem.pl`

```
/auth/student/pruchod_studiem.pl?vyber=<v>;studium=<STUDIUM>;obdobi=<OBDOBI>;lang=cz
```
`vyber`: `podrobne_vybrane_obdobi` (default, detailed current period),
`vybrane_obdobi`, `vsechna_obdobi`, `podrobne_vsechna_obdobi`, `stat_info`,
`zobrazeni_percentilu`.

Default view:
- Text `ZS 2026/2027 - PEF:` then `#tmtab_1`, columns
  `Kód | Předmět | Povinnost | Jaz. | Uk. | Pokus | Výsledek | Zadáno | Zadal | Kredity | Způsob`.
  - `Předmět`: `a[href*="syllabus.pl?predmet=<PREDMET>"]` + favourite star (`id="fav_<PREDMET>"`).
  - `Povinnost`: icon `predmet-povinny` / povinně volitelný / volitelný (`aria-label`).
  - `Uk.`: `zk` (exam), `záp` (credit), `zak` (classified credit / sport).
  - `Způsob`: icon `vyuka-normalni` etc.
  - Rows `tr` with class `""` / `" sudy"` (zebra).
  - **Caveat:** this account is in its first semester, so `Pokus/Výsledek/Zadáno/Zadal/Kredity`
    are empty in the live data; the exact format of filled results (grade letter, attempt
    links — the help text says the attempt number is clickable) is **unverified**. Re-check
    after the exam period or on an older account.
- `#tmtab_2` "Přehled se statistickými údaji o studiu v tomto období": label/value rows
  (zapsané/získané/nezískané kredity, průměry with comma decimals `N,NN`).
- Legend with Povinnost/Způsob meanings.

### List záznamníku učitele (attendance + continuous assessment) — `student/list.pl`

`/auth/student/list.pl?studium=<STUDIUM>;obdobi=<OBDOBI>;lang=cz` (89 KB, ~1 s)

`#tmtab_1` with a two-row header (`tr.zahlavi`): `Předmět | Rozvrhová akce | Kdy 1..12 | Operace | Nastavení`.
- One block per subject: first row has `td[rowspan]` with `a[href*="syllabus.pl?predmet="]`
  text `EBC-XXX Name`; one row per timetable event, text like
  `EBC-ALG Cv Čt 13.00-14.50 Q07 Každý týden` (`L`/`S` = odd/even).
- Attendance cells: `td[id="<AKCE>_<occurrence id>"][title="23. 9. 2026, 11.00-12.50, Q02"]`,
  icon `doch-pritomen` ("Účast") / `doch-neomluven` ("Absence"), empty = not recorded.
  The icon `aria-label` repeats date+room+status.
- Operace column (per subject, `rowspan`), `-` when not available:
  - `list.pl?...;predmet=<PREDMET>;prubezne=1` (`hodnoceni-prubezne` "Průběžné hodnocení")
  - `list.pl?...;predmet=<PREDMET>;automaticke=1;akce=<AKCE>` (`auto-hodnoceni`)
  - `list.pl?...;predmet=<PREDMET>;test=1` (`etesty-body` "Výsledky testů")
  - `../dok_server/slozka.pl?ds=1;id=<FOLDER>` subject document folder (`post-slozky`)
- Nastavení: `list.pl?...;predmet_e=<PREDMET>;email_on=1` = **mutating GET** (turns on e-mail
  notifications). Never fetch.

#### `prubezne=1` (Průběžné hodnocení)

No ids/classes; sequential markup inside `#stranka`:
```
<span style="font-size:1.125rem;font-weight:bold">Předmět - EBC-XXX Name</span>
<big><b>Archy ze cvičení - <group or "všichni studenti"></b></big>   (section)
<b><sheet name></b>                                                   (sheet)
  <table> th: Slučka | 1 | 2 | ... | Součet </table>                  (point sheet)
  or <table> th: Výsledek | Datum | Udělil </table>                   (credit sheet, e.g. "započteno")
  or text "V tomto archu nemáte dosud zadány žádné hodnoty."
"Poslední změnu provedl(a): <a>Name</a> dne 11. 12. 2026."
```
Values counted into sums are `<span style="color: blue" class="small">N</span>`; sums are
`<b>`. Parse by walking siblings: `big` → section, `b` → sheet, next `table` or text.

#### `test=1` (e-tests)

One table: `Název testu | Dosaženo bodů | Max. bodů | Způsob interpretace výsledků | Úspěšnost | Odevzdáno | Správce | Podrobnosti`
(`N,NN`, `N`, `NN,NN %`, `DD. MM. YYYY HH:MM`).

#### `automaticke=1` (Celopředmětové hodnocení)

Definition table (grade thresholds as text, e.g. `A - 90 B - 83 ...`) + `#table_1` with a
3-row merged header (categories: Testy / Průběžné hodnocení / Přenos z přednášek / Celkem /
Návrh známky / Přenesení / Zkušební zpráva; per category `Body min. (x)` and `Zisk (w)`).
Merged headers → parse by position after flattening; lower priority.

### Hodnocení úspěšnosti předmětů (pass-rate stats, not personal)

`/auth/student/hodnoceni.pl` → faculty tiles (`div.vyber-fakult`, links `?fakulta=<FAKULTA>`)
→ periods `#tmtab_1` (`Název období | Začátek | Konec | Zvolit`, links `?fakulta=..;obdobi=..`)
→ subject index by letter (`;pismeno=A`, `all`) → subject:
`hodnoceni.pl?fakulta=<FAKULTA>;obdobi=<OBDOBI>;odkud=;program=0;predmet=<PREDMET>;pismeno=;lang=cz`
→ `Garant předmětu: ...`, `Ukončení: zápočet`, `#tmtab_1` `Termín | zap | nezap | zap-nedost`
(per attempt; exam subjects have grade columns) + charts `#graph_N`. Note the `predmet` id is
per period (different id for the same subject code in another year) — mapping by code needed.
Good for a "how hard is this subject" badge.

### Informace o mém studiu — `student/studium.pl`

Key/value table (`Typ studia:`, `Program:`, `Forma:`, `Nutný počet kreditů k odstudování:`,
`Počet zapsaných/získaných kreditů za celé studium:`, `Stav studia:`, ...). Contains sensitive
fields (card number, person id) — read only what we need.

### Zápisový list / registration

- `student/registrace.pl` is the live registration app for the next period (POST form,
  checkboxes `_mazane_predmety`, links `_rozbal`, `_sablona`, `zadani_zadosti.pl`). Out of
  scope, high risk — do not automate.
- Printable documents: `student/tisk_dokumentu.pl` (`reg_arch_tisk=1` = registration sheet,
  `potvrzeni_tisk`, `prehled_tisk_el` sealed PDFs). Not dumped (generate documents).

## 4. Odevzdávárny — `student/odevzdavarny.pl`

`/auth/student/odevzdavarny.pl?studium=<STUDIUM>;obdobi=<OBDOBI>;lang=cz` (0.5 s, 28 KB).
Three unnamed `<table>`s, each preceded by a heading text:
- `Kam mohu odevzdávat`: `Název předmětu | Název | Typ | Vypsáno pro | Dokdy | Téma | Podrobnosti | Počet souborů | Pokyny | Vypsal | Vkládat soubory`
- `Odevzdávárny s odevzdanými soubory`: `... | Otevřená | Body | Podrobnosti | Počet souborů | Pokyny | Vypsal | Zobrazit soubory`
- `Kam nemohu odevzdávat`: `... | Otevřená | ...`
Empty table = single row `Nenalezena žádná vyhovující data.` `Dokdy` = `08.11.2026 23:59`;
`Vypsáno pro` = event text (`Út 9.00-10.50 Q16 (cv., lichý)`).
Links: `odevzdavarny.pl?...;odevzdavarna=<ID>;podrobnosti=1` (detail, read-only) and
`odevzdavarny_odevzdani.pl?...;odevzdavarna=<ID>` (upload app — do not open).
Deadlines here are a cheap win for the calendar/"upcoming" view.

## 5. Session, auth, CORS

- Session cookie: single `UISAuth` on `is.mendelu.cz`, path `/`, `Secure`, `HttpOnly`, session
  lifetime (no expiry), **no `SameSite` attribute** (Chromium treats it as `Lax`).
- **Expired / missing session:** `HTTP 403 Forbidden` (no redirect), body is the login page:
  `<title>Přihlášení do systému</title>`, `form[action="/system/login.pl"]` with hidden
  `destination=<requested path>`, `#loginform`, `#errors_place`. With an invalid cookie the
  response also sends `Set-Cookie: UISAuth=...; expires=1971` (clears it). Detection rule for
  the extension: `status === 403` **or** body contains `action="/system/login.pl"`; then show
  "Přihlas se do IS" with a link to `https://is.mendelu.cz/auth/` (IS will bounce back via
  `destination`). Logged-in pages return 200 with `.user-info`.
- CORS: every response has a fixed `Access-Control-Allow-Origin: https://localhost.that.never.exists/`
  + `Vary: Origin` regardless of `Origin` (tested `chrome-extension://…`, the IS origin,
  a foreign origin). No `Access-Control-Allow-Credentials`. `OPTIONS` → `405 Method Not Allowed`
  (one unauthenticated OPTIONS request was sent to check this — the only non-GET in this
  research, no cookie, no side effect). So ordinary web origins cannot read IS.
- What works for an MV3 extension (reasoning, not yet tested in a browser):
  1. **Content script on `https://is.mendelu.cz/*` doing `fetch('/auth/...')`** — same-origin
     request, cookies sent, no CORS involved. Most robust; only works while an IS tab is open.
  2. **Service worker / extension page `fetch(..., {credentials: 'include'})`** with
     `host_permissions: ["https://is.mendelu.cz/*"]` — extension fetches with host permission
     bypass CORS. Chromium treats extension-initiated requests to hosts they have permission
     for as same-site, so the `Lax` cookie should be attached. Risk: Vivaldi/Chrome
     third-party-cookie blocking settings; **verify in Vivaldi** before relying on it
     (background refresh of exams/timetable depends on it).
  - In both cases parse with `DOMParser` (no DOM in a service worker → use an offscreen
    document or a lightweight HTML parser there).
- `X-Frame-Options: SAMEORIGIN`: no iframing IS inside extension pages.
- `/auth/system/logout.pl` is a GET logout link in the menu — another URL to keep out of any
  automated fetching.

## 6. Response times (curl, warm, 3 runs, TTFB ≈ total)

| Page | total |
|---|---|
| `terminy_seznam.pl` (tab 1) | 2.0-2.5 s |
| `rozvrhy_view.pl` list, whole semester | 1.0-1.5 s |
| `rozvrhy_view.pl` list, one week | 0.4-0.6 s |
| `rozvrhy_view.pl` PDF | 8.1 s |
| `list.pl` | 0.9-1.0 s |
| `moje_studium.pl` | 0.6-1.4 s |
| `pruchod_studiem.pl` | 0.4-0.9 s |
| `list.pl?prubezne=1` / `test=1` | 0.3-0.9 s |
| `terminy_info.pl`, `odevzdavarny.pl`, `prehled_tydnu.pl`, `studium.pl` | 0.3-0.5 s |
| `/auth/` home | 1.3-2.0 s |
| 403 login page | 0.15 s |

Implication: a full dashboard refresh (timetable semester + exams + e-index + list) ≈ 5 s
sequential, ~2.5 s in parallel. Cache aggressively (stale-while-revalidate), refresh exams
more often than the timetable (timetable has `Poslední změna` to compare).

## 7. Safe-fetch allow-list for the extension (proposal)

Allow only these script + param combinations; reject any URL containing
`prihlasit_ihned`, `odhlasit_ihned`, `aktivace`, `email_on`, `logout`, `_odeslat`, `export_do_xls`
(unless explicitly wanted), or scripts `terminy_prihlaseni.pl`, `odevzdavarny_odevzdani.pl`,
`registrace.pl`, `oblibeny_predmet_conf.pl`, `zadani_zadosti.pl`:

- `katalog/rozvrhy_view.pl` (rozvrh_student, zobraz, format, typ_vypisu, konani_od, konani_do, poznamky*)
- `ca/prehled_tydnu.pl`
- `student/moje_studium.pl`, `student/studium.pl`
- `student/terminy_seznam.pl` (studium, obdobi, zalozka only)
- `student/terminy_info.pl` (termin, studium, obdobi)
- `student/pruchod_studiem.pl` (vyber, studium, obdobi)
- `student/list.pl` (studium, obdobi, predmet + one of prubezne/test/automaticke+akce)
- `student/odevzdavarny.pl` (studium, obdobi, odevzdavarna+podrobnosti)
- `student/hodnoceni.pl` (fakulta, obdobi, predmet, program, odkud, pismeno)

## Open questions

- Format of filled e-index results (`Výsledek`, attempts) — no graded subject on this account yet.
- Whether a service-worker fetch carries `UISAuth` in Vivaldi with its default cookie settings.
- Session idle timeout length (not measured; the cookie is a session cookie).
- `harmonogram.pl`, `seznam_osnov.pl` (e-osnovy), `temata_prihlasovani.pl` not dumped.
