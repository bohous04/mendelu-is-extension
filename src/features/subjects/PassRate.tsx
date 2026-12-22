// "Úspěšnost": how earlier students of the subject did, from IS's own statistics (src/lib/passrate.ts). The
// newest finished run by default; the student can pick an earlier year of the same semester type.
import { useEffect, useState } from 'preact/hooks';
import { useQuery } from '../../lib/cache';
import { passRateQuery, percent, type PassSummary, type PeriodChoice } from '../../lib/passrate';
import type { Subject } from './data';
import { IconExternal, plural } from './ui';

/** Rate tones: at least 70 % passing reads as good, under 40 % as poor, the rest in between. */
export const rateTone = (rate: number) => (rate >= 70 ? 'ok' : rate >= 40 ? 'warn' : 'bad');

export function PassRateCard({ uid, subject }: { uid: string; subject: Subject }) {
  const [periodId, setPeriodId] = useState<string>();
  // The choices come with the first answer; they are kept while another year loads, so the select stays put.
  const [choices, setChoices] = useState<PeriodChoice[]>();
  const q = useQuery(passRateQuery(uid, subject.id, subject.code, periodId));
  const r = q.data;
  const fresh = r && r.kind !== 'failed' ? r.choices : undefined;
  useEffect(() => {
    if (fresh) setChoices(fresh);
  }, [fresh]);
  const offered = fresh ?? choices;
  const shown = (r && r.kind !== 'failed' && r.periodId) || periodId;
  return (
    <section class="sj-card sj-pass">
      <h2 class="sj-pass-head">
        Úspěšnost
        {offered && offered.length > 1 ? (
          <select
            class="sj-period"
            aria-label="Období statistiky"
            value={shown}
            onChange={(e) => setPeriodId((e.target as HTMLSelectElement).value)}
          >
            {offered.map((c) => (
              <option value={c.id}>{c.label}</option>
            ))}
          </select>
        ) : (
          r?.kind === 'ok' && <span class="sj-count">{r.period}</span>
        )}
      </h2>
      {!r ? (
        q.error ? (
          <p class="sj-inline-err">Statistiku úspěšnosti se nepodařilo načíst ({q.error.message}).</p>
        ) : (
          <Skeleton />
        )
      ) : r.kind === 'failed' ? (
        <p class="sj-inline-err">Statistiku úspěšnosti se nepodařilo načíst ({r.why}).</p>
      ) : r.kind === 'none' ? (
        <p class="sj-empty">{r.why}</p>
      ) : (
        <>
          {r.rates.map((s) => (
            <Summary s={s} titled={r.rates.length > 1} mine={subject.grade ?? undefined} />
          ))}
          <div class="sj-links" style="margin-top:14px">
            <a class="sj-link" href={r.href} target="_blank">
              <IconExternal /> Statistika v IS
            </a>
          </div>
        </>
      )}
    </section>
  );
}

/** The loaded card's shape (the rate tile and three attempt rows), so the page below does not jump. */
function Skeleton() {
  return (
    <div class="sj-rate" aria-busy="true">
      <div class="sj-hero">
        <span class="sj-grade sj-skel-tile" />
        <span class="sj-skel" style="width:55%" />
      </div>
      <div class="sj-rate-skel">
        <span class="sj-skel" />
        <span class="sj-skel" />
        <span class="sj-skel" />
      </div>
    </div>
  );
}

/** mine: the student's own grade, marked in the histogram ("tvoje") when it is one of its bars. */
function Summary({ s, titled, mine }: { s: PassSummary; titled: boolean; mine?: string }) {
  const rate = percent(s.passed, s.students);
  const most = Math.max(...s.grades.map((g) => g.count), 1);
  return (
    <div class="sj-rate">
      {titled && <div class="sj-subh">{s.ending}</div>}
      <div class="sj-hero">
        <div class="sj-grade sj-rate-big" data-tone={rateTone(rate)}>
          {rate} %
        </div>
        <div>
          <h3>
            {s.ending === 'zápočet' ? 'Zápočet získalo' : 'Předmět udělalo'} {s.passed} z {s.students} {plural(s.students, 'studenta', 'studentů', 'studentů')}
          </h3>
          <p class="sj-small">Počítá i ty, kdo na termín nepřišli.</p>
        </div>
      </div>
      <div class="sj-rate-rows">
        {s.attempts.map((a) => {
          const p = a.took ? percent(a.passed, a.took) : 0;
          return (
            <div class="sj-rate-row">
              <span>{a.label[0].toUpperCase() + a.label.slice(1)}</span>
              <span class="sj-rate-bar" aria-hidden="true">
                <i style={`width:${p}%`} />
              </span>
              <b>{p} %</b>
              <span class="sj-small sj-muted">
                {a.passed} z {a.took}
              </span>
            </div>
          );
        })}
      </div>
      {s.grades.length > 1 && (
        <figure class="sj-rate-hist">
          <figcaption class="sj-small sj-muted">Známky úspěšných · F a neúčast tu nejsou</figcaption>
          <div class="sj-rate-grades">
            {s.grades.map((g) => (
              <span class="sj-rate-grade" data-mine={g.label === mine || undefined} title={`${g.label}: ${g.count}${g.label === mine ? ' (tvoje známka)' : ''}`}>
                <i data-grade={g.label} style={`height:${Math.max(2, Math.round((56 * g.count) / most))}px`} />
                <b>{g.label}</b>
                <span class="sj-small sj-muted">{g.label === mine ? `${g.count} · tvoje` : g.count}</span>
              </span>
            ))}
          </div>
        </figure>
      )}
    </div>
  );
}
