// "Úspěšnost": how last year's students of the subject did, from IS's own statistics (src/lib/passrate.ts).
import { useQuery } from '../../lib/cache';
import { passRateQuery, percent, type PassSummary } from '../../lib/passrate';
import type { Subject } from './data';
import { IconExternal, plural } from './ui';

export function PassRateCard({ uid, subject }: { uid: string; subject: Subject }) {
  const q = useQuery(passRateQuery(uid, subject.id, subject.code));
  const r = q.data;
  return (
    <section class="sj-card">
      <h2>
        Úspěšnost
        {r?.kind === 'ok' && <span class="sj-count">{r.period}</span>}
      </h2>
      {!r ? (
        q.error ? (
          <p class="sj-inline-err">Statistiku úspěšnosti se nepodařilo načíst ({q.error.message}).</p>
        ) : (
          <span class="sj-skel" style="width:60%" />
        )
      ) : r.kind === 'failed' ? (
        <p class="sj-inline-err">Statistiku úspěšnosti se nepodařilo načíst ({r.why}).</p>
      ) : r.kind === 'none' ? (
        <p class="sj-empty">{r.why}</p>
      ) : (
        <>
          {r.rates.map((s) => (
            <Summary s={s} titled={r.rates.length > 1} />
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

function Summary({ s, titled }: { s: PassSummary; titled: boolean }) {
  const rate = percent(s.passed, s.students);
  const most = Math.max(...s.grades.map((g) => g.count), 1);
  return (
    <div class="sj-rate">
      {titled && <div class="sj-subh">{s.ending}</div>}
      <div class="sj-hero">
        <div class="sj-grade" style="font-size:21px;color:var(--text)">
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
        <div class="sj-rate-grades" aria-label="Známky těch, kdo předmět udělali">
          {s.grades.map((g) => (
            <span class="sj-rate-grade" title={`${g.label}: ${g.count}`}>
              <i style={`height:${Math.max(2, Math.round((40 * g.count) / most))}px`} />
              <b>{g.label}</b>
              <span class="sj-small sj-muted">{g.count}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
