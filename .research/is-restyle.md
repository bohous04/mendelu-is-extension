# IS restyle: scope and plan ("modernised look of the whole IS")

Status: research, 2026-12-15. Based on 36 GET-only HTML dumps of IS pages (`.research/raw/restyle/`, gitignored,
contain personal data), the four IS stylesheets (`.research/raw/restyle/css/`), baseline screenshots
(`.shots/baseline/is-template-*.png`) and a throw-away prototype stylesheet (`.research/restyle-proto/`,
screenshots `.shots/baseline/proto-*.png`). The page dumps include personal data, so this document uses placeholders.

## 1. Key finding: there is one page shell, not many templates

IS is already on the newer "univergo" design. Every one of the 36 pages surveyed (home, Portál studenta, exams, e-index,
teacher's notebook sheet (list.pl), subject syllabus, timetable view, document server, storage, e-syllabi, submission boxes, mail,
discussion forum, settings, people, catalogue search, timetable calendar, help, …) uses **the same HTML shell**:

```
body
  div.wholepage
    div#menu-popup[data-active]        user menu (opens from the avatar): .menu-pages > .items > a.item, .badge, .lang-switcher
    div#header                         .left: img#uis-logo + [role=heading] a  |  .right: .info (holiday name/date/user) + #pfp img
    nav[aria-label=breadcrumb]         ol.breadcrumb > li.breadcrumb-item(.active) ; .buttonsinbreadcrumbs (.searchinbreadcrumbs, .helpinbreadcrumbs)
    div#stranka                        CSS grid; optional portlet areas [data-portletbar-position=top|left|bottom]
      main                             (some apps still use .mainpage; IS comment "2026-11-27: temporary bridge for .mainpage and <main>")
        [form method=post]             many apps wrap the whole content in a form
        div#titulek > h1 + div + hr.uisseparator     (16/36 pages, the portal family)
        table.portal_menu              tabs, 1–3 rows (20/36 pages)
        div.small                      grey intro paragraph (35/36)
        table.form-edit                filter/edit forms (10/36)
        table > thead > tr.zahlavi > th.zahlavi      data tables (18/36)
              tbody > tr.lbn.uis-hl-table > td.odsazena[align][nowrap]
        div.uis_msg.(ok|ko|info|tip|nevim)           message boxes (5/36)
        div.uisLegend > .uisLegendTitle + .uisLegendContent   (10/36)
      div.pseudostrap-activated
  div#uis-control-data
```

There is **no left menu** any more: navigation is breadcrumb + `portal_menu` tabs + the avatar popup. So the job is
"restyle ~12 widgets in one shell", not "restyle N templates". Variation lives in the content widgets below.

Stylesheets loaded on every page: `/css/univergo.css` (217 KB, 5,891 lines, the whole design), `/css/uisbox.css`
(modal boxes), jQuery UI 1.14.2 theme. Some pages add `/css/menitka.css` (home tiles), `/css/jstm/jstm.css` (sortable/filterable
tables, 9/36), `/css/tree.css` (document-server tree), `/css/tagy.css`, `/css/uisjs/uissuggest.css` (autocomplete).
JS: jQuery 3.7.1 + migrate, `uis.js`, `pseudostrap.js`, `univergo.js`, `icons.js`.

### Design facts that matter for an override
- **Accent colour is per faculty, inline**: `<html style="--accent-color: #8dbe47">` (PEF green); univergo derives
  `--accent-color-text` (oklch relative colour) and `--accent-color-text-contrast` (`contrast-color()`). Our sheet must use
  `:root { --accent-color: … !important }` to beat the inline value (this works in the prototype). Better: keep the faculty hue and
  derive our tokens from it with `oklch(from var(--accent-color) …)`.
- Root font: `html { font-size: 1.1rem !important }`, body `font-size: .8rem`, Roboto from `/font/Roboto.ttf`. Everything
  in univergo is rem-based, so changing the html size rescales the whole IS (prototype set 1rem; that shrinks it ~9 %).
- univergo.css has **84 `!important`**s (e.g. `.portal_menu td` padding, `td.odsazena`/`zahlavi` padding, body font-family),
  444 hard-coded colour literals, and only two custom properties used for theming (the accent). **No `@media print` and no
  `prefers-color-scheme`** anywhere.
- Icons are `span.uf-icon.(xs|sm|md)` with stacked inline `<svg><use href="/icons.svg#uc-glyphNNNN">` layers coloured
  by **inline custom properties** `style="--uc-fill-inner:#191970; --_left…"`. Fill counts across the dumps: `#191970` (midnight
  blue outline) 1,911×, `#FFFFFF` 338×, `#778899` 172×, `#008000` 152×, `#FF0000` 93×, `#231f20` 36×. A stylesheet can remap
  them with `svg[style*="--uc-fill-inner:#191970"] { --uc-fill-inner: … !important }`.
- Legacy presentational attributes still common: `td[align]` 3,764×, `td[nowrap]` 636×, `td[valign]` 254×, `td[width]` 64×,
  `<font color>` 17×, `bgcolor` 4×. Inline `style` colours: `color: blue` 61× (timetable), `color:black` 50×, `color:#8dbe47` 36×.
- Zebra striping: `tr:nth-child(even of .lbn:not(...hidden))` → `#e7eaed`; `tr.sudy`; hover `tr.uis-hl-table:hover #f0f0f0`.
  User preference "Vypnutí podbarvení řádků" (row striping off) exists server side.
- Sticky table headers: `table:not(.nostickyheaders) > thead.zahlavi | tr.zahlavi-int | tr.zahlavi-middle { position: sticky; top: 0 }`.
- Mobile breakpoint `width < 768px` exists throughout univergo.
- IS settings → "Vzhled informačního systému" (`pref.pl?zalozka=3`) has **no theme/dark option**: only side portlet width,
  noticeboard count, HTML-editor default, autocomplete, row striping, holiday in header, colour print. Portlets
  (`[data-portletbar-position]`) appear only when the user configures them, so this is a layout variant we must cover.

## 2. Widget inventory → selectors one injected stylesheet must cover

Ordered by reach (pages out of 36 that use it).

| # | Widget | Selectors | Reach | Notes |
|---|---|---|---|---|
| 1 | Tokens / base | `:root` (`--accent-color*` !important), `html`, `body`, `a, .fakelink`, `h1`, `hr.uisseparator`, `:focus-visible`, `::selection` | 36 | html bg is `#fff` in univergo; body has no bg → set both |
| 2 | Header | `#header`, `#header .left img#uis-logo`, `#header .left [role=heading] a`, `#header .right .info`, `.info .dvdr`, `#pfp`, `#pfp img` | 36 | height fixed `5.5rem`; logo is a dark-on-transparent SVG (needs a dark variant/filter) |
| 3 | User popup menu | `#menu-popup`, `#menu-popup[data-active=true]`, `.menu-pages > .items`, `.user-info`, `.ident`, `a.item`, `.badge`, `.dvdr`, `.lang-switcher` | 36 | animated by univergo.js via data attributes; restyle only colours/radius |
| 4 | Breadcrumb bar | `nav[aria-label=breadcrumb]`, `ol.breadcrumb`, `li.breadcrumb-item(.active)`, `li + li::before`, `.dropdown > [data-dd] > .dropdown-menu`, `.buttonsinbreadcrumbs [data-icon-in-crumbs]`, `.uf-icon[data-sysid=base-home]` | 36 | bar background = accent today; univergo selectors are long (spec 0,3,3+), so use `!important` |
| 5 | Page frame | `#stranka`, `#stranka > main`, `.mainpage`, `#stranka [data-portletbar-position=top|left|bottom]` | 36 | grid; keep grid areas, only add surface/padding |
| 6 | Intro text | `div.small`, `span .small, div .small` (fixed `width: 810px`), `td .small`, `span.small` | 35 | kill the fixed 810px width, use `max-width: 70ch` |
| 7 | Icons | `.uf-icon`, `.uf-icon.xs/sm/md`, `svg[style*="--uc-fill-inner:#191970"]`, `…#231f20`, `…#778899` | 36 | only colour remap; do not touch `--_left/--_top/--_width` (layer positioning) |
| 8 | Tabs | `table.portal_menu`, `.portal_menu tr`, `.portal_menu td:not(.portal_menu_hole)`, active = `td.active` **or** `td:has(> b)`, `td.portal_menu_hole`, `.portal_menu_wrapper`, `hr.portal_menu_sep`; numbered rows on settings/syllabus pages | 20 | IS marks the active tab by wrapping the link in `<b>`; `:has(b)` works (prototype) |
| 9 | Data tables | `table:has(> thead > tr.zahlavi, > tbody > tr.zahlavi)`, `tr.zahlavi > th/td`, `th.zahlavi`, `td.zahlavi`, `tr.zahlavi-int`, `tr.zahlavi-middle`, `td.odsazena`, `tr.lbn`, `tr.uis-hl-table(:hover)`, the `nth-child(even of .lbn…)` rule (must be repeated verbatim to override), `tr.sudy`, `table.detailni_ramecek`, `table.strom`, `td.uzke` | 18 | header cells are `th` in new apps, `td.zahlavi` in older ones; both needed |
| 10 | Forms | `table.form-edit` (label/field grid), `input[type=text/password/search/number/date]`, `select` (uses a background-image arrow), `select[multiple]`, `textarea`, `input[type=checkbox/radio]` (custom-drawn in univergo with `::before`), `input[type=submit/button/reset]`, `.important_btn`, `.loading` (spinner bg), `input.uisSearchInput/.uisSearchButton`, `.reqfields`, `.errfield/.invalid` | 15 | no `<button>` elements in the student pages; all buttons are `input[type=submit]` |
| 11 | Legend | `div.uisLegend`, `.uisLegendTitle`, `.uisLegendContent` (nested tables) | 10 | collapsible via JS |
| 12 | jstm tables | `/css/jstm/jstm.css`: `.jstm-sort-header`, filter row, `.JSTFFilteredRow` | 9 | sort/filter widgets inside header cells; check after restyle |
| 13 | Messages | `div.uis_msg` + `.ok/.ko/.info/.tip/.nevim` (HSL via `--_main_color`), `.uis_msg a` | 5 | already modern; only radius/spacing; dark mode needs lighter `--_bg_perc` |
| 14 | Home page | `.zasadky-container`, `.zasadka`, `table.zasadky-crit/-warning/-info`, `.vyveska`, `#menitko`, `.menitka-layout`, `.menitko-all`, `.polozky-obal`, `.menu-drzak`, `.ramecek-boky`, `.polozky-obr`, `.sekce-nadpis`, `.menusectionsetup/close` (menitka.css) | 1 | skip if our extension replaces `/auth/` with its own app (as reIS does) |
| 15 | Timetable grid | `td.rozvrh-pred`, `td.rozvrh-cvic`, `.pred-vyb`, `.cvic-vyb`, `.rozvrh-pred a`, `tr.rozvrh-sep`, inline `color: blue` links | 1 (high traffic) | hard-coded neon green/cyan; needs its own palette |
| 16 | Trees | `div.tree`, `div[id$=_tree]`, `/css/tree.css`, `.node-container/.node-icon/.node-label` | 2 | document server, mail folders; connector lines are images |
| 17 | Modals/widgets | `uisbox.css` boxes (opened by `uis.box.open_fixed`), jQuery UI: `.ui-widget-content`, `.ui-widget-header`, `.ui-dialog`, `.ui-datepicker`, `.ui-autocomplete`, `.toast` | all (on demand) | generated by JS after load, so only visible after interaction |
| 18 | Misc | `.hider`, `.tip`, `.app-ikona` (+ `.app-ikona-text`) icon grids on the portal, `.rada-ikon`, `.flex-container`, `.badge`, `span.nowrap` | few | low priority |

Rough size: ~250–350 lines of CSS for 1–11 + 13 + 15; another ~100 for dark mode.

## 3. Injection mechanics (recommendation)

- Use the manifest's `content_scripts[].css` with `matches: ["https://is.mendelu.cz/auth/*"]` (plus
  `/zp/*`, `/dok_server/` public pages if wanted) and `exclude_matches` for the URLs our own app replaces (`/auth/`,
  `/auth/index.pl*`). Manifest CSS is applied before first paint, which avoids a flash (prototype shows no flash). The
  `run_at: document_start` JS is needed only for a theme switch (set `document.documentElement.dataset.misTheme` from
  `chrome.storage` before paint) and for opt-out per page.
- **Cascade**: injected sheets are author-origin. Expect page sheets to win ties at equal specificity, and univergo
  uses long selectors and 84 `!important`s. The prototype used `!important` on almost every property. Cleaner option: prefix all rules
  with `html[data-mis]` (+0,1,1 specificity) and use `!important` only where univergo already does. *(Not checked against
  Chrome docs: the Context7 lookup failed with an API key error. Before building on this, check the ordering of manifest CSS against page CSS
  in a test.)*
- Wrap everything in `@media screen` so **print keeps IS's own output** (IS has no print stylesheet; it prints screen styles
  with `print-color-adjust: exact` on checkboxes). Optionally add a small `@media print` that hides header/breadcrumb.
- Do not touch layout-critical properties: `display`/`position` of `.portal_menu`, `#menu-popup`, sticky headers,
  `--_left/--_top/--_width/--_height` on icon layers, `#stranka` grid areas, `colspan`/`width` on timetable cells.

## 4. Risks

1. **Wide tables and sticky headers.** Exams (`terminy_seznam.pl`, 13 columns, about 60 rows) and the teacher's notebook sheet (`list.pl`, about 1,550 px wide
   at 1440 px viewport, already overflowing today) depend on intrinsic widths, `nowrap` and `td[width]`. Bigger padding/font
   makes them overflow more. Putting `overflow-x: auto` on `main` (as the prototype did) **breaks `position: sticky`
   thead** because sticky then resolves against `main`, not the viewport. A CSS-only fix cannot wrap each table. Either keep the page-level scroll, or wrap tables
   with a little JS (document_idle) when they are wider than the container.
2. **Timetable** (`rozvrhy_view.pl`): cells use `colspan` over 5-minute slots plus `width="198"`. Padding changes on
   `td` shift the grid; restyle only colours/borders/radius inside cells, not padding.
3. **Forms**: many apps wrap the whole page in `<form method=post>`; restyling is safe, but hiding/reordering anything
   inside forms is not (hidden inputs, `table.form-edit` alignment). Custom checkbox/radio drawing uses `appearance:none`
   + `::before`. Overriding it half-way leaves invisible controls. Either fully own them or leave them.
4. **`!important` arms race / markup churn**: IS is mid-migration (comments dated 2026-11-27 about `.mainpage` → `<main>`);
   `univergo.css` is cache-busted by timestamp and changes often. Write selectors against stable hooks (`#header`,
   `nav[aria-label=breadcrumb]`, `tr.zahlavi`, `.portal_menu`, `.uis_msg`) and add a visual regression run over the 10 pages below.
5. **Specific breakages seen in the prototype**: `#pfp` avatar (circle container 80 px, sizing only the img leaves a
   gap), header university-name link stays dark in dark mode, `select` arrow background-image stays dark, the filter row in
   `form-edit` gets clipped (the submit button cut off) once `main` is narrower, and the active tab must be detected by `:has(b)`, not `.active`.
6. **JS-generated UI** (uisbox modals, jQuery UI datepicker/autocomplete, jstm filters, toasts) is invisible in static
   dumps. It needs interactive checks, using only non-mutating clicks (legend toggles, filter dropdowns).
7. **Rich text editor** in forum/mail is an iframe (CKEditor-like toolbar). The editing area needs `all_frames` +
   `match_origin_as_fallback` to be restyled; otherwise it stays white in dark mode. Acceptable to leave it.
8. **Full-page e-learning mode** ("elektronické opory v celostránkovém módu") renders without the shell. Exclude
   `/auth/elis/ot/*` test-taking pages entirely: restyling an exam in progress is not worth the risk.
9. Root font-size change rescales the whole IS (rem-based): pick one deliberately (prototype: 1rem = about 9 % smaller than IS).

## 5. Dark mode feasibility: medium, doable for the shell + top pages

Works with tokens: shell, tabs, tables, forms, messages, legends (prototype `proto-terminy-dark.png` already looks
coherent). Needs explicit fixes:
- Icons: remap `--uc-fill-inner:#191970` / `#231f20` (outline layers, about 2,000 uses) to a light grey with `!important`.
  Coloured status layers (green/red/orange/gold) can stay.
- Timetable cells: own dark palette for `.rozvrh-pred/.rozvrh-cvic/.pred-vyb/.cvic-vyb` plus `a` colour (inline `color: blue`
  needs `!important` on `td a`).
- Logo `img#uis-logo` (SVG, dark text): `filter: invert(1) hue-rotate(180deg)` works (prototype) or swap in our own logo.
- Inline colours (`<font color>`, `style="color:black"`, `bgcolor`): attribute selectors
  (`[style*="color:black"]`, `font[color]`, `[bgcolor]`) with `!important`. Only ~130 occurrences in student pages.
- jQuery UI theme (`.ui-widget-content #fff`, `.ui-widget-header #e9e9e9`), uisbox, `.zasadka` (home cards, cream bg).
- Raster images with white backgrounds (old GIF icons in mail legend, tree connector lines) will show as white boxes.
  Accept that, or apply `img[src*="/img/"] { filter: … }` selectively.
- Keep a manual toggle (light/dark/system) via `html[data-mis-theme]`, not only `prefers-color-scheme`.
- Not recommended: the cheap whole-page `filter: invert(1) hue-rotate(180deg)` hack. It inverts photos/maps, costs paint on long tables and breaks the faculty colours.

## 6. The 10 templates to verify against (most-visited first)

Visual regression set: light + dark, 1440×900 and 390×844, with `--full`, `--ext none` baselines in `.shots/baseline/`.

| # | Page | URL (GET) | Why / what to check | Baseline |
|---|---|---|---|---|
| 1 | Portál studenta | `/auth/student/moje_studium.pl` | 2-row tabs, `.app-ikona` grid, study table with icons | `is-template-portal.png` |
| 2 | Exams (Přihlašování na zkoušky) | `/auth/student/terminy_seznam.pl?studium=…;obdobi=…` | 3 long tables, form-edit filter, status icons, legend, sticky headers | `is-template-terminy.png` |
| 3 | E-index (Průchod studiem) | `/auth/student/pruchod_studiem.pl?…` | grades tables `tmtab_*`, legend | `is-template-eindex.png` |
| 4 | Personal timetable | `/auth/katalog/rozvrhy_view.pl?…format=html;rozvrh_student=…` | colspan grid, cell colours, inline link colours | `is-template-rozvrh.png` |
| 5 | Subject syllabus | `/auth/katalog/syllabus.pl?predmet=…` | numbered tab rows, label/value table, schedule table | `is-template-syllabus.png` |
| 6 | Teacher's notebook sheet / attendance | `/auth/student/list.pl?…` | widest table (overflows today), grouped headers | `is-template-list.png` |
| 7 | Document server | `/auth/dok_server/` (1.3 MB page) | tree, eye icons, badge in tabs, perf of selectors on huge DOM | `is-template-dokserver.png` |
| 8 | Home / Osobní administrativa | `/auth/` | menitka tiles, zásadky alerts, noticeboard (only if not replaced) | `is-template-home.png` |
| 9 | Mail | `/auth/posta/slozka.pl` | folder tree, `uis_msg.ko`, legend with GIF icons, quota bar | `is-template-posta.png` |
| 10 | Discussion forum topic | `/auth/diskuze/index.pl?diskuze_temata=…` | `uis_msg.info`, select + submit, radio, rich-text editor iframe | `is-template-diskuze.png` |

Also check: settings `pref.pl` (radio matrix, numbered tabs, `is-template-pref.png`), e-syllabi `elis/student/seznam_osnov.pl`,
submission boxes `student/odevzdavarny.pl`, storage `uloziste/?rezim=7`, people `lide/clovek.pl`, catalogue search
`katalog/index.pl?jak=rozsirene`, academic calendar `student/harmonogram.pl`.

## 7. Suggested order of work

1. Tokens + shell (header, breadcrumb, `#stranka > main` surface, typography): visible on 100 % of pages.
2. Tabs, data tables, forms/buttons, `div.small`, messages, legend.
3. Timetable + exams polish (high traffic, special markup).
4. Dark mode (tokens already in place → icon remap, timetable palette, inline colour fixes, jQuery UI/uisbox).
5. Regression screenshots over section 6. Fix `!important` collisions. Add opt-out per page.

## Appendix: evidence

- Raw dumps: `.research/raw/restyle/*.html` (36 pages), stylesheets in `.research/raw/restyle/css/`.
- Prototype (77 lines, research only, not production): `.research/restyle-proto/{manifest.json,restyle.css}`.
  Screenshots: `.shots/baseline/proto-terminy-light.png`, `proto-terminy-dark.png`, `proto-rozvrh-dark.png`, `proto-portal-light.png`.
- curl without `lang=cz` returns English UI (structure identical); use `;lang=cz` for Czech text.
- Some other research agents write into `.research/raw/` with the same file names (`auth.html`, `moje_studium.html`, …),
  so this survey kept its files in `raw/restyle/`.
