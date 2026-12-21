// "Spolužáci" (kdo jde se mnou) in the subject detail: the student's seminar group or everyone enrolled (the
// lectures), one list at a time behind a switch, then the people on the exam terms the student is registered
// for. The chosen list loads when shown, the term lists when opened (src/app/PeopleList.tsx).
import { useState } from 'preact/hooks';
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
  // The seminar group first: it is the smaller list and the people the student actually sits with.
  const lists = links
    ? [
        ...links.groups.map((g) => ({ href: g.href, label: links.groups.length > 1 ? prettyEvent(g.label) : prettyEvent(g.label).split(' · ')[0], title: prettyEvent(g.label) })),
        { href: links.all, label: 'Celý předmět', title: 'Celý předmět (přednášky)' },
      ]
    : [];
  const [picked, setPicked] = useState<string>();
  const shown = lists.find((l) => l.href === picked) ?? lists[0];
  return (
    <>
      <section class="sj-card">
        <h2>Spolužáci</h2>
        {!q.data ? (
          q.error ? (
            <p class="sj-inline-err">Seznamy spolužáků se nepodařilo načíst ({q.error.message}).</p>
          ) : (
            <div aria-busy="true">
              <span class="sj-skel pl-skel" style="width:55%" />
              <span class="sj-skel pl-skel" style="width:70%" />
            </div>
          )
        ) : !shown ? (
          <p class="sj-empty">IS k tomuto předmětu seznam spolužáků nemá.</p>
        ) : (
          <>
            {lists.length > 1 && (
              <div class="sj-seg" role="group" aria-label="Který seznam">
                {lists.map((l) => (
                  <button key={l.href} type="button" aria-pressed={l === shown} onClick={() => setPicked(l.href)}>
                    {l.label}
                  </button>
                ))}
              </div>
            )}
            {/* Which list this is: the group's time and room (the one-word switch leaves them out), or the only list's name. */}
            {(lists.length === 1 || (links!.groups.length === 1 && shown.href !== links!.all)) && (
              <p class="sj-small sj-muted sj-seg-note">{shown.title}</p>
            )}
            <PeopleList key={shown.href} inline title={shown.title} load={(page, signal) => fetchPeoplePage(shown.href, page, signal)} />
          </>
        )}
      </section>
      {terms.length > 0 && (
        <section class="sj-card">
          <h2>Na termínu se mnou</h2>
          {terms.map((t) => (
            <PeopleList
              key={t.id}
              title={`Termín ${fmtTermDate(t.start)}`}
              count={othersOn(t)}
              load={(page, signal) => fetchPeoplePage(termPeopleUrl(list!, t.id), page, signal)}
            />
          ))}
        </section>
      )}
    </>
  );
}
