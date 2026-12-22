// Synthetic IS, menza and room-catalogue pages: the apps' demo mode (src/mobile/demo/) and the Google Play
// screenshots (scripts/store-shots.mjs) both answer from here. Every person, grade and term here is invented; the
// pages mirror the IS structure our parsers read (see the test fixtures under test/*/fixtures). Nothing in this
// file comes from a real IS session.
//
// The calendar is built around a moment: SHOT_NOW for the screenshots, the real "now" for the demo. Every date is
// SHOT_NOW's moved by the same whole number of weeks, so weekdays and the lessons' places in the week stay.
//
// Plain TypeScript without enums, namespaces or parameter properties, and no imports: Node runs it as it is
// (type stripping) for store-shots.mjs, and the callers hand in the map's building and room lists.

/** The moment the screenshots show: Tuesday of the 12th teaching week, during the morning lecture. */
export const SHOT_NOW = new Date('2026-12-08T10:15:00+01:00');

/** What the fixtures read from src/features/map/buildings.json and rooms.json. */
export type CampusData = {
  buildings: { buildings: { code: string; about?: string }[] };
  rooms: { rooms: { id: string; code: string; building: string; buildingId?: string; number?: string; capacity?: number; kind?: string; floor?: string; description?: string }[] };
};

export type Fixtures = {
  /** The synthetic answer for an IS url, or undefined when there is none (the caller fails the request). */
  isPage(url: string): string | undefined;
  /** The synthetic answer for a menza url the app fetches through the bridge (fetchText). */
  menzaPage(url: string): string | undefined;
  /** The demo document: the IS home of the invented student, with its header, menu and one notice. */
  demoHome(): string;
};

/** The invented student's IS person id. */
const DEMO_UID = '480123';

type Teacher = { id: string; full: string; short: string };
type Subject = { id: string; code: string; name: string; end: string; credits: number; req: string };
type Lesson = [Subject, number, string, string, string, string, boolean, Teacher, string?];
type TermRow = [string, Subject, string, string, string, string, Teacher, string, string[], string[]];

const DAY_MS = 86400_000;
const SHOT_MONDAY = Date.UTC(2026, 11, 7);

/**
 * oneClick: the term rows carry IS's one-click (un)registration links, so the demo shows the register buttons and
 * their confirm step (which demo mode switches off). The screenshots keep the rows without them.
 */
export function demoFixtures(now: Date, campus: CampusData, opts: { oneClick?: boolean } = {}): Fixtures {
  // Whole weeks from the screenshots' Monday to the Monday of `now`'s week (by its local calendar day).
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * DAY_MS;
  const shift = Math.round((monday - SHOT_MONDAY) / (7 * DAY_MS)) * 7 * DAY_MS;
  /** A calendar day of the screenshots' semester, moved into `now`'s. Month 1-12. */
  const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d) + shift);

  const UID = DEMO_UID;
  const STUDENT = 'Anna Ukázková';
  const LOGIN = 'xukazko';
  const STUDY_LABEL = 'PEF B-EI prez [sem 1, roč 1]';
  const STUDY = '154321';
  const PERIOD = '1021';

  const ymd = (d: Date) => d.toISOString().slice(0, 10).replaceAll('-', '');
  const dmy = (d: Date) => `${d.getUTCDate()}. ${d.getUTCMonth() + 1}. ${d.getUTCFullYear()}`;
  const dmy0 = (d: Date) => `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${d.getUTCFullYear()}`;
  const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);
  const WEEKDAY = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'];
  /** '10.12.2026 13:00 (čt)', as IS writes a term's date. */
  const termDate = (d: Date, hm: string) => `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()} ${hm} (${WEEKDAY[d.getUTCDay()]})`;
  /** '09.12.2026 12:00', a registration window's date. */
  const windowDate = (d: Date, hm: string) => `${dmy0(d)} ${hm}`;

  const SEMESTER_START = day(2026, 9, 21); // Monday of teaching week 1
  const WEEKS = 13;
  // ZS runs from September into January, LS from February; the academic year starts in September.
  const semY = SEMESTER_START.getUTCFullYear();
  const semM = SEMESTER_START.getUTCMonth();
  const PERIOD_NAME = semM >= 8 ? `ZS ${semY}/${semY + 1} - PEF` : semM === 0 ? `ZS ${semY - 1}/${semY} - PEF` : `LS ${semY - 1}/${semY} - PEF`;

  const page = (title: string, body: string) =>
    `<!DOCTYPE html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body><div id="stranka"><main>${body}</main></div></body></html>`;
  const icon = (sysid: string, label = sysid) =>
    `<span class="uf-icon xs" role="img" data-sysid="${sysid}" aria-label="${label}" title="${label}"><svg aria-hidden="true"><use xlink:href="/icons.svg#g1" /></svg></span>`;
  const syllabus = (s: Subject) => `<a target="_blank" href="/auth/katalog/syllabus.pl?predmet=${s.id};lang=cz">${s.name}</a>`;
  const person = (t: Teacher) => `<a target="_blank" href="/auth/lide/clovek.pl?id=${t.id};lang=cz">${t.short}</a>`;
  const table = (headers: string[], rows: string[][]) =>
    `<table id="tmtab_1"><thead><tr class="zahlavi">${headers.map((h) => `<th class="zahlavi">${h}</th>`).join('')}</tr></thead><tbody>${rows
      .map((r) => `<tr class=" uis-hl-table lbn">${r.map((c) => `<td class="odsazena" align="left">${c}</td>`).join('')}</tr>`)
      .join('')}</tbody></table>`;

  // ---------------------------------------------------------------- people and subjects (invented)

  const T = {
    benes: { id: '710101', full: 'Ing. Tomáš Beneš, Ph.D.', short: 'T. Beneš' },
    horakova: { id: '710102', full: 'doc. Ing. Lenka Horáková, Ph.D.', short: 'L. Horáková' },
    kralova: { id: '710103', full: 'RNDr. Eva Králová, Ph.D.', short: 'E. Králová' },
    pokorny: { id: '710104', full: 'Ing. Martin Pokorný', short: 'M. Pokorný' },
    krizova: { id: '710105', full: 'Mgr. Jana Křížová', short: 'J. Křížová' },
    simek: { id: '710106', full: 'Ing. Ondřej Šimek', short: 'O. Šimek' },
    maly: { id: '710107', full: 'Mgr. Petr Malý', short: 'P. Malý' },
  };

  const S = {
    alg: { id: '610001', code: 'EBC-ALG', name: 'Algoritmizace', end: 'zk', credits: 6, req: 'predmet-povinny' },
    dbs: { id: '610002', code: 'EBC-DBS', name: 'Databázové systémy', end: 'zk', credits: 6, req: 'predmet-povinny' },
    mt1: { id: '610003', code: 'EBC-MT1', name: 'Matematika I', end: 'zk', credits: 6, req: 'predmet-povinny' },
    mie: { id: '610004', code: 'EBC-MIE', name: 'Mikroekonomie I', end: 'zk', credits: 5, req: 'predmet-povinny' },
    upr: { id: '610005', code: 'EBC-PR1', name: 'Programování I', end: 'záp', credits: 4, req: 'predmet-povinny' },
    aj1: { id: '610006', code: 'EBC-AJ1', name: 'Angličtina I', end: 'záp', credits: 2, req: 'predmet-povinne-volitelny' },
    spo: { id: '610007', code: 'CSA-SA1', name: 'Sportovní aktivity I', end: 'zap', credits: 1, req: 'predmet-volitelny' },
  };
  const SUBJECTS: Subject[] = Object.values(S);

  // [subject, weekday 1-5, start, end, room, room id, seminar, teacher, campus]; rooms and their ids are the public
  // room catalogue's (src/features/map/rooms.json), so the map, its floor plans and routes resolve them.
  const WEEKLY: Lesson[] = [
    [S.alg, 1, '09:00', '10:50', 'Q01', '430', false, T.benes],
    [S.mie, 1, '13:00', '14:50', 'Q01', '430', false, T.pokorny],
    [S.dbs, 2, '09:00', '10:50', 'Q02', '431', false, T.horakova],
    [S.upr, 2, '11:00', '12:50', 'Q11', '446', true, T.simek],
    [S.aj1, 2, '15:00', '16:50', 'B34', '253', true, T.krizova],
    [S.mt1, 3, '09:00', '10:50', 'A01', '3', false, T.kralova],
    [S.alg, 3, '13:00', '14:50', 'Q15', '450', true, T.benes],
    [S.mt1, 4, '07:00', '08:50', 'B35', '190', true, T.kralova],
    [S.dbs, 4, '11:00', '12:50', 'Q18', '440', true, T.simek],
    [S.mie, 4, '13:00', '14:50', 'Q24', '455', true, T.pokorny],
    [S.spo, 5, '10:00', '11:50', 'Mimo areál', '599', true, T.maly, 'Brno - Pisárky'],
  ];

  function lessons() {
    const out = [];
    for (let w = 0; w < WEEKS; w++) {
      for (const [i, [s, wd, start, end, room, roomId, seminar, t, place]] of WEEKLY.entries()) {
        const date = addDays(SEMESTER_START, w * 7 + wd - 1);
        out.push({ s, date, start, end, room, roomId, seminar, t, campus: place, id: String(2000000 + w * 100 + i), week: w });
      }
    }
    return out;
  }

  function timetableJson(url: string) {
    const p = (name: string) => new RegExp(`${name}=(\\d+)\\.(\\d+)\\.(\\d+)`).exec(url);
    const [from, to] = ['konani_od', 'konani_do'].map((n) => {
      const m = p(n);
      return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : NaN;
    });
    const blockLessons = lessons()
      .filter((l) => l.date.getTime() >= from && l.date.getTime() <= to)
      .map((l) => ({
        id: l.id,
        date: ymd(l.date),
        startTime: l.start,
        endTime: l.end,
        courseId: l.s.id,
        courseCode: l.s.code,
        courseName: l.s.name,
        room: l.room,
        roomStructured: { name: l.room, id: l.roomId },
        teachers: [{ fullName: l.t.full, shortName: l.t.short, id: l.t.id }],
        campus: l.campus ?? 'Brno - Černá Pole',
        isDefaultCampus: l.campus ? 'false' : 'true',
        facultyCode: 'PEF',
        isSeminar: String(l.seminar),
        isConsultation: 'false',
        studyId: STUDY,
        periodId: PERIOD,
      }));
    return JSON.stringify({ modificationDate: ymd(day(2026, 9, 15)), blockLessons, periodicLessons: [], daysOff: [] });
  }

  function teachingWeeks() {
    const rows = Array.from({ length: WEEKS }, (_, w) => {
      const from = addDays(SEMESTER_START, w * 7);
      return [`${w + 1}. týden`, dmy0(from), dmy0(addDays(from, 6)), w % 2 ? 'sudý' : 'lichý'];
    });
    return page('Harmonogram výuky', `Období: ${PERIOD_NAME}, ${dmy(SEMESTER_START)} - ${dmy(addDays(SEMESTER_START, 90))}${table(['Číslo týdne', 'Od', 'Do', 'Kalendářní týden'], rows)}`);
  }

  // ---------------------------------------------------------------- exams (student/terminy_seznam.pl)

  // A registration window that opens on 1 Dec and closes two days before the term at 23:59.
  const opensDec = (y: number, m: number, d: number) => {
    const close = windowDate(day(y, m, d - 2), '23:59');
    return [windowDate(day(2026, 12, 1), '08:00'), close, close];
  };
  // [id, subject, 'D.M.YYYY H:MM (dd)', room, room id, kind, teacher, taken/capacity, attempts, reg from/to/unreg]
  const TERMS: Record<'registered' | 'available' | 'blocked', TermRow[]> = {
    registered: [
      ['93001', S.mie, termDate(day(2026, 12, 10), '13:00'), 'Q24', '455', 'průběžný test<br/>(písemná)', T.pokorny, '38/40', ['termin-radny'], ['--', windowDate(day(2026, 12, 9), '12:00'), windowDate(day(2026, 12, 9), '12:00')]],
      ['93002', S.mt1, termDate(day(2027, 1, 12), '9:00'), 'A01', '3', 'zkouška<br/>(písemná)', T.kralova, '96/120', ['termin-radny'], opensDec(2027, 1, 12)],
      ['93011', S.dbs, termDate(day(2027, 1, 14), '8:00'), 'Q02', '431', 'zkouška<br/>(písemná)', T.horakova, '31/60', ['termin-radny'], opensDec(2027, 1, 14)],
      ['93003', S.mie, termDate(day(2027, 1, 19), '13:00'), 'Q01', '430', 'zkouška<br/>(písemná)', T.pokorny, '71/150', ['termin-radny', 'termin-opravny-1'], opensDec(2027, 1, 19)],
    ],
    available: [
      ['93012', S.dbs, termDate(day(2027, 1, 21), '8:00'), 'Q02', '431', 'zkouška<br/>(písemná)', T.horakova, '18/60', ['termin-radny', 'termin-opravny-1'], opensDec(2027, 1, 21)],
      ['93013', S.mt1, termDate(day(2027, 1, 26), '9:00'), 'A01', '3', 'zkouška<br/>(písemná)', T.kralova, '12/120', ['termin-radny', 'termin-opravny-1', 'termin-opravny-2'], opensDec(2027, 1, 26)],
      ['93014', S.aj1, termDate(day(2026, 12, 16), '15:00'), 'B34', '253', 'zápočet<br/>(ústní)', T.krizova, '9/16', ['termin-radny'], [windowDate(day(2026, 12, 1), '08:00'), windowDate(day(2026, 12, 15), '12:00'), windowDate(day(2026, 12, 15), '12:00')]],
    ],
    blocked: [],
  };

  function termTable(section: string, rows: TermRow[]) {
    const headers = ['Poř.', 'Kód', 'Předmět', 'Období', 'Datum termínu', 'Kde', 'Druh (forma)', 'Vypsal', 'Přihlášeno', 'Typ termínu', 'Přihlašování od<br/>Přihlašování do<br/>Odhlašování do', 'Info', section === 'registered' ? 'Odhlásit' : 'Přihlásit'];
    const ids = `studium=${STUDY};obdobi=${PERIOD};lang=cz`;
    return table(
      headers,
      rows.map(([id, s, date, room, roomId, kind, t, cap, attempts, reg], i) => [
        `${i + 1}.`,
        s.code,
        syllabus(s),
        PERIOD_NAME,
        date,
        `<a href="/auth/mistnosti/index.pl?zobrazit_mistnost=${roomId};lang=cz">${room}</a>`,
        kind,
        person(t),
        cap,
        attempts.map((a) => icon(a, a)).join(' '),
        reg.join('<br/>'),
        `<a href="terminy_info.pl?termin=${id};${ids}">${icon('prohlizeni-info', 'Podrobnosti')}</a>`,
        `<a href="terminy_prihlaseni.pl?termin=${id};${ids}">${icon('base-op', 'Aplikace')}</a>` +
          (opts.oneClick ? `&nbsp;<a href="terminy_seznam.pl?termin=${id};studium=${STUDY};obdobi=${PERIOD};${section === 'registered' ? 'odhlasit' : 'prihlasit'}_ihned=1;lang=cz">Ihned</a>` : ''),
      ]),
    );
  }

  function termList() {
    const heading = { registered: 'Kde jsem přihlášen?', available: 'Kam se mohu přihlásit?', blocked: 'Kam se přihlásit nemohu?' };
    const body = (Object.entries(TERMS) as [keyof typeof TERMS, TermRow[]][])
      .map(([section, rows]) => `<b>${heading[section]}</b><p></p>${rows.length ? termTable(section, rows) : ''}`)
      .join('<p></p>');
    return page('Přihlašování na zkoušky', `<div id="titulek">Portál studenta</div>${body}`);
  }

  // ---------------------------------------------------------------- subjects (e-index, study, notebook)

  // [subject, attempt, result, date, examiner]
  const RESULTS = new Map<string, [string, string, string, Teacher]>([
    [S.upr.id, ['1', 'započteno', dmy0(day(2026, 12, 3)), T.simek]],
    [S.spo.id, ['1', 'započteno', dmy0(day(2026, 12, 4)), T.maly]],
    [S.alg.id, ['1', 'velmi dobře (B)', dmy0(day(2026, 12, 7)), T.benes]],
  ]);
  const TYPE: Record<string, string> = { 'predmet-povinny': 'povinný', 'predmet-povinne-volitelny': 'povinně volitelný', 'predmet-volitelny': 'volitelný' };
  const END: Record<string, string> = { zk: 'zkouška', 'záp': 'zápočet', zap: 'zápočet' };
  const GUARANTOR: Record<string, Teacher> = { [S.alg.id]: T.benes, [S.dbs.id]: T.horakova, [S.mt1.id]: T.kralova, [S.mie.id]: T.pokorny, [S.upr.id]: T.simek, [S.aj1.id]: T.krizova, [S.spo.id]: T.maly };

  function eindex() {
    const rows = SUBJECTS.map((s) => {
      const [attempt, result, date, t] = RESULTS.get(s.id) ?? ['', '', '', null];
      return [s.code, syllabus(s), icon(s.req, TYPE[s.req]), 'cz', s.end, attempt, result, date, t ? person(t) : '', result && !result.startsWith('nez') ? String(s.credits) : '', icon('vyuka-normalni', 'Normální')];
    });
    const stats = [
      ['Počet zapsaných kreditů za dané studijní období', '30'],
      ['Počet získaných kreditů za dané studijní období', '11'],
      ['Průměr z&nbsp;odstudovaných předmětů za dané studijní období', '1,50'],
    ];
    return page(
      'E-index',
      `<div id="titulek"><h1>Portál studenta</h1><div>Studium – <b>PEF B-EI prez [sem 1, roč 1]</b>, období – <b>${PERIOD_NAME}</b></div></div><a href="/auth/studijni/studijni_povinnosti.pl?studium=${STUDY};obdobi=${PERIOD};lang=cz">Kontrola plánu</a><b>${PERIOD_NAME}:</b><p></p>` +
        table(['Kód', 'Předmět', 'Povinnost', 'Jaz.', 'Uk.', 'Pokus', 'Výsledek', 'Zadáno', 'Zadal', 'Kredity', 'Způsob'], rows) +
        `<p></p><table id="tmtab_2"><thead><tr class="zahlavi"><th class="zahlavi" colspan="2">Přehled se statistickými údaji o&nbsp;studiu v&nbsp;tomto období</th></tr></thead><tbody>${stats
          .map(([l, v]) => `<tr><td class="odsazena">${l}</td><td class="odsazena">${v}</td></tr>`)
          .join('')}</tbody></table>`,
    );
  }

  const studyInfo = () =>
    page(
      'Studium',
      `<div id="titulek"><h1>Portál studenta</h1><div><input value="${STUDY}" name="studium" type="hidden"/>Studium – <b>${STUDY_LABEL}</b></div></div><table>${[
        ['Program:', 'B-EI Ekonomická informatika'],
        ['Nutný počet kreditů k odstudování:', '180'],
        ['Počet zapsaných kreditů za celé studium:', '30'],
        ['Počet získaných kreditů za celé studium:', '11'],
        ['Číslo karty:', 'S 000 480 123 999'],
      ]
        .map(([l, v]) => `<tr><td>${l}</td><td>${v}</td></tr>`)
        .join('')}</table>`,
    );

  // Attendance in past seminars: mostly present, the odd excused or missed one.
  const ATTEND = ['doch-pritomen', 'doch-pritomen', 'doch-pritomen', 'doch-omluven', 'doch-pritomen', 'doch-pritomen', 'doch-pritomen', 'doch-neomluven', 'doch-pritomen', 'doch-pritomen', 'doch-pritomen'];
  const KIND = { true: 'Cv', false: 'Př' };
  const DAY = ['', 'Po', 'Út', 'St', 'Čt', 'Pá'];

  function notebook() {
    const all = lessons();
    const rows = SUBJECTS.flatMap((s) => {
      const events = WEEKLY.filter(([x]) => x === s);
      return events.map(([, wd, start, end, room, , seminar], e) => {
        const hm = (x: string) => x.replace(':', '.');
        const label = `${s.code} ${KIND[`${seminar}`]} ${DAY[wd]} ${hm(start)}-${hm(end)} ${room} Každý týden`;
        const occ = all
          .filter((l) => l.s === s && l.start === start && l.date.getUTCDay() === wd)
          .map((l, i) => {
            const past = l.date.getTime() < now.getTime() - DAY_MS;
            const mark = past && seminar ? icon(ATTEND[(i + e) % ATTEND.length]) : '';
            return `<td class="odsazena" title="${dmy(l.date)}, ${hm(start)}-${hm(end)}, ${room}" id="${s.id}${e}_${i + 1}">${mark}</td>`;
          })
          .join('');
        const first = e === 0 ? `<td class="odsazena" rowspan="${events.length}">${`<a href="/auth/katalog/syllabus.pl?predmet=${s.id};lang=cz">${s.code} ${s.name}</a>`}</td>` : '';
        const ops =
          e === 0
            ? `<td class="odsazena" rowspan="${events.length}" title="Průběžné hodnocení">${s === S.dbs || s === S.alg ? `<a href="/auth/student/list.pl?studium=${STUDY};obdobi=${PERIOD};predmet=${s.id};prubezne=1;lang=cz">${icon('hodnoceni-prubezne')}</a>` : '-'}</td>` +
              `<td class="odsazena" rowspan="${events.length}" title="Složka ${s.code} ${s.name}"><a target="_blank" href="../dok_server/slozka.pl?ds=1;id=${s.id.replace('61', '78')};lang=cz">${icon('post-slozky')}</a></td>` +
              `<td class="odsazena" rowspan="${events.length}" title="Výsledky testů">${ETESTS[s.id] ? `<a href="/auth/student/list.pl?studium=${STUDY};obdobi=${PERIOD};predmet=${s.id};test=1;lang=cz">${icon('vysledky-testu')}</a>` : '-'}</td>`
            : '';
        return `<tr class=" uis-hl-table">${first}<td class="odsazena">${label}</td>${occ}${ops}</tr>`;
      });
    });
    const weeks = Array.from({ length: WEEKS }, (_, i) => `<td class="odsazena">${i + 1}.</td>`).join('');
    return page(
      'List záznamníku učitele',
      `<table id="tmtab_1"><tbody><tr class=" zahlavi"><td rowspan="2">Předmět</td><td colspan="${WEEKS + 1}">Rozvrhová akce</td><td rowspan="2" colspan="2">Operace</td></tr><tr class=" zahlavi"><td>Kdy</td>${weeks}</tr>${rows.join('')}</tbody></table>`,
    );
  }

  // The three tables of odevzdavarny.pl: open boxes, submitted ones, closed ones (test/subjects/fixtures/submissions.html).
  // [id, subject, name, for whom, deadline, topic, points, files, instructions]
  type Box = [string, Subject, string, string, string, string, string, number, string];
  const BOXES: Record<'open' | 'submitted' | 'closed', Box[]> = {
    open: [
      ['55001', S.alg, 'Semestrální projekt – řazení', 'cvičení St 13:00', `${dmy0(day(2026, 12, 18))} 23:59`, 'Heapsort', '', 0, '<p>Odevzdej zdrojový kód a krátkou zprávu v PDF.</p><p>Do názvu souboru napiš svůj login.</p>'],
      ['55002', S.dbs, 'Návrh databáze (ER diagram)', 'cvičení Čt 11:00', `${dmy0(day(2026, 12, 13))} 23:59`, '', '', 1, ''],
      ['55003', S.upr, 'Domácí úkol 6', 'cvičení Út 11:00', `${dmy0(day(2026, 12, 8))} 20:00`, '', '', 0, '<p>Stačí jeden soubor .py.</p>'],
    ],
    submitted: [
      ['55004', S.upr, 'Domácí úkol 5', 'cvičení Út 11:00', `${dmy0(day(2026, 12, 1))} 20:00`, '', '9,5', 1, ''],
      ['55005', S.aj1, 'Essay: My field of study', 'cvičení Út 15:00', `${dmy0(day(2026, 11, 29))} 23:59`, '', '', 2, ''],
    ],
    closed: [['55006', S.mie, 'Seminární práce (dobrovolná)', 'cvičení Čt 13:00', `${dmy0(day(2026, 11, 15))} 23:59`, '', '', 0, '']],
  };
  const escapeHtml = (x: string) => x.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  function submissions() {
    const section = (title: string, state: keyof typeof BOXES) => {
      const open = state === 'open';
      const headers = ['Název předmětu', 'Název', 'Typ', 'Vypsáno pro', 'Dokdy', 'Téma', ...(open ? [] : ['Otevřená']), ...(state === 'submitted' ? ['Body'] : []), 'Podrobnosti', 'Počet souborů', 'Pokyny', 'Vypsal', open ? 'Vkládat soubory' : 'Zobrazit soubory'];
      const ids = `studium=${STUDY};obdobi=${PERIOD}`;
      const rows = BOXES[state].map(([id, s, name, forWhom, deadline, topic, points, files, text]) => [
        `<a target="_blank" href="../katalog/syllabus.pl?predmet=${s.id};lang=cz">${s.code} ${s.name}</a>`,
        name,
        icon('odevzdavarna', 'individuální odevzdávárna'),
        forWhom,
        deadline,
        topic || '<i>volné</i>',
        ...(open ? [] : [icon('zamceno', 'zavřená odevzdávárna')]),
        ...(state === 'submitted' ? [points && `<b>${points}</b>`] : []),
        `<a href="/auth/student/odevzdavarny.pl?${ids};odevzdavarna=${id};podrobnosti=${id};lang=cz">${icon('prohlizeni-info', 'Podrobnosti')}</a>`,
        String(files),
        text && `<span onclick="uis.box.open_fixed('1','${escapeHtml(text)}')">${icon('pokyny', 'Pokyny')}</span>`,
        person(GUARANTOR[s.id]),
        `<a href="odevzdavarny_odevzdani.pl?${ids};odevzdavarna=${id};lang=cz">${icon('base-op', 'Aplikace')}</a>`,
      ]);
      return `<b>${title}</b><p></p>` + table(headers, rows);
    };
    return page('Odevzdávárny', section('Kam mohu odevzdávat', 'open') + section('Odevzdávárny s odevzdanými soubory', 'submitted') + section('Kam nemohu odevzdávat', 'closed'));
  }

  // The study plan (studijni_povinnosti.pl), see .research/study-plan.md: six semesters, the first is the current one,
  // the second has its period already; two specialisation groups, a whole-plan group and the voluntary subjects.
  type PlanRow = [id: string, code: string, name: string, end: string, credits: number, state?: string];
  const planOf = (s: Subject): PlanRow => [s.id, s.code, s.name, s.end, s.credits, RESULTS.has(s.id) ? `SPLNĚNO (${RESULTS.get(s.id)![2]})` : 'ZAPSÁNO'];
  function studyPlan() {
    const [term, year] = [PERIOD_NAME.slice(0, 2), PERIOD_NAME.slice(3, 12)];
    const nextYear = `${+year.slice(0, 4) + 1}/${+year.slice(0, 4) + 2}`;
    const NEXT_NAME = term === 'ZS' ? `LS ${year} - PEF` : `ZS ${nextYear} - PEF`;
    const block = `B-EI prez - ZS ${semM >= 8 ? semY : semY - 1}/${semM >= 8 ? semY + 1 : semY}`;
    const line = (html: string) => `<tr class=" lbn"><td class="odsazena" colspan="7">${html}</td></tr>`;
    const heading = (t: string) => line('&nbsp;') + line(`<span style="font-size: 1.125rem; font-weight: bold;">${t}</span>`) + line('&nbsp;');
    const group = (kind: string, min: string, rows: PlanRow[], linked: boolean) => {
      const done = rows.filter((r) => r[5]?.startsWith('SPLNĚNO')).length;
      const need = min ? parseInt(min, 10) : rows.length;
      const missing = need - done;
      const status = missing <= 0 ? 'SPLNĚNA' : `NESPLNĚNA chybí ${missing} ${missing === 1 ? 'předmět' : missing < 5 ? 'předměty' : 'předmětů'}`;
      return (
        `<tr class="zahlavi">${['Kód', 'Název předmětu', 'Ukončení', 'Kredity', 'Zapsáno', 'Stav'].map((h) => `<td>${h}</td>`).join('')}</tr>` +
        `<tr class=" lbn"><td class="odsazena">${icon(missing <= 0 ? 'stav-splneno' : 'stav-nesplneno')}</td><td class="odsazena" colspan="6"><b>Skupina předmětů ${kind}${min && ` (min. ${min})`} - <font><b>${status}</b></font></b></td></tr>` +
        rows
          .map(([id, code, name, end, credits, state = 'NEZAPSÁNO']) => {
            const title = linked ? `<a target="_blank" href="../katalog/syllabus.pl?predmet=${id};lang=cz">${name}</a>` : name;
            return `<tr class=" uis-hl-table">${[`${code} <span id="fav_${id}"></span>`, title, end, String(credits), state === 'NEZAPSÁNO' ? '0x' : '1x', state].map((c) => `<td class="odsazena">${c}</td>`).join('')}</tr>`;
          })
          .join('')
      );
    };
    const later = (n: number) => heading(`${n}. semestr (dosud neaktivní)`) + line(`<b>${block}</b>`);
    const body =
      heading(`1. semestr ${PERIOD_NAME}`) + line(`<b>${block}</b>`) +
      group('povinných', '', [S.alg, S.dbs, S.mt1, S.mie, S.upr].map(planOf), true) +
      heading(`2. semestr ${NEXT_NAME}`) + line(`<b>${block}</b>`) +
      group('povinných', '', [['610101', 'EBC-MT2', 'Matematika II', 'zk', 6], ['610102', 'EBC-PR2', 'Programování II', 'zk', 6], ['610103', 'EBC-OS', 'Operační systémy', 'zk', 5], ['610104', 'EBC-MAK', 'Makroekonomie I', 'zk', 5]], true) +
      group('povinně volitelných', '2 př.', [['610105', 'EBC-AJ2', 'Angličtina II', 'zk', 3, 'ZAPSÁNO'], ['610106', 'EBC-PRE', 'Prezentační dovednosti', 'záp', 3], ['610107', 'EBC-ETK', 'Etika v informatice', 'záp', 3]], true) +
      later(3) +
      group('povinných', '', [['610111', 'EBC-STA', 'Statistika', 'zk', 6], ['610112', 'EBC-SIT', 'Počítačové sítě', 'zk', 6], ['610113', 'EBC-UCE', 'Účetnictví', 'zk', 5], ['610114', 'EBC-WEB', 'Webové technologie', 'zk', 5]], false) +
      later(4) +
      group('povinných', '', [['610121', 'EBC-SWI', 'Softwarové inženýrství', 'zk', 6], ['610122', 'EBC-EKM', 'Ekonometrie', 'zk', 5]], false) +
      line(`<b>Specializace Datová analytika - ${block.slice(-12)}</b>`) +
      group('povinně volitelných', '2 př.', [['610123', 'EBC-DM', 'Dolování dat', 'zk', 5], ['610124', 'EBC-VIZ', 'Vizualizace dat', 'záp', 4], ['610125', 'EBC-ZAH', 'Uznaný předmět ze zahraničního výjezdu', 'zk', 999]], false) +
      later(5) +
      group('povinných', '', [['610131', 'EBC-IS', 'Informační systémy podniku', 'zk', 6], ['610132', 'EBC-PRX', 'Odborná praxe', 'záp', 8]], false) +
      later(6) +
      group('povinných', '', [['610141', 'EBC-BPS', 'Bakalářský seminář', 'záp', 4], ['610142', 'EBC-BP', 'Bakalářská práce', 'záp', 10]], false) +
      heading('Skupiny předmětů pro celý plán') + line(`<b>${block}</b>`) +
      group('povinně volitelných', '1 př.', [['610151', 'EBC-FIL', 'Filozofie', 'zk', 3], ['610152', 'EBC-PSY', 'Psychologie práce', 'zk', 3], ['610153', 'EBC-PRA', 'Základy práva', 'zk', 4]], false) +
      heading('Skupiny předmětů společné pro všechny studijní plány') + line('<b>Volitelné předměty za celé období daného studia</b>') +
      group('volitelných', '0 kr.', [S.aj1, S.spo].map(planOf), true);
    return page('Kontrola plánu', `<div id="titulek"><b>Portál studenta</b></div><table id="tmtab_1"><tbody>${body}</tbody></table>`);
  }

  // Continuous assessment sheets (list.pl?prubezne=1), see test/subjects/fixtures/assessment.html.
  function assessment(id: string | undefined) {
    const s = SUBJECTS.find((x) => x.id === id);
    if (!s) return undefined;
    const seminar = WEEKLY.find(([x, , , , , , sem]) => x === s && sem)!;
    const t = seminar[7];
    const points = [['1', '8'], ['2', '9,5'], ['3', '7'], ['4', '10']];
    return page(
      'List záznamníku učitele',
      `<span style="font-size: 1.125rem; font-weight: bold;">Předmět - ${s.code} ${s.name}</span><p></p>` +
        `<big><b>Archy ze cvičení - ${s.code} Cv ${DAY[seminar[1]]} ${seminar[2].replace(':', '.')}-${seminar[3].replace(':', '.')} ${seminar[4]}</b></big><p></p>` +
        `<b>Průběžné úkoly</b><table><thead><tr class="zahlavi"><th class="zahlavi">Slučka</th>${points.map(([n]) => `<th class="zahlavi">${n}</th>`).join('')}<th class="zahlavi">Součet</th></tr></thead><tbody><tr class=" lbn"><td class="odsazena"></td>${points
          .map(([, v]) => `<td class="odsazena"><span style="color: blue;" class="small">${v}</span></td>`)
          .join('')}<td class="odsazena"><b>34,5</b></td></tr></tbody></table><p></p>` +
        `<b>Průběžný test</b><br/>V tomto archu nemáte dosud zadány žádné hodnoty.<p></p>` +
        `Poslední změnu provedl(a): <a target="_blank" href="/auth/lide/clovek.pl?id=${t.id};lang=cz">${t.short}</a> dne ${dmy(day(2026, 12, 1))}.<p></p>`,
    );
  }

  // A subject's document folder (dok_server/slozka.pl), see test/lib/fixtures/slozka-prilohy.html.
  const DOCS: [string, Date, string][] = [
    ['Přednáška 1 – Úvod do databází', day(2026, 9, 22), 'pdf'],
    ['Přednáška 2 – Relační model', day(2026, 9, 29), 'pdf'],
    ['Cvičení – SQL dotazy', day(2026, 10, 6), 'sql'],
    ['Přednáška 5 – Normalizace', day(2026, 10, 20), 'pdf'],
    ['Zadání semestrálního projektu', day(2026, 11, 3), 'docx'],
    ['Přednáška 11 – Transakce', day(2026, 12, 1), 'pdf'],
  ];
  function folder(id: string) {
    const s = SUBJECTS.find((x) => x.id.replace('61', '78') === id);
    if (!s) return undefined;
    const t = GUARANTOR[s.id];
    const rows = DOCS.map(([name, d, ext], i) => {
      const date = dmy0(d);
      return `<tr class=" uis-hl-table lbn"><td class="odsazena"></td><td class="odsazena">${name}</td><td class="odsazena"></td><td class="odsazena">${person(t)}</td><td class="odsazena">${date}</td><td class="odsazena">${date}</td><td class="odsazena"><a href="dokumenty_cteni.pl?id=${id};dok=${i + 1};lang=cz">i</a></td><td class="odsazena"><a href="/auth/dok_server/slozka.pl?download=${880000 + i};id=${id};z=1;lang=cz"><span class="uf-icon sm" role="img" data-sysid="mime-${ext}" aria-label="soubor${i + 1}.${ext}" title="soubor${i + 1}.${ext}" data-mime="${ext}"></span></a></td></tr>`;
    }).join('');
    return page(
      'Dokumentový server',
      `<b>${s.code} ${s.name}</b><div class="small"><span class="small">Následující tabulka zobrazuje dokumenty (1 - ${DOCS.length} z&nbsp;${DOCS.length}).</span></div><br/>` +
        `<table id="tmtab_1"><thead><tr class="zahlavi">${['', 'Název', 'Komentář', 'Vložil', 'Datum dokumentu', 'Modifikace', 'Zobrazit', 'Přílohy'].map((h) => `<th class="zahlavi">${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`,
    );
  }

  // Syllabus (katalog/syllabus.pl), see test/subjects/fixtures/syllabus.html.
  function syllabusPage(id: string | undefined) {
    const s = LISTED.find((x) => x.id === id);
    if (!s) return undefined;
    const g = GUARANTOR[s.id] ?? T.pokorny;
    const others = [...new Set(WEEKLY.filter(([x]) => x === s).map(([, , , , , , , t]) => t))];
    const teachers = others.map((t) => `<a href="/auth/lide/clovek.pl?id=${t.id};lang=cz">${t.full}</a> (${t === g ? 'přednášející, cvičící' : 'cvičící'})`).join('<br/>');
    const pair = (l: string, v: string) => `<tr><td class="odsazena"><b><span class="nowrap">${l}: </span></b></td><td class="odsazena">${v}</td></tr>`;
    const section = (l: string, v: string) => `<tr><td class="odsazena" colspan="2"><b>${l}:</b></td></tr><tr><td class="odsazena" colspan="2">${v}</td></tr>`;
    return page(
      'Sylabus předmětu',
      `<table><tbody>${[
        pair('Kód předmětu', s.code),
        pair('Název předmětu česky', s.name),
        pair('Způsob ukončení a&nbsp;počet kreditů', `<b>${END[s.end]} (${s.credits} ${s.credits === 1 ? 'kredit' : s.credits < 5 ? 'kredity' : 'kreditů'})</b>`),
        pair('Forma výuky a&nbsp;dotace hodin', 'prezenční, 2/2 (počet hodin přednášek týdně / počet hodin cvičení týdně)'),
        pair('Typ předmětu', TYPE[s.req]),
        // What the pass rate reads (src/lib/passrate.ts parseSubjectFacts); workplace 2 is PEF, as the study label says.
        pair('Semestr', ELECTIVES.includes(s) ? PASS_PERIODS.find((p) => p.label.startsWith(PERIOD_NAME.startsWith('ZS') ? 'LS' : 'ZS'))!.label : PERIOD_NAME.replace(/ - PEF$/, '')),
        pair('Fakulta', '<a href="../pracoviste/pracoviste.pl?id=2;lang=cz">Provozně ekonomická fakulta</a>'),
        pair('Jazyk výuky', 'čeština'),
        pair('Garant předmětu', `<a href="/auth/lide/clovek.pl?id=${g.id};lang=cz">${g.full}</a>`),
        pair('Vyučující', teachers),
      ].join('')}${section('Požadavky na ukončení', 'Aktivní účast na cvičeních, průběžný test a písemná zkouška.')}</tbody></table>`,
    );
  }

  // Pass-rate statistics (student/hodnoceni.pl), see test/lib/fixtures/hodnoceni-*.html: the faculty's periods,
  // a period's subjects, then one subject's results. Invented counts, different for each subject and year.
  const PASS_PERIODS = [0, 1, 2, 3].flatMap((back) => {
    const y = semY - 1 - back;
    const zs = { id: String(1000 - 20 * back), label: `ZS ${y}/${y + 1}`, start: day(y, 9, 1), end: day(y + 1, 2, 9) };
    const ls = { id: String(1010 - 20 * back), label: `LS ${y}/${y + 1}`, start: day(y + 1, 2, 10), end: day(y + 1, 8, 31) };
    return [ls, zs];
  });
  const passPeriods = () =>
    page(
      'Hodnocení úspěšnosti předmětů',
      table(
        ['Název období', 'Začátek období', 'Konec období', 'Zvolit'],
        PASS_PERIODS.map((p) => [`${p.label} - PEF`, dmy0(p.start), dmy0(p.end), `<a href="hodnoceni.pl?fakulta=2;obdobi=${p.id};lang=cz">${icon('vstup', 'Zvolit')}</a>`]),
      ),
    );
  // Subjects outside the invented plan, for "Volitelné navíc"; their statistics and syllabi are made of the student's own subjects'.
  const ELECTIVES: Subject[] = [
    ['EBC-3DM', '3D modelování a tisk'], ['EBC-ARB', 'Arabština pro začátečníky'], ['EBC-BLO', 'Blockchain a kryptoměny'], ['EBC-CES', 'Cestovní ruch v regionech'],
    ['EBC-DUM', 'Dějiny umění a designu'], ['EBA-DMK', 'Digital Marketing'], ['EBC-EKZ', 'Ekonomika zdravotnictví'], ['EBC-FIN', 'Finanční gramotnost'],
    ['EBC-GRA', 'Počítačová grafika'], ['ENC-HRM', 'Řízení lidských zdrojů'], ['EBA-ICB', 'Intercultural Business'], ['EBC-KOM', 'Komunikační dovednosti'],
    ['EBC-LAT', 'Sazba textů v LaTeXu'], ['EBC-MOB', 'Vývoj mobilních aplikací'], ['ENC-NEU', 'Neuronové sítě'], ['EBC-OPD', 'Osobní produktivita'],
    ['EBC-PSD', 'Psaní odborných textů'], ['EBC-ROB', 'Robotika v praxi'], ['EBC-STU', 'Startupy a podnikání'], ['EBC-UDR', 'Udržitelný rozvoj'],
  ].map(([code, name], i) => ({ id: String(610201 + i), code, name, end: i % 3 ? 'záp' : 'zk', credits: 3 + (i % 3), req: 'predmet-volitelny' }));
  const LISTED: Subject[] = [...SUBJECTS, ...ELECTIVES];
  const passSubjects = (period: string) =>
    page(
      'Hodnocení úspěšnosti předmětů',
      table(
        ['Kód', 'Název předmětu', 'Garant', 'Studentů', 'Zvolit'],
        LISTED.map((s, i) => [s.code, syllabus(s), (GUARANTOR[s.id] ?? T.pokorny).short, String(i < SUBJECTS.length ? 200 : 12 + ((i * 37) % 160)), `<a href="hodnoceni.pl?fakulta=2;obdobi=${period};odkud=;program=0;predmet=${period}${i};pismeno=;lang=cz">${icon('vstup', 'Zvolit')}</a>`]),
      ),
    );
  function passStats(period: string, subject: string) {
    const s = LISTED[Number(subject.slice(period.length))];
    if (!subject.startsWith(period) || !s) return undefined;
    // A few points of drift per year, so picking another year visibly changes the card.
    const k = (Number(period) % 7) + (LISTED.indexOf(s) % SUBJECTS.length);
    const exam = s.end === 'zk';
    const headers = exam ? ['A', 'B', 'C', 'D', 'E', 'F', 'zk-nedost'] : ['zap', 'nezap', 'zap-nedost'];
    const rows = exam
      ? [
          [14 + k, 22 + k, 31, 28 - k, 25, 58 + 2 * k, 9],
          [1, 3, 5 + k, 7, 10, 34 - k, 4],
          [0, 1, 2, 3, 4 + k, 21, 2],
        ]
      : [
          // Everyone sits the first attempt, so the later ones can only pass those who failed it.
          [140 + 3 * k, 38 - k, 5],
          [11 + k, 7, 1],
        ];
    return page(
      'Hodnocení úspěšnosti předmětů',
      `<b>${s.code} - ${s.name}</b><b>Ukončení: ${exam ? 'zkouška' : 'zápočet'}</b><p></p>${table(
        ['Termín', ...headers],
        rows.map((r, i) => [`termín ${i + 1}`, ...r.map(String)]),
      )}`,
    );
  }
  function passRatePage(q: string) {
    const v = (k: string) => new RegExp(`[?;]${k}=(\\d+)`).exec(q)?.[1];
    const faculty = v('fakulta');
    if (faculty !== '2') return undefined;
    const period = v('obdobi');
    const subject = v('predmet');
    if (period && subject) return passStats(period, subject);
    if (period) return q.includes('pismeno=all') ? passSubjects(period) : undefined;
    return passPeriods();
  }

  // Term detail (student/terminy_info.pl), see test/exams/fixtures/terminy_info.html.
  function termInfo(id: string | undefined) {
    const term = Object.values(TERMS).flat().find(([x]) => x === id);
    if (!term) return undefined;
    const [, s, date, room, , kind, t] = term;
    const pair = (l: string, v: string) => `<tr><td class="odsazena"><b>${l}</b></td><td class="odsazena">${v}</td></tr>`;
    return page(
      'Přihlašování na zkoušky',
      `<b>Informace o termínu</b><table><tbody>${[
        pair('Termín pro předmět:', syllabus(s)),
        pair('Termín vypsal:', `<a href="/auth/lide/clovek.pl?id=${t.id};lang=cz">${t.full}</a>`),
        pair('Druh termínu:', kind.replace(/<br\/>.*/, '')),
        pair('Délka trvání akce:', kind.startsWith('zkouška') ? '1 hodina 30 minut' : '45 minut'),
        pair('Termín vypisován na:', date),
        pair('Místo konání:', room),
        pair('Poznámka:', '--nezadána--'),
      ].join('')}</tbody></table>`,
    );
  }

  // ---------------------------------------------------------------- home, campus

  const home = () =>
    page(
      'Úvodní stránka',
      `<nav><div class="user-info"><a href="/auth/lide/clovek.pl?id=${UID};lang=cz">Student</a></div></nav><div id="menitko"><a href="/auth/student/moje_studium.pl">Moje studium</a></div>`,
    )
      .replace('<div id="stranka"><main>', '')
      .replace('</main></div>', '');

  // Buildings and rooms answer from the public room catalogue snapshot the map ships (rooms.json), so what IS
  // "says" agrees with the snapshot; buildings without catalogued rooms get an invented id.
  let buildingId = 900;
  const CAMPUS_IDS: Record<string, string> = Object.fromEntries(
    campus.buildings.buildings.map((b) => [b.code, campus.rooms.rooms.find((r) => r.building === b.code)?.buildingId ?? String(++buildingId)]),
  );

  // A building's room list (mistnosti/index.pl?areal=1;budova=…), see test/map/fixtures/building-rooms.html.
  function roomList(id: string) {
    const code = Object.keys(CAMPUS_IDS).find((c) => CAMPUS_IDS[c] === id);
    if (!code) return undefined;
    const rooms = campus.rooms.rooms.filter((r) => r.building === code);
    return page(
      'Místnosti',
      `<table><tbody><tr><td>Areál: </td><td>Brno - Černá Pole</td></tr><tr><td>Budova: </td><td>Budova ${code}</td></tr></tbody></table>` +
        table(
          ['Označení', 'Číslo', 'Budova', 'Pracoviště', 'Kapacita', 'Podrobnosti'],
          rooms.map((r) => [r.code, r.number ?? '', code, '', String(r.capacity ?? ''), `<a href="index.pl?areal=1;budova=${id};mistnostpodrobne=1;klic=${r.id};lang=cz">${icon('vstup', 'Vstup')}</a>`]),
        ),
    );
  }

  // Room detail (mistnosti/index.pl?…mistnostpodrobne=1;klic=…), see test/map/fixtures/room.html.
  function roomDetail(roomId: string) {
    const r = campus.rooms.rooms.find((x) => x.id === roomId);
    if (!r) return undefined;
    return page(
      'Místnosti',
      table(
        ['Název', 'Hodnota'],
        [
          ['Označení:', r.code],
          ['Druh místnosti:', r.kind ?? ''],
          ['Kapacita:', String(r.capacity ?? '')],
          ['Areál:', '<a href="index.pl?areal=1;arealpodrobne=1;klic=1;lang=cz">Brno - Černá Pole</a>'],
          ['Budova:', `<a href="index.pl?areal=1;budovapodrobne=1;klic=${CAMPUS_IDS[r.building]};lang=cz">Budova ${r.building}</a>`],
          ['Podlaží:', r.floor ?? ''],
          ['Popis:', r.description ?? '<i>nezadán</i>'],
        ],
      ),
    );
  }

  // Building detail (…budovapodrobne=1;klic=…), see test/map/fixtures/building.html; the description is
  // the public one already baked into buildings.json.
  function buildingDetail(id: string) {
    const b = campus.buildings.buildings.find((x) => CAMPUS_IDS[x.code] === id);
    if (!b) return undefined;
    return page('Místnosti', table(['Název', 'Hodnota'], [['Označení:', b.code], ['Název:', `Budova ${b.code}`], ['Popis:', b.about ?? '<i>nezadán</i>']]));
  }

  const campusPage = () =>
    page(
      'Místnosti',
      `<table><tbody><tr><td>Areál: </td><td>Brno - Černá Pole</td></tr></tbody></table>` +
        table(
          ['Označení budovy', 'Název', 'Počet učeben', 'Výběr budovy'],
          campus.buildings.buildings.map((b) => [b.code, `Budova ${b.code}`, '', `<a href="index.pl?areal=1;budova=${CAMPUS_IDS[b.code]};lang=cz">${icon('vstup', 'Vstup')}</a>`]),
        ),
    );

  // ---------------------------------------------------------------- bell (vývěska), classmates

  // New notice-board posts (vyveska/nove_prispevky.pl), see test/app/fixtures/vyveska-nove.html.
  const POSTS: [string, string, string, string[], Teacher, string][] = [
    ['95003', 'dulezita', `Změna rozvrhu v týdnu od ${day(2026, 12, 14).getUTCDate()}. ${day(2026, 12, 14).getUTCMonth() + 1}.`, ['Provozně ekonomická fakulta', 'Studijní oddělení'], T.krizova, dmy0(day(2026, 12, 8))],
    ['95002', 'normalni', 'Vánoční turnaj ve futsalu – přihlášky', ['Studentské spolky', 'Sport'], T.maly, dmy0(day(2026, 12, 7))],
    ['95001', 'normalni', 'Nabídka letní stáže v IT firmě', ['Inzerce', 'Nabízím'], T.simek, dmy0(day(2026, 12, 4))],
  ];
  const newPosts = () =>
    page(
      'Vývěska',
      `<div class="tabs"><a href="index.pl?zalozka=1;lang=cz">Strom příspěvků</a> <a href="nove_prispevky.pl?zalozka=2;lang=cz">Nové příspěvky (${POSTS.length})</a></div>` +
        table(
          ['Ozn.', 'Důležitost', 'Příspěvky', 'Vložil', 'Vloženo', 'Zobrazit'],
          POSTS.map(([id, level, title, path, t, date]) => [
            '',
            icon(`informace-${level}`),
            `${title}<br/><span>${path.map((p, i) => `<a href="slozka.pl?id=${40 + i};lang=cz">${p}</a>`).join(' / ')}</span>`,
            person(t),
            date,
            `<a href="slozka.pl?zobrazeni=1;id=41;zalozka=1;klic=${id};nove=1;lang=cz">${icon('vstup', 'Prohlížení informací')}</a>`,
          ]),
        ),
    );

  // "Moji spolužáci" (student/spoluzaci.pl), see test/lib/fixtures/spoluzaci-prehled.html.
  function classmates() {
    const link = (s: Subject, extra = '') =>
      `<a href="/auth/student/spoluzaci.pl?predmet=${s.id};;studium=${STUDY};obdobi=${PERIOD};${extra}lang=cz">${icon('vstup', 'Prohlížení informací')}</a>`;
    const rows = SUBJECTS.map((s, i) => {
      const sem = WEEKLY.find(([x, , , , , , seminar]) => x === s && seminar);
      const label = sem ? `${s.code} Cv ${DAY[sem[1]]} ${sem[2].replace(':', '.')}-${sem[3].replace(':', '.')} ${sem[4]} (${sem[7].short})` : '';
      return [s.code, syllabus(s), label, link(s), '', sem ? link(s, `skupina=${88000 + i};`) : ''];
    });
    return page('Moji spolužáci', table(['Kód', 'Předmět', 'Cvičení', 'všichni', 'od vyučujícího', 'ze cvičení'], rows));
  }

  // ---------------------------------------------------------------- e-tests and e-osnovy

  // The teacher's notebook's test results (list.pl?test=1), see test/subjects/fixtures/tests.html:
  // [name, points, max, percent, handed in].
  const ETESTS: Record<string, [string, string, string, string, string][]> = {
    [S.alg.id]: [['Vstupní test', '8,50', '10', '85,00 %', `${dmy(day(2026, 10, 7))} 13:20`]],
    [S.dbs.id]: [['SQL minitest', '4,00', '5', '80,00 %', `${dmy(day(2026, 11, 18))} 9:40`]],
  };
  function etests(id: string | undefined) {
    const s = SUBJECTS.find((x) => x.id === id);
    if (!s || !ETESTS[s.id]) return undefined;
    return page(
      'List záznamníku učitele',
      `<b>Předmět - ${s.name} ${s.code}</b><p></p>` +
        table(
          ['Název testu', 'Dosaženo bodů', 'Max. bodů', 'Způsob interpretace výsledků', 'Úspěšnost', 'Odevzdáno', 'Správce', 'Podrobnosti'],
          ETESTS[s.id].map(([name, got, max, pct, at]) => [name, got, max, 'základní', pct, at, person(GUARANTOR[s.id]), '']),
        ),
    );
  }

  // E-osnovy (elis/student/seznam_osnov.pl), see test/exams/fixtures/eosnov*.html: the list, each outline's details and
  // statistics, with the legends that explain their icons. Glyph ids are as IS draws them; the row's type icon is the
  // legend's "-small" variant with the same glyph.
  const eicon = (sysid: string, label: string, glyphs: number[]) =>
    `<span class="uf-icon xs" role="img" data-sysid="${sysid}" aria-label="${label}" title="${label}">${glyphs.map((g) => `<svg aria-hidden="true"><use xlink:href="/icons.svg#uc-glyph${g}" /></svg>`).join('')}</span>`;
  const legend = (entries: [string, string, number[], string][]) =>
    `<div class="uisLegend"><div class="uisLegendTitle"><a href="javascript:void(0)">Legenda</a></div><div class="uisLegendContent"><table><tbody><tr>${entries
      .map(([sysid, label, glyphs, text]) => `<td class="odsazena">${eicon(sysid, label, glyphs)}</td><td class="odsazena">${text}</td><td class="odsazena">&nbsp;</td>`)
      .join('')}</tr></tbody></table></div></div>`;
  const STATE_ICON: Record<string, [string, string, number[], string]> = {
    active: ['stav-aktivni2', 'Aktivní', [1021], 'aktivní'],
    notYet: ['stav-neprobehly', 'Neproběhlý', [1021], 'neproběhlé'],
    ended: ['stav-ukonceny2', 'Ukončený', [1021, 978], 'ukončené'],
  };
  const TYPE_ICON: Record<string, [string, string, number[], string]> = {
    test: ['cvicny-test', 'Cvičný test umožňující autoevaluaci nabytých znalostí.', [311], 'cvičný test'],
    text: ['text-opora', 'Studijní text předkládaný ve formě celé e-opory.', [460], 'studijní text - e-opora'],
  };
  type Activity = [string, 'test' | 'text', 'active' | 'notYet' | 'ended', string, number, string];
  // [id, subject, name, available from, to, activities: name, type, state, module, accesses, last access]
  const OUTLINES: [string, Subject, string, Date, Date, Activity[]][] = [
    ['41001', S.mie, 'E-testy z mikroekonomie', day(2026, 9, 21), day(2027, 2, 5), [
      ['Průběžný test 1', 'test', 'ended', 'Poptávka a nabídka', 2, `${dmy0(day(2026, 11, 12))} 14:20`],
      ['Průběžný test 2', 'test', 'active', 'Trh a konkurence', 0, ''],
      ['Studijní opora', 'text', 'active', 'Trh a konkurence', 5, `${dmy0(day(2026, 12, 2))} 18:45`],
      ['Závěrečný test', 'test', 'notYet', 'Opakování', 0, ''],
    ]],
    ['41002', S.mt1, 'Procvičování', day(2026, 10, 1), day(2026, 12, 20), [
      ['Derivace – cvičný test', 'test', 'active', 'Derivace', 3, `${dmy0(day(2026, 12, 6))} 20:10`],
      ['Integrály – cvičný test', 'test', 'notYet', 'Integrály', 0, ''],
    ]],
  ];
  function eosnovy(q: string) {
    const portal = `<form><div id="titulek"><b>Portál studenta</b><div><input value="${STUDY}" name="studium" type="hidden"/>Studium – <b>${STUDY_LABEL}</b>, období – <b>${PERIOD_NAME}</b></div></div><table class="portal_menu"><tbody><tr><td class="odsazena"><b><a href="/auth/elis/student/seznam_osnov.pl?studium=${STUDY};obdobi=${PERIOD};lang=cz" title="E-osnovy předmětů">E-osnovy předmětů</a></b></td></tr></tbody></table></form>`;
    const ids = `studium=${STUDY};obdobi=${PERIOD};`;
    const listLegend = legend([['osnova-pristupna', 'Přístupná osnova', [1021], 'přístupná osnova'], ['osnova-nepristupna', 'Nepřístupná osnova', [1021], 'nepřístupná osnova']]);
    const headers = ['Název předmětu', 'Název osnovy', 'Stav', 'Založil', 'Založeno', 'Podrobnosti', 'Statistiky', 'Vstup'];
    // Without study and period IS lists no outline; its own menu link carries them.
    if (q === '?lang=cz') return page('eLearningové osnovy', portal + '<b>eLearningové osnovy</b>' + table(headers, []) + listLegend);
    if (q === `?${ids}lang=cz`)
      return page(
        'eLearningové osnovy',
        portal +
          '<b>eLearningové osnovy</b>' +
          table(
            headers,
            OUTLINES.map(([id, s, name, from]) => [
              syllabus(s),
              name,
              eicon('osnova-pristupna', 'přístupná osnova', [1021]),
              person(GUARANTOR[s.id]),
              dmy0(addDays(from, -7)),
              `<a href="/auth/elis/student/seznam_osnov.pl?${ids}zobrazit=${id};lang=cz">${icon('prohlizeni-info', 'Prohlížení informací')}</a>`,
              `<a href="/auth/elis/student/seznam_osnov.pl?${ids}statistiky=${id};lang=cz">${icon('statistika-prehled', '')}</a>`,
              `<a href="/auth/elis/student/seznam_osnov.pl?${ids}osnova=${id};lang=cz">${icon('base-op', 'Vstup')}</a>`,
            ]),
          ) +
          listLegend,
      );
    const shown = /^\?studium=\d+;obdobi=\d+;(zobrazit|statistiky)=(\d+);lang=cz$/.exec(q);
    const o = shown && OUTLINES.find(([id]) => id === shown[2]);
    if (!shown || !o) return undefined;
    const [, s, name, from, to, activities] = o;
    if (shown[1] === 'zobrazit') {
      const pair = (l: string, v: string) => `<tr><td class="odsazena"><b>${l}: </b></td><td class="odsazena" colspan="2">${v}</td></tr>`;
      return page(
        'eLearningové osnovy',
        portal +
          '<b>Informace o osnově</b><p></p><table><tbody>' +
          [pair('Název', name), pair('Popis', 'nezadán'), pair('Typ', 'tématická osnova'), pair('Historie', 'ano'), pair('Omezení času', 'ano'), pair('Dostupnost', `${dmy(from)} 00:00 – ${dmy(to)} 23:59`), pair('Založeno', dmy(addDays(from, -7))), pair('Založil', person(GUARANTOR[s.id]))].join('') +
          '</tbody></table>',
      );
    }
    const rows = activities.map(([act, type, state, module, count, last]) => {
      const [tsys, tlabel, tglyphs] = TYPE_ICON[type];
      const [ssys, slabel, sglyphs] = STATE_ICON[state];
      return [act, eicon(`${tsys}-small`, tlabel, tglyphs), eicon(ssys, slabel, sglyphs), module, String(count), last, icon('prohlizeni-info', 'Prohlížení informací')];
    });
    rows.push(['<b>Celkem: </b>', '', '', '', String(activities.reduce((n, a) => n + a[4], 0)), '', '']);
    return page(
      'eLearningové osnovy',
      portal + `<b>Statistika osnovy ${name}</b><p></p>` + table(['Aktivita', 'Typ', 'Stav', 'Modul', 'Počet<br/>přístupů', 'Poslední přístup', 'Podrobnosti'], rows) + legend([...Object.values(STATE_ICON), ...Object.values(TYPE_ICON)]),
    );
  }

  // ---------------------------------------------------------------- the student, people (demo only)

  // The demo document: the home of a signed-in student, as the dashboard reads it (header, menu, notices).
  const MENU: [string, string][] = [
    ['Přihlašování na zkoušky', `/auth/student/terminy_seznam.pl?studium=${STUDY};obdobi=${PERIOD};lang=cz`],
    ['Průchod studiem (e-index)', `/auth/student/pruchod_studiem.pl?studium=${STUDY};obdobi=${PERIOD};lang=cz`],
    ['Moji spolužáci', `/auth/student/spoluzaci.pl?studium=${STUDY};obdobi=${PERIOD};lang=cz`],
    ['Odevzdávárny', `/auth/student/odevzdavarny.pl?studium=${STUDY};obdobi=${PERIOD};lang=cz`],
    ['Hodnocení úspěšnosti předmětů', '/auth/student/hodnoceni.pl?lang=cz'],
    ['Vývěska', '/auth/vyveska/nove_prispevky.pl?lang=cz'],
  ];
  const demoHome = () =>
    `<!DOCTYPE html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Úvodní stránka</title></head><body>` +
    `<nav><div class="user-info"><a href="/auth/lide/clovek.pl?id=${UID};lang=cz">${STUDENT}</a><div class="ident">${STUDY_LABEL}</div></div></nav>` +
    `<div id="stranka"><main><div class="zasadky-container"><div class="zasadka"><table class="zasadky-warning"><tbody><tr><td class="odsazena"><b>Ukázka: rozvrh, známky, termíny i lidé tady jsou vymyšlení.</b></td></tr></tbody></table></div></div>` +
    `<div id="menitko"><div class="polozky-obal"><span class="sekce-nadpis"><b>Moje studium</b></span><ul>${MENU.map(([t, href]) => `<li><a href="${href}">${t}</a></li>`).join('')}</ul></div></div>` +
    `</main></div></body></html>`;

  // The student's own clovek.pl, see test/lib/fixtures/clovek-vlastni.html.
  const personPage = () =>
    page(
      'Informace o osobě',
      `<table><tbody><tr><td class="odsazena"><table><tbody>` +
        `<tr><td class="odsazena"><span style="font-size: 1.125rem; font-weight: bold;">${STUDENT}</span></td></tr>` +
        `<tr><td class="odsazena">Identifikační číslo: ${UID}</td></tr>` +
        `<tr><td class="odsazena">Univerzitní e-mail: <a href="../posta/nova_zprava.pl?uzivatel=${UID};lang=cz">${LOGIN} [at] node.mendelu.cz</a></td></tr>` +
        `<tr><td class="odsazena"><b>B0413A140007&nbsp;&nbsp;Ekonomická informatika</b></td></tr>` +
        `<tr><td class="odsazena">${STUDY_LABEL}</td></tr>` +
        `</tbody></table></td></tr></tbody></table>`,
    );

  // Invented classmates for the people lists (spoluzaci.pl, terminy_info.pl?spoluzaci=1) and the people search.
  const NAMES = ['Dvořák Adam', 'Horáková Barbora', 'Jelínek David', 'Kopecká Eliška', 'Marek Filip', 'Němcová Hana', 'Pospíšil Jakub', 'Růžičková Klára', 'Sedlák Lukáš', 'Urbanová Marie', 'Veselý Ondřej', 'Zemanová Petra', 'Bartoš Radek', 'Fialová Simona', 'Kolář Tomáš', 'Šťastná Veronika', 'Vlček Vojtěch', 'Holubová Zuzana'];
  const CLASSMATES = NAMES.map((name, i) => ({ id: String(820001 + i), name, info: i % 5 ? STUDY_LABEL : 'PEF B-SE prez [sem 1, roč 1]' }));

  function peopleList(title: string, count: number) {
    const rows = CLASSMATES.slice(0, count).map((p, i) => [`${i + 1}.`, `<a href="../lide/clovek.pl?id=${p.id};lang=cz">${p.name}</a>`, p.info, '']);
    return page(title, `<div class="small"><span class="small">Zobrazeno 1 až ${rows.length} z&nbsp;${rows.length}.</span></div>` + table(['', 'Jméno spolužáka', 'Informace o&nbsp;studiu', 'Poslat e-mail'], rows));
  }

  // IS's people search suggest (system/uissuggest.pl, handler lide): {"data":[[name, id, "", info], …], "more":0}.
  function suggest(q: string) {
    const fold = (x: string) => x.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const key = fold(new URLSearchParams(q.replaceAll(';', '&')).get('_suggestKey') ?? '');
    const people = [
      ...Object.values(T).map((t) => [t.full, t.id, '', 'Provozně ekonomická fakulta']),
      ...CLASSMATES.map((p) => [p.name, p.id, '', p.info]),
    ].filter(([name]) => fold(name).split(/[\s,.]+/).some((w) => w.startsWith(key)) || fold(name).includes(key));
    return JSON.stringify({ data: people.slice(0, 25), more: people.length > 25 ? 1 : 0 });
  }

  function isPage(url: string): string | undefined {
    const u = new URL(url);
    const q = u.search;
    switch (u.pathname) {
      case '/auth/':
        return home();
      case '/auth/katalog/rozvrhy_view.pl':
        return timetableJson(q);
      case '/auth/ca/prehled_tydnu.pl':
        return teachingWeeks();
      case '/auth/student/terminy_seznam.pl':
        return termList();
      case '/auth/student/pruchod_studiem.pl':
        return eindex();
      case '/auth/student/studium.pl':
        return studyInfo();
      case '/auth/student/list.pl':
        if (q.includes('test=1')) return etests(/predmet=(\d+)/.exec(q)?.[1]);
        return q.includes('prubezne=1') ? assessment(/predmet=(\d+)/.exec(q)?.[1]) : notebook();
      case '/auth/student/odevzdavarny.pl':
        return submissions();
      case '/auth/studijni/studijni_povinnosti.pl':
        return q === `?studium=${STUDY};obdobi=${PERIOD};lang=cz` ? studyPlan() : undefined;
      case '/auth/elis/student/seznam_osnov.pl':
        return eosnovy(q);
      case '/auth/dok_server/slozka.pl':
        return /^\?id=\d+;typ=mod;on=0;lang=cz$/.test(q) ? folder(/id=(\d+)/.exec(q)![1]) : undefined;
      case '/auth/katalog/syllabus.pl':
        return syllabusPage(/predmet=(\d+)/.exec(q)?.[1]);
      case '/auth/student/hodnoceni.pl':
        return passRatePage(q);
      case '/auth/vyveska/nove_prispevky.pl':
        return newPosts();
      case '/auth/student/spoluzaci.pl':
        if (q === '?lang=cz') return classmates();
        return /predmet=\d+/.test(q) ? peopleList('Spolužáci v předmětu', q.includes('skupina=') ? 14 : CLASSMATES.length) : undefined;
      case '/auth/student/terminy_info.pl':
        return q.includes('spoluzaci=1') ? peopleList('Přihlášení na termín', 11) : termInfo(/termin=(\d+)/.exec(q)?.[1]);
      case '/auth/lide/clovek.pl':
        return new URLSearchParams(q.replaceAll(';', '&')).get('id') === UID ? personPage() : undefined;
      case '/auth/system/uissuggest.pl':
        return suggest(q);
      case '/auth/mistnosti/index.pl': {
        if (q === '?areal=1;lang=cz') return campusPage();
        const b = /^\?areal=1;budova=(\d+);lang=cz$/.exec(q);
        if (b) return roomList(b[1]);
        const bd = /budovapodrobne=1;klic=(\d+)/.exec(q);
        if (bd) return buildingDetail(bd[1]);
        const r = /mistnostpodrobne=1;klic=(\d+)/.exec(q) ?? /zobrazit_mistnost=(\d+)/.exec(q);
        return r ? roomDetail(r[1]) : undefined;
      }
    }
    return undefined;
  }

  // ---------------------------------------------------------------- menza (skm.mendelu.cz, sklubpixie.cz)

  const MEALS_X = {
    Polévka: [['Hovězí vývar s nudlemi', '1, 3, 9', '18,00']],
    'Hlavní jídlo': [
      ['Kuřecí plátek na paprice, dušená rýže', '1, 7', '82,00'],
      ['Vepřová pečeně, bramborové knedlíky, zelí', '1, 3, 7', '86,00'],
      ['Zeleninové rizoto se sýrem', '7, 9', '69,00'],
      ['Smažený sýr, vařené brambory, tatarská omáčka', '1, 3, 7', '89,00'],
    ],
    'Minutky': [['Hovězí burger s hranolky', '1, 3, 7, 11', '129,00']],
  };
  const MEALS_JAK = {
    Polévka: [['Čočková polévka', '1, 9', '16,00']],
    'Hlavní jídlo': [
      ['Pečené kuřecí stehno, bramborová kaše', '7', '76,00'],
      ['Penne s pestem a parmazánem', '1, 7, 8', '72,00'],
      ['Hovězí guláš, houskový knedlík', '1, 3, 7', '86,00'],
    ],
  };
  // The menus are for the week the calendar shows (teaching week 12). On a weekend the menza tab shows the
  // next Monday, so the menus move to the next week: a reviewer trying the demo on a Saturday sees meals too.
  const weekend = now.getDay() === 0 || now.getDay() === 6;
  const MENU_MONDAY = addDays(SEMESTER_START, (weekend ? 12 : 11) * 7);

  function skmDay(date: Date, meals: Record<string, string[][]>) {
    const names = ['Neděle', 'Pondělí', 'Úterý', 'Středa', 'Čtvrtek', 'Pátek', 'Sobota'];
    const rows = Object.entries(meals)
      .map(
        ([cat, list]) =>
          `<tr><td class='j-kategorie'>${cat}</td><td></td></tr>` +
          list
            .map(([name, allergens, price]) => {
              const a = allergens.split(', ').map((n) => `<span title='Alergen č.${n}'>${n}</span>`).join(', ');
              return `<tr class='jidlo'><td class='j-nazev'><span class='j-slozeni'>${name}</span> (${a})</td><td class='j-cena'>${price}</td></tr>`;
            })
            .join(''),
      )
      .join('');
    return `<h3>${names[date.getUTCDay()]} ${dmy(date)}</h3><table class='jidelnicek '><tr><th></th><th><span title='Student' class='j-jedlik'>St.</span></th></tr>${rows}</table>`;
  }

  function skm() {
    const outlet = (id: string, meals: Record<string, string[][]>) => `<div id="${id}">${[0, 1, 2, 3, 4].map((i) => skmDay(addDays(MENU_MONDAY, i), meals)).join('')}</div>`;
    return `<!DOCTYPE html><html lang="cs"><head><meta charset="utf-8"><title>Jídelní lístek</title></head><body><div id="main"><h1>Jídelní lístek</h1><div id="tabs"><ul><li><a href="#vydejna-x">Výdejna X</a></li><li><a href="#menza-jak">Menza JAK</a></li></ul>${outlet('vydejna-x', MEALS_X)}${outlet('menza-jak', MEALS_JAK)}</div></div></body></html>`;
  }

  function sklub() {
    const friday = addDays(MENU_MONDAY, 4);
    const dm = (d: Date) => `${d.getUTCDate()}.${d.getUTCMonth() + 1}.`;
    const lines = [
      `Menu ${dm(MENU_MONDAY)}-${dm(friday)}${friday.getUTCFullYear()}`,
      'Pondělí: Česnečka (7)',
      'A) 150g Kuřecí stehno, bramborová kaše (7)',
      'B) 300g Těstoviny s rajčatovou omáčkou (1,3)',
      'Úterý: Gulášová polévka (1)',
      'A) 140g Kuřecí nudličky na kari, rýže (7)',
      'B) 250g Bramborové noky se špenátem (1,3,7)',
      'Středa: Hrachová polévka (1)',
      'A) 150g Pečená krkovice, knedlík, zelí (1,3)',
      'Čtvrtek: Zeleninová polévka (9)',
      'A) 120g Smažený řízek, bramborový salát (1,3,7)',
      'Pátek: Kulajda (1,3,7)',
      'A) 300g Špagety carbonara (1,3,7)',
    ];
    const state = { a: { C: { A: ['DENNÍ MENU'] } }, b: { C: { A: ['135 ,-'], B: [7] } }, d: { C: { A: lines, B: [3] } } };
    return `<!DOCTYPE html><html><head><title>S-klub</title></head><body><script>window.__state=${JSON.stringify(state)};</script></body></html>`;
  }

  function menzaPage(url: string): string | undefined {
    if (url === 'https://skm.mendelu.cz/stravovani/28603-jidelni-listek') return skm();
    if (url === 'https://sklubpixie.cz/page-4') return sklub();
    return undefined;
  }

  return { isPage, menzaPage, demoHome };
}
