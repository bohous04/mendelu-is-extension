# Study plan, results of all periods, submission boxes (for Předměty)

Read from saved pages of one account in its first semester (2026-12). Ids and names here are made up. "Unverified" = that
account cannot show it.

## Kontrola plánu: `GET /auth/studijni/studijni_povinnosti.pl`

Display only. Parameters used: `studium`, `obdobi` (numeric), `lang=cz`; `razeni=obdobi` is the default order (same
page), `razeni=plany` groups by plan and is not used. The ids come from the student portal menu's own link
("Kontrola plánu"), which every student page carries, so the app reads `pruchod_studiem.pl?lang=cz` first.
Unverified: whether the page answers without the ids.

One table, no `thead`; rows in order:

| Row | How to tell |
|---|---|
| spacer | one cell, `&nbsp;` |
| section | one cell, `<span style="font-size: …">`: "1. semestr ZS 2030/2031 - FAK", "3. semestr (dosud neaktivní)", "Skupiny předmětů pro celý plán", "Skupiny předmětů společné pro všechny studijní plány" |
| plan or specialisation block | one cell, `<b>`: "B-TEST prez - ZS 2030/2031", "Volitelné předměty za celé období daného studia" |
| header | `tr.zahlavi`: Kód, Název předmětu, Ukončení, Kredity, Zapsáno, Stav |
| group | icon + one cell: "Skupina předmětů povinných / povinně volitelných (min. N př.) / volitelných (min. N kr.) - SPLNĚNA / NESPLNĚNA chybí N předmětů" |
| empty group | "Skupina neobsahuje žádné předměty.", its group row has no fulfilment |
| subject | six cells |

- Subject id: the syllabus link, but IS links it only in semesters that have a period. Elsewhere only the favourite star's
  `id="fav_<id>"` has it (the two agree where both exist). The star's click changes the favourites: never trigger it.
- States, with the page's own legend: SPLNĚNO (date) = passed, ZAPSÁNO = enrolled and studied now, NEZAPSÁNO = not studied
  so far. "Zapsáno" counts enrolments ("1x").
- An enrolled subject does not count as fulfilled: with 6 required, 1 passed and 5 enrolled the group says "chybí 5".
- 999 credits on "Uznaný předmět ze zahraničního výjezdu" is a placeholder.
- The voluntary section lists only the electives the student already has. It is no offer.

Unverified: how a failed subject that must be repeated shows (the legend has no state for it; the app prints
"zapsáno už N×" when NEZAPSÁNO comes with a count above zero, and claims nothing more), a group whose minimum is in
credits and not fulfilled ("chybí N kreditů" is assumed), plans of other faculties and follow-up studies.

## E-index of all periods

`pruchod_studiem.pl?vyber=podrobne_vsechna_obdobi;studium=…;obdobi=…;lang=cz`: a bold "ZS 2030/2031 - FAK:" above each
period's table (the columns of the one-period page) and its statistics. Seen with one period only: several in a row are
unverified and follow reIS's reading of the page.

## Odevzdávárny: `odevzdavarny.pl`

Three tables: open (column "Vkládat soubory"), with submitted files ("Body"), closed. Besides what is-live.md lists: "Téma" is
`<i>volné</i>` without one; "Pokyny" is an icon with the text as escaped HTML in `uis.box.open_fixed('1','…')`;
"Podrobnosti" links the read-only detail (`odevzdavarna=<id>;podrobnosti=<id>`) and is missing for some closed boxes. The
last column leads to `odevzdavarny_odevzdani.pl` (upload): never fetched or linked.

## Free electives

Nothing on a plain page says what can be enrolled as a free elective next semester. The catalogue search
(`/auth/katalog/index.pl`) ignores GET parameters and answers only its POST form, so it is not used. The nearest source is
`hodnoceni.pl?fakulta=…;obdobi=…;pismeno=all`: every subject the faculty taught in that period (Kód, Název předmětu with
that run's syllabus link, Garant, Studentů, Zvolit), 237 for PEF in LS 2025/2026; no credits, no completion. The faculty's id is
stated only in syllabi ("Fakulta:"), so it is read from a required subject's syllabus and accepted when that faculty's periods
carry the student's own code ("… - PEF"). The sports centre lists no periods. Code prefixes seem to mean degree and language
(EB/EN, trailing A/C); that is a guess from the list and the app does not use it.

## Enrolment: `/auth/student/registrace.pl`

A POST application. The app only links it (`?studium=…;lang=cz`). Unverified: whether that address opens it directly without
`obdobi`, and what it shows while enrolment is closed.
