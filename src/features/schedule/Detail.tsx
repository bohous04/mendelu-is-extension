// Side panel (bottom sheet on mobile) for one lesson or exam term.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { ViewProps } from '../registry';
import { useFolder } from '../../lib/folder';
import { useNotebook } from '../../lib/notebook';
import { eventKey, type CalEvent } from './model';
import { folderHref, isPast, kindLabel, personHref, syllabusHref, termInfoHref, timeLabel } from './labels';
import { dayMonth, durationLabel, fromKey, hm, weekday, weekdayShort } from './time';
import { CloseIcon, ExternalIcon, FolderIcon } from './icons';
import type { Now } from '.';

type Props = {
  uid: string;
  event: CalEvent;
  events: CalEvent[];
  now: Now;
  onClose: () => void;
  onOpen: (e: CalEvent) => void;
  navigate: ViewProps['navigate'];
};

export function Detail({ uid, event: e, events, now, onClose, onOpen, navigate }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = (document.getElementById('isplus-root')?.shadowRoot?.activeElement as HTMLElement | null) ?? null;
    closeRef.current?.focus();
    const onKey = (k: KeyboardEvent) => k.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => {
      removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, []);

  const subjectId = e.subjectId;
  const later = events
    .filter((o) => o !== e && subjectId && o.subjectId === subjectId && !isPast(o, now.today, now.min))
    .sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1));
  const lessons = later.filter((o) => o.kind !== 'exam').slice(0, 4);
  const terms = later.filter((o) => o.kind === 'exam');

  return (
    <div class="dt-wrap">
      <div class="dt-backdrop" onClick={onClose} />
      <div class="dt" role="dialog" aria-modal="true" aria-labelledby="dt-title">
        <header class="dt-head">
          <span class={`chip kind--${e.kind}`}>{kindLabel(e)}</span>
          <span class="dt-date">
            {weekday(e.date)} {dayMonth(e.date)}
          </span>
          <button ref={closeRef} class="btn btn-icon btn-ghost dt-close" onClick={onClose} aria-label="Zavřít (Esc)" title="Zavřít (Esc)">
            <CloseIcon />
          </button>
        </header>
        <h2 id="dt-title" class="dt-title">
          {e.name}
        </h2>
        {e.code && <p class="dt-code">{e.code}</p>}

        <dl class="dt-facts">
          {e.kind === 'exam' ? (
            <>
              <dt>Začátek</dt>
              <dd>
                {hm(e.start)} <span class="dt-note">IS konec termínu neuvádí</span>
              </dd>
              <dt>Místo</dt>
              <dd>{e.roomId ? <MapLink roomId={e.roomId} navigate={navigate}>{e.room}</MapLink> : e.room || '—'}</dd>
              <dt>Druh</dt>
              <dd>
                {e.type}
                {e.form && ` (${e.form})`}
              </dd>
              {e.occupancy && (
                <>
                  <dt>Přihlášeno</dt>
                  <dd>{e.occupancy}</dd>
                </>
              )}
              {e.deregisterBy && (
                <>
                  <dt>Odhlásit se lze do</dt>
                  <dd>
                    {dayMonth(e.deregisterBy.slice(0, 10))} {e.deregisterBy.slice(11)}
                  </dd>
                </>
              )}
              {e.teacher && (
                <>
                  <dt>Vypsal</dt>
                  <dd>{e.teacher.id ? <IsLink href={personHref(e.teacher.id)}>{e.teacher.name}</IsLink> : e.teacher.name}</dd>
                </>
              )}
            </>
          ) : (
            <>
              <dt>Čas</dt>
              <dd>
                {timeLabel(e)} <span class="dt-note">{durationLabel(e.end - e.start)}</span>
              </dd>
              <dt>Místnost</dt>
              <dd>
                {e.roomId ? <MapLink roomId={e.roomId} navigate={navigate}>{e.room}</MapLink> : e.room || '—'}
                {e.campus && <span class="dt-note">{e.campus}</span>}
              </dd>
              <dt>{e.teachers.length > 1 ? 'Vyučují' : 'Vyučuje'}</dt>
              <dd class="dt-people">
                {e.teachers.length
                  ? e.teachers.map((t) => <span key={t.id ?? t.name}>{t.id ? <IsLink href={personHref(t.id)}>{t.name}</IsLink> : t.name}</span>)
                  : '—'}
              </dd>
            </>
          )}
        </dl>

        <div class="dt-actions">
          {subjectId && (
            <button class="btn btn-primary" onClick={() => navigate('predmety', subjectId)}>
              Detail předmětu
            </button>
          )}
          {subjectId && (
            <a class="btn" href={syllabusHref(subjectId)} target="_blank" rel="noopener">
              Sylabus <ExternalIcon />
            </a>
          )}
          {e.kind === 'exam' && e.termId && (
            <a class="btn" href={termInfoHref(e.termId)} target="_blank" rel="noopener">
              Termín v IS <ExternalIcon />
            </a>
          )}
        </div>

        {(lessons.length > 0 || terms.length > 0) && (
          <section class="dt-sec">
            <h3>Co tě v předmětu čeká</h3>
            <ul class="dt-list">
              {[...terms.slice(0, 3), ...lessons]
                .sort((a, b) => (a.date === b.date ? a.start - b.start : a.date < b.date ? -1 : 1))
                .map((o) => (
                  <li key={eventKey(o)}>
                    <button class="dt-row" onClick={() => onOpen(o)}>
                      <span class="dt-row-date">
                        {weekdayShort(o.date)} {fromKey(o.date).getDate()}. {fromKey(o.date).getMonth() + 1}.
                      </span>
                      <span class="dt-row-time">{timeLabel(o)}</span>
                      <span class={`dt-row-kind kind--${o.kind}`}>{kindLabel(o)}</span>
                      <span class="dt-row-room">{o.room}</span>
                    </button>
                  </li>
                ))}
            </ul>
          </section>
        )}

        {subjectId && <Materials uid={uid} subjectId={subjectId} />}
      </div>
    </div>
  );
}

function IsLink({ href, children }: { href: string; children: ComponentChildren }) {
  return (
    <a href={href} target="_blank" rel="noopener" class="dt-link">
      {children}
    </a>
  );
}

/** The room on the campus map (#mapa:<roomId>); the map's room card links on to the room in IS. */
function MapLink({ roomId, navigate, children }: { roomId: string; navigate: ViewProps['navigate']; children: ComponentChildren }) {
  return (
    <a
      href={`#mapa:${roomId}`}
      class="dt-link"
      title="Ukázat na mapě"
      onClick={(ev) => {
        ev.preventDefault();
        navigate('mapa', roomId);
      }}
    >
      {children}
    </a>
  );
}

function Materials({ uid, subjectId }: { uid: string; subjectId: string }) {
  const notebook = useNotebook(uid);
  const folderHref = notebook.data?.find((s) => s.id === subjectId)?.folderHref;
  return (
    <section class="dt-sec">
      <h3>Materiály</h3>
      {folderHref ? (
        <FolderList uid={uid} href={folderHref} />
      ) : notebook.data ? (
        <p class="dt-muted">Předmět nemá v IS složku s materiály.</p>
      ) : notebook.error ? (
        <p class="dt-muted">Seznam materiálů se nepodařilo načíst.</p>
      ) : (
        <SkeletonRows />
      )}
    </section>
  );
}

const MIME_LABEL: Record<string, string> = { pdf: 'PDF', pptx: 'PPTX', ppt: 'PPT', docx: 'DOCX', doc: 'DOC', xlsx: 'XLSX', xls: 'XLS', zip: 'ZIP', txt: 'TXT' };
// The side panel lists the newest few; the folder in IS has the rest.
const FILES_SHOWN = 10;

function FolderList({ uid, href }: { uid: string; href: string }) {
  const folder = useFolder(uid, href);
  const f = folder.data;
  if (!f) return folder.error ? <p class="dt-muted">Složku se nepodařilo načíst.</p> : <SkeletonRows />;
  const files = [...f.files].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')).slice(0, FILES_SHOWN);
  return (
    <>
      {!files.length && !f.subfolders.length && <p class="dt-muted">Složka je zatím prázdná.</p>}
      {files.length > 0 && (
        <ul class="dt-files">
          {files.map((d, i) => (
            <li key={i}>
              <a class="dt-file" href={d.href ?? href} target="_blank" rel="noopener">
                <span class={`mime mime--${d.type ?? 'x'}`}>{MIME_LABEL[d.type ?? ''] ?? (d.type ? d.type.toUpperCase().slice(0, 4) : 'SOUBOR')}</span>
                <span class="dt-file-name">{d.name}</span>
                <span class="dt-file-meta">
                  {d.date && `${fromKey(d.date).getDate()}. ${fromKey(d.date).getMonth() + 1}. ${fromKey(d.date).getFullYear()}`}
                  {d.author && ` · ${d.author}`}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {f.subfolders.length > 0 && (
        <ul class="dt-folders">
          {f.subfolders.map((s) => (
            <li key={s.id}>
              <a href={folderHref(s.id)} target="_blank" rel="noopener">
                <FolderIcon /> {s.name}
              </a>
            </li>
          ))}
        </ul>
      )}
      <a class="dt-more" href={href} target="_blank" rel="noopener">
        {f.total !== undefined && f.total > files.length ? `Všech ${f.total} dokumentů v IS` : 'Otevřít složku v IS'} <ExternalIcon />
      </a>
    </>
  );
}

function SkeletonRows() {
  return (
    <div class="dt-skel" aria-busy="true">
      <div class="sk" />
      <div class="sk" />
      <div class="sk" />
    </div>
  );
}
