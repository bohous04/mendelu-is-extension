# Vývěska: the new-posts page also marks posts read

Checked 2026-12-17 with one GET of `/auth/vyveska/nove_prispevky.pl?zalozka=2;lang=cz` (live IS, student
session, nothing submitted). Only the form's field names are recorded here, no post content.

The page holds one form:

- `<form method="post" action="/auth/vyveska/nove_prispevky.pl">`
- `oznacene` (checkbox, one per listed post, value = post id)
- `lang` (hidden), `on` (hidden, paging/state)
- submit `oznacit_jako_prectene` ("Vybrané označit jako přečtené")
- submit `oznacit_vse_jako_prectene` ("Všechny označit jako přečtené")

So the script that lists new posts is also the one that marks them read. A plain GET of the listing changes
nothing; the dashboard fetches only the constant listing URL. IS Perl scripts read GET parameters as well as
POST, so `oznacit` and `oznacene` are in `FORBIDDEN_PARAMS` (`src/lib/is.ts`) and in `MUTATING`
(`scripts/shot.mjs`, which the app test modes copy at build time).
