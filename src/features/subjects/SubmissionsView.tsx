// Předměty → Odevzdávárny (#predmety:odevzdavarny): every submission box, by what the student has to do with it.
// Files are uploaded in IS: this view links to its list and to a box's read-only detail, never to the upload page.
import type { ComponentChildren } from 'preact';
import { SourcesFreshness } from '../../app/Freshness';
import { PageHeader } from '../../app/PageHeader';
import { useQuery } from '../../lib/cache';
import { useWallClock } from '../../lib/time';
import { fmtDeadline, submissionsQuery } from './data';
import type { Submission } from './parse';
import { groupSubmissions, timeLeft } from './submissions';
import css from './submissions.css';
import { SubjectsSwitch } from './Switch';
import { ErrorNote, IconExternal, plural } from './ui';

const LIST_IN_IS = '/auth/student/odevzdavarny.pl?lang=cz';

export function SubmissionsView({ uid }: { uid: string }) {
  const boxes = useQuery(submissionsQuery(uid));
  const now = useWallClock(60_000).iso;
  const groups = boxes.data && groupSubmissions(boxes.data);
  return (
    <div class="sb">
      <style>{css}</style>
      <PageHeader title="Předměty" sub="Odevzdávárny" middle={<SubjectsSwitch boxes={boxes.data} current="submissions" />} freshness={<SourcesFreshness sources={[boxes]} />} />
      {boxes.error && !boxes.loading && <ErrorNote error={boxes.error} onRetry={boxes.refresh} />}
      {!groups ? (
        boxes.loading && (
          <div class="sb-skel" aria-busy="true" aria-label="Načítám odevzdávárny z IS">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} class="sj-skel" />
            ))}
          </div>
        )
      ) : !boxes.data!.length ? (
        <p class="sb-empty">IS ti teď žádnou odevzdávárnu neukazuje.</p>
      ) : (
        <>
          <Group title="K odevzdání" boxes={groups.open} now={now} empty="Teď nemáš co odevzdat.">
            {groups.open.length > 0 && (
              <a class="btn" href={LIST_IN_IS} target="_blank" rel="noopener">
                Nahrát soubory v IS
                <IconExternal />
              </a>
            )}
          </Group>
          {groups.submitted.length > 0 && <Group title="Odevzdané" boxes={groups.submitted} now={now} />}
          {groups.closed.length > 0 && <Group title="Zavřené bez odevzdání" boxes={groups.closed} now={now} />}
        </>
      )}
    </div>
  );
}

function Group({ title, boxes, now, empty, children }: { title: string; boxes: Submission[]; now: string; empty?: string; children?: ComponentChildren }) {
  return (
    <section class="sb-group">
      <header>
        <h2>
          {title} {boxes.length > 0 && <span class="sj-count">{boxes.length}</span>}
        </h2>
        {children}
      </header>
      {boxes.length ? (
        <ul>
          {boxes.map((b) => (
            <Box key={b.detailHref ?? `${b.subjectId}:${b.name}:${b.deadline}`} b={b} now={now} />
          ))}
        </ul>
      ) : (
        <p class="sb-empty">{empty}</p>
      )}
    </section>
  );
}

function filesText(b: Submission): string {
  if (b.files === null) return '';
  if (b.files === 0) return b.state === 'open' ? 'zatím bez souboru' : 'bez souboru';
  return `${b.files} ${plural(b.files, 'soubor', 'soubory', 'souborů')}`;
}

function Box({ b, now }: { b: Submission; now: string }) {
  const left = b.state === 'open' ? timeLeft(b.deadline, now) : undefined;
  const facts = [filesText(b), b.topic && `téma: ${b.topic}`, b.forWhom].filter(Boolean);
  return (
    <li class="sb-box">
      <div class="sb-what">
        <h3>{b.name}</h3>
        <a class="sb-subject" href={`#predmety:${b.subjectId}`}>
          {b.subject}
        </a>
        {facts.length > 0 && <p>{facts.join(' · ')}</p>}
        {b.instructions === null && <p>Pokyny se nepodařilo přečíst, najdeš je v IS.</p>}
        {b.instructions && (
          <details>
            <summary>Pokyny</summary>
            <p class="sb-text">{b.instructions}</p>
          </details>
        )}
      </div>
      <div class="sb-when">
        {b.state === 'submitted' && <b>{b.points ? `${b.points} b.` : 'zatím bez bodů'}</b>}
        {left && <b data-urgency={left.urgency}>{left.text}</b>}
        <span>
          {b.state === 'open' ? 'do ' : 'termín '}
          {fmtDeadline(b.deadline)}
        </span>
        {left?.urgency === 'past' && <span>IS ji má pořád otevřenou</span>}
        {b.detailHref && (
          <a href={b.detailHref} target="_blank" rel="noopener" aria-label={`Podrobnosti odevzdávárny ${b.name} v IS`}>
            Podrobnosti v IS
            <IconExternal />
          </a>
        )}
      </div>
    </li>
  );
}
