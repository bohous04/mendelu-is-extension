// "Spolužáci" (kdo jde se mnou) in the subject detail: everyone enrolled (the lectures), the student's seminar
// groups and the people on the exam terms the student is registered for. Lists load only when opened
// (src/app/PeopleList.tsx).
import { PeopleList } from '../../app/PeopleList';
import { useQuery } from '../../lib/cache';
import { classmatesQuery } from '../../lib/classmates';
import { fetchPeoplePage } from '../../lib/people';
import { othersOn, termPeopleUrl } from '../../lib/terms';
import type { Data } from './index';
import { fmtTermDate, prettyEvent, subjectTerms, type Subject } from './data';

export function ClassmatesCard({ data, subject }: { data: Data; subject: Subject }) {
  const q = useQuery(classmatesQuery(data.uid));
  const links = q.data?.[subject.id];
  const list = data.terms.data;
  const terms = list ? subjectTerms(subject.id, list, data.now).registered : [];
  return (
    <section class="sj-card">
      <h2>
        Spolužáci <span class="sj-count">kdo jde se mnou</span>
      </h2>
      {!q.data ? (
        q.error ? (
          <p class="sj-inline-err">Seznamy spolužáků se nepodařilo načíst ({q.error.message}).</p>
        ) : (
          // The usual card: the whole subject and one seminar group, as rows of the final height.
          <div aria-busy="true">
            <span class="sj-skel pl-skel" style="width:55%" />
            <span class="sj-skel pl-skel" style="width:70%" />
          </div>
        )
      ) : !links ? (
        <p class="sj-empty">IS k tomuto předmětu seznam spolužáků nemá.</p>
      ) : (
        <>
          <PeopleList title="Celý předmět (přednášky)" load={(page, signal) => fetchPeoplePage(links.all, page, signal)} />
          {links.groups.map((g) => (
            <PeopleList key={g.href} title={prettyEvent(g.label)} load={(page, signal) => fetchPeoplePage(g.href, page, signal)} />
          ))}
        </>
      )}
      {terms.map((t) => (
        <PeopleList
          key={t.id}
          title={`Termín ${fmtTermDate(t.start)}`}
          count={othersOn(t)}
          load={(page, signal) => fetchPeoplePage(termPeopleUrl(list!, t.id), page, signal)}
        />
      ))}
    </section>
  );
}
