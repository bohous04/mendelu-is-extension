# E-osnovy (eLearningové osnovy)

Captured 2026-12-21 with a student session (first-semester PEF student), GET only. Raw pages are in
`raw/` (gitignored); names and ids below are placeholders.

## Pages

- List: `GET /auth/elis/student/seznam_osnov.pl?studium=<S>;obdobi=<O>;lang=cz` (linked from the student portal
  menu as "E-osnovy předmětů"). Without `studium`/`obdobi` the page renders but the table has no rows.
  One table, header row: Název předmětu | Název osnovy | Stav | Založil | Založeno | Podrobnosti | Statistiky | Vstup.
  Row cells: subject link (`/auth/katalog/syllabus.pl?predmet=<P>;zpet=…`), outline name (e.g. "E-test"), a state
  icon (`/icons.svg?…#uc-glyph<N>`), creator (`/auth/lide/clovek.pl?id=…`), date `dd.mm.yyyy`, then three links:
  - Podrobnosti: `seznam_osnov.pl?studium=<S>;obdobi=<O>;zobrazit=<ID>;lang=cz` — display only.
  - Statistiky: `seznam_osnov.pl?studium=<S>;obdobi=<O>;statistiky=<ID>;lang=cz` — display only.
  - Vstup: `seznam_osnov.pl?studium=<S>;obdobi=<O>;osnova=<ID>;lang=cz` answers **302** to
    `seznam_osnov.pl?provest=1;omezit=<M>;osnova=<ID>;…` ("provést"). Not followed. Treat `osnova=` and `provest`
    as off-limits for automatic fetches (FORBIDDEN_PARAMS if this script is ever allow-listed).
- Podrobnosti ("Informace o osnově"): label/value rows — Název, Popis, Typ (e.g. "tématická osnova"), Historie
  (ano/ne), Omezení času (ano/ne), Dostupnost (`d. m. yyyy hh:mm – d. m. yyyy hh:mm`, the whole outline's window),
  Založeno, Založil. No module list, no test dates.
- Statistiky ("Statistika osnovy <name>"): filter form (module, activity type, sort), then a table
  Aktivita | Typ | Stav | Modul | Počet přístupů | Poslední přístup | Podrobnosti, e.g. "Průběžný test | (icon: cvičný
  test) | (icon) | Modul s průběžným testem | 2 | dd.mm.yyyy hh:mm". Type and state are icons explained by a legend
  (states: aktivní / neproběhlé / ukončené / bez obsahu; types include cvičný test, studijní text, odevzdávárna,
  téma diskuze, …). Then a per-day access calendar. Per-activity detail link carries `stat_menu_id`, `stat_student`,
  `stat_aktivita`.

## What this gives a "Testy a zkoušení" view

- Which subjects have an e-osnova, its availability window, and its activities with type (a test is "cvičný test"),
  state (active / not yet / ended) and the student's last access — all from the list + Statistiky, display GETs.
- Not here: a test's own open/close time or its result. Results of IS e-tests are in Záznamník (`list.pl?test=1`,
  already parsed). The module's dates sit behind Vstup (`provest=1`), which is not fetched.
