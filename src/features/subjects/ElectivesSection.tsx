// "Volitelné navíc" in the next semester's plan view. Nothing loads before the section is opened, and a subject's
// credits, completion and pass rate only once that subject is.
import { useState } from 'preact/hooks';
import { useQuery } from '../../lib/cache';
import { passRateQuery, percent } from '../../lib/passrate';
import { syllabiQuery, syllabusHref } from './data';
import { electivesQuery, extraSubjects, searchSubjects, semesterType, type Elective } from './electives';
import type { Semester } from './plan';
import type { StudyPlan } from './plan-parse';
import { ErrorNote, IconChevron, IconExternal, plural } from './ui';

type Props = { uid: string; plan: StudyPlan; semester: Semester };

export function ElectivesSection(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <section class="stp-extra">
      <h2>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          <IconChevron />
          Volitelné navíc
        </button>
      </h2>
      {open ? <List {...props} /> : <p class="stp-lead">Předměty mimo tvůj plán, které fakulta učila v posledním semestru stejného typu. Načtou se po otevření.</p>}
    </section>
  );
}

function List({ uid, plan, semester }: Props) {
  const q = useQuery(electivesQuery(uid, plan, semesterType(semester, plan.period)));
  const [text, setText] = useState('');
  const [shown, setShown] = useState<string>();
  if (!q.data)
    return q.error && !q.loading ? (
      <ErrorNote error={q.error} onRetry={q.refresh} />
    ) : (
      <div class="stp-skel" aria-busy="true" aria-label="Načítám předměty fakulty z IS">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} class="sj-skel" />
        ))}
      </div>
    );
  const { period, faculty, subjects } = q.data;
  const extra = extraSubjects(subjects, plan);
  const found = searchSubjects(extra, text);
  return (
    <>
      <p class="stp-lead">
        Co {faculty} učila v semestru {period}. Příště to může být jinak a jestli si předmět můžeš zapsat, rozhoduje IS. Sport ani předměty jiných fakult tu nejsou.
      </p>
      <input class="stp-search" type="search" placeholder="Název nebo začátek kódu" aria-label="Hledat ve volitelných předmětech" value={text} onInput={(e) => setText(e.currentTarget.value)} />
      <p class="stp-found" role="status">
        {found.length ? `${found.length} ${plural(found.length, 'předmět', 'předměty', 'předmětů')}` : 'Nic takového v seznamu není.'}
      </p>
      <ul class="stp-extras">
        {found.map((s) => (
          <li key={s.id}>
            <button type="button" aria-expanded={shown === s.id} onClick={() => setShown(shown === s.id ? undefined : s.id)}>
              <span>
                <span class="stp-name">{s.name}</span>
                <span class="sj-code">{s.code}</span>
              </span>
              {s.students !== null && <span class="stp-students">{`${s.students} ${plural(s.students, 'student', 'studenti', 'studentů')}`}</span>}
            </button>
            {shown === s.id && <Facts uid={uid} s={s} />}
          </li>
        ))}
      </ul>
    </>
  );
}

function Facts({ uid, s }: { uid: string; s: Elective }) {
  const syllabi = useQuery(syllabiQuery(uid, [s]));
  const rate = useQuery(passRateQuery(uid, s.id, s.code));
  const entry = syllabi.data?.[s.id];
  const syllabus = entry && 'ok' in entry ? entry.ok : undefined;
  const failed = (entry && 'error' in entry ? entry.error : undefined) ?? syllabi.error?.message;
  const r = rate.data;
  return (
    <div class="stp-facts">
      <p>{syllabus ? `${syllabus.completionText || 'ukončení sylabus neuvádí'}, ${syllabus.credits === null ? 'kredity sylabus neuvádí' : `${syllabus.credits} ${plural(syllabus.credits, 'kredit', 'kredity', 'kreditů')}`}` : failed ? `Sylabus se nepodařilo načíst (${failed}).` : 'Načítám sylabus…'}</p>
      {!r ? (
        <p>{rate.error ? `Úspěšnost se nepodařilo načíst (${rate.error.message}).` : 'Načítám úspěšnost…'}</p>
      ) : r.kind === 'ok' ? (
        r.rates.map((x) => (
          <p key={x.ending}>
            Úspěšnost {percent(x.passed, x.students)} % z {x.students} studentů ({x.ending}, {r.period})
          </p>
        ))
      ) : (
        <p>{r.kind === 'failed' ? `Úspěšnost se nepodařilo načíst (${r.why}).` : r.why}</p>
      )}
      <a href={syllabusHref(s.id)} target="_blank" rel="noopener">
        Sylabus v IS
        <IconExternal />
      </a>
    </div>
  );
}
