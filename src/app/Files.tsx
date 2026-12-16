// The files of a subject's IS folder, shared by the Rozvrh lesson panel and the Předměty detail: every
// fetched file newest first, its subfolders as collapsible groups, download and PDF preview per file,
// and several files downloaded at once.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  fileDate,
  filesWord,
  fileUrl,
  folderCount,
  folderName,
  incomplete,
  lessonLabel,
  newestFirst,
  openGroups,
  recordUrl,
  subfolderHref,
  useFolder,
  type Folder,
  type FolderFile,
} from '../lib/folder';
import { fetchIsBlob } from '../lib/is';

type Props = { uid: string; href: string; heading: 'h2' | 'h3'; /** The subject's code, dropped from subfolder names. */ code?: string };

/** The checked download URLs of a folder's files, skipping records without a file. */
const downloadable = (f: Folder | undefined) => (f?.files ?? []).flatMap((x) => (x.href && urlOf(x).url ? [x.href] : []));

export function FolderFiles({ uid, href, heading: H, code }: Props) {
  const root = useFolder(uid, href);
  const [subs, setSubs] = useState<Record<string, Folder | Error>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [override, setOverride] = useState<Record<string, boolean>>({});
  const f = root.data;
  const loaded = (f?.subfolders ?? []).flatMap((s) => (subs[s.id] && !(subs[s.id] instanceof Error) ? [{ id: s.id, folder: subs[s.id] as Folder }] : []));
  const selectable = [f, ...loaded.map((s) => s.folder)].flatMap(downloadable);
  const multi = selectable.length > 1;
  const chosen = selected.filter((h) => selectable.includes(h));
  // Groups open themselves only once every subfolder has answered, so they do not jump while loading.
  const auto = f && f.subfolders.every((s) => subs[s.id]) ? openGroups(f, loaded) : new Set<string>();
  const isOpen = (id: string) => override[id] ?? auto.has(id);

  /** Selects `next`; a group holding selected files opens, so nothing is selected out of sight. */
  const select = (next: string[]) => {
    setSelected(next);
    const opened = loaded.filter((s) => downloadable(s.folder).some((h) => next.includes(h))).map((s) => [s.id, true]);
    if (opened.length) setOverride((o) => ({ ...o, ...Object.fromEntries(opened) }));
  };
  const sel: Selection | undefined = multi
    ? { chosen, toggle: (hrefs, on) => select(on ? [...new Set([...chosen, ...hrefs])] : chosen.filter((h) => !hrefs.includes(h))) }
    : undefined;
  const onSettle = (id: string, r: Folder | Error) => setSubs((s) => (s[id] === r ? s : { ...s, [id]: r }));

  return (
    <div class="fl">
      <div class="fl-top">
        <H class="fl-head">
          Soubory
          {f && <span class="fl-count">{folderCount([f, ...loaded.map((s) => s.folder)])}</span>}
        </H>
        <a class="fl-is" href={href} target="_blank" rel="noopener">
          Otevřít v IS <ExternalIcon />
        </a>
      </div>
      {!f ? (
        root.error ? (
          <p class="fl-err">Složku se nepodařilo načíst ({root.error.message}).</p>
        ) : (
          <Skeleton />
        )
      ) : (
        <>
          {!f.files.length && !f.subfolders.length && <p class="fl-muted">Složka je zatím prázdná.</p>}
          {multi && <Toolbar all={selectable} chosen={chosen} select={select} />}
          <FileList folder={f} href={href} sel={sel} />
          {f.subfolders.map((s) => (
            <Subfolder
              key={s.id}
              uid={uid}
              id={s.id}
              name={folderName(s.name, code)}
              open={isOpen(s.id)}
              setOpen={(on) => setOverride((o) => ({ ...o, [s.id]: on }))}
              onSettle={onSettle}
              sel={sel}
            />
          ))}
        </>
      )}
    </div>
  );
}

/** Absent when there is nothing to choose between (at most one downloadable file). */
type Selection = { chosen: string[]; toggle: (hrefs: string[], on: boolean) => void };

/** A checkbox that also shows "some selected". */
function TriCheck({ on, mixed, onChange, label }: { on: boolean; mixed: boolean; onChange: () => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  });
  return <input ref={ref} type="checkbox" class="fl-check" checked={on} onChange={onChange} aria-label={label} />;
}

/** Only one level of subfolders is fetched: each one costs up to six IS requests, and the subject folders
 * seen in IS nest one level (Přednášky, Cvičení). Deeper folders are linked to IS, never dropped. */
function Subfolder(p: {
  uid: string;
  id: string;
  name: { name: string; tag?: string };
  open: boolean;
  setOpen: (on: boolean) => void;
  onSettle: (id: string, r: Folder | Error) => void;
  sel: Selection | undefined;
}) {
  const href = subfolderHref(p.id);
  const sub = useFolder(p.uid, href);
  const f = sub.data;
  const failed = !f ? sub.error : undefined;
  useEffect(() => {
    if (f) p.onSettle(p.id, f);
    else if (failed) p.onSettle(p.id, failed);
  }, [f, failed]);
  const mine = downloadable(f);
  const some = p.sel ? mine.filter((h) => p.sel!.chosen.includes(h)).length : 0;
  const bodyId = `fl-sub-${p.id}`;

  return (
    <div class="fl-group" data-open={p.open ? '' : undefined}>
      <div class="fl-group-head">
        <label class="fl-pick">
          {p.sel && !mine.length && <span class="fl-check-gap" />}
          {p.sel && mine.length > 0 && (
            <TriCheck
              on={some === mine.length}
              mixed={some > 0 && some < mine.length}
              onChange={() => p.sel!.toggle(mine, some < mine.length)}
              label={`Vybrat vše ve složce ${p.name.name}`}
            />
          )}
        </label>
        <button type="button" class="fl-group-toggle" aria-expanded={p.open} aria-controls={bodyId} onClick={() => p.setOpen(!p.open)}>
          <ChevronIcon />
          <FolderIcon />
          <span class="fl-group-name">{p.name.name}</span>
          {p.name.tag && <span class="fl-group-tag">{p.name.tag}</span>}
        </button>
        <span class="fl-group-count">{f ? folderCount([f]) : failed ? 'chyba' : '…'}</span>
      </div>
      {p.open && (
        <div id={bodyId}>
          {f ? (
            <>
              {!f.files.length && !f.subfolders.length && <p class="fl-muted">Podsložka je prázdná.</p>}
              <FileList folder={f} href={href} sel={p.sel} />
              {f.subfolders.length > 0 && (
                <ul class="fl-deeper">
                  {f.subfolders.map((d) => (
                    <li key={d.id}>
                      <a href={subfolderHref(d.id)} target="_blank" rel="noopener">
                        <FolderIcon /> {d.name} <ExternalIcon />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : failed ? (
            <p class="fl-err">
              Podsložku se nepodařilo načíst ({failed.message}).{' '}
              <a href={href} target="_blank" rel="noopener">
                Otevřít v IS
              </a>
            </p>
          ) : (
            <Skeleton />
          )}
        </div>
      )}
    </div>
  );
}

function FileList({ folder, href, sel }: { folder: Folder; href: string; sel: Selection | undefined }) {
  const cut = incomplete(folder);
  return (
    <>
      {folder.files.length > 0 && (
        <ul class="fl-list">
          {newestFirst(folder.files).map((file, i) => (
            <FileRow key={file.href ?? file.view ?? i} file={file} folderHref={href} sel={sel} />
          ))}
        </ul>
      )}
      {cut && (
        <p class="fl-muted fl-capped">
          {cut.total === undefined ? `Zobrazeno prvních ${cut.shown}, další jsou jen v IS.` : `Zobrazeno ${cut.shown} z ${cut.total}.`}{' '}
          <a href={href} target="_blank" rel="noopener">
            Zbylé v IS <ExternalIcon />
          </a>
        </p>
      )}
    </>
  );
}

/** The checked download URL of a file, or why the file offers none. */
function urlOf(file: FolderFile): { url?: URL; problem?: string } {
  if (!file.href) return {};
  try {
    return { url: fileUrl(file.href) };
  } catch (e) {
    return { problem: `Odkaz ke stažení neprošel kontrolou bezpečnosti (${(e as Error).message}), rozšíření ho nenabízí.` };
  }
}

/** The IS page of a record without a file, or why its link is refused. */
function recordOf(file: FolderFile): { url?: URL; problem?: string } {
  if (file.href || !file.view) return {};
  try {
    return { url: recordUrl(file.view) };
  } catch (e) {
    return { problem: `Odkaz na záznam neprošel kontrolou bezpečnosti (${(e as Error).message}).` };
  }
}

const TYPE_LABEL: Record<string, string> = { pdf: 'PDF', pptx: 'PPTX', ppt: 'PPT', docx: 'DOCX', doc: 'DOC', xlsx: 'XLSX', xls: 'XLS', zip: 'ZIP', txt: 'TXT' };
const czDate = (iso: string) => iso.split('-').reverse().map(Number).join('. ');

function FileRow({ file, folderHref, sel }: { file: FolderFile; folderHref: string; sel: Selection | undefined }) {
  const [problem, setProblem] = useState<string>();
  const [opening, setOpening] = useState(false);
  const download = urlOf(file);
  const record = recordOf(file);
  const url = download.url;
  const pdf = file.type === 'pdf';
  const when = fileDate(file);
  const lesson = lessonLabel(file.comment);
  const checked = !!url && !!sel?.chosen.includes(file.href!);

  const preview = async (u: URL) => {
    if (opening) return;
    // Opened right in the click, so the popup blocker counts it as the user's; filled once the file is here.
    const tab = window.open('', '_blank');
    if (!tab) return setProblem('Prohlížeč zablokoval otevření nové karty.');
    setProblem(undefined);
    setOpening(true);
    try {
      // IS serves files as attachments; a blob typed as PDF opens in the browser's PDF viewer instead.
      const blob = await fetchIsBlob(u.pathname + u.search);
      const obj = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
      // Never revoked on a timer: the tab would lose the PDF on reload. The URL dies with this IS page.
      tab.location.href = obj;
    } catch (e) {
      tab.close();
      setProblem(`Náhled se nepodařilo otevřít (${(e as Error).message}).`);
    } finally {
      setOpening(false);
    }
  };
  const label = !file.href ? 'ZÁZNAM' : (TYPE_LABEL[file.type ?? ''] ?? (file.type ? file.type.toUpperCase().slice(0, 4) : '—'));
  const chip = (
    <span class="fl-type" data-t={file.href ? (file.type ?? '') : 'record'} aria-hidden="true">
      {label}
    </span>
  );

  return (
    <li class="fl-row" data-checked={checked ? '' : undefined} data-inert={!url && !record.url ? '' : undefined}>
      {url && sel ? (
        <label class="fl-pick">
          <input type="checkbox" class="fl-check" checked={checked} onChange={() => sel.toggle([file.href!], !checked)} aria-label={`Vybrat: ${file.name}`} />
          {chip}
        </label>
      ) : (
        <span class="fl-pick">
          {sel && <span class="fl-check-gap" />}
          {chip}
        </span>
      )}
      <div class="fl-main">
        {url ? (
          <a
            class="fl-name"
            href={url.href}
            download=""
            onClick={
              pdf
                ? (ev) => {
                    ev.preventDefault();
                    preview(url);
                  }
                : undefined
            }
          >
            {file.name}
          </a>
        ) : record.url ? (
          <a class="fl-name" href={record.url.href} target="_blank" rel="noopener" title="Záznam bez souboru ke stažení, otevře se v IS">
            {file.name}
          </a>
        ) : (
          <span class="fl-name">{file.name}</span>
        )}
        <span class="fl-meta">
          {lesson && <span class="fl-lesson">{lesson.label}</span>}
          {lesson && (when || file.author) && ' · '}
          {when && czDate(when)}
          {when && file.author && ' · '}
          {file.author}
          <span class="fl-sr"> ({label})</span>
        </span>
        {file.comment && !lesson && (
          <span class="fl-comment" title={file.comment}>
            {file.comment}
          </span>
        )}
        {(problem ?? download.problem ?? record.problem) && <span class="fl-err">{problem ?? download.problem ?? record.problem}</span>}
      </div>
      <div class="fl-acts">
        {url && pdf && (
          <button type="button" class="fl-act" tabIndex={-1} onClick={() => preview(url)} disabled={opening} title="Náhled" aria-label={`Náhled: ${file.name}`}>
            {opening ? <SpinnerIcon /> : <EyeIcon />}
          </button>
        )}
        {url && (
          <a class="fl-act" href={url.href} download="" title="Stáhnout" aria-label={`Stáhnout: ${file.name}`}>
            <DownloadIcon />
          </a>
        )}
        {record.url && (
          <a class="fl-act" href={record.url.href} target="_blank" rel="noopener" tabIndex={-1} title="Otevřít v IS" aria-label={`Otevřít v IS: ${file.name}`}>
            <ExternalIcon size={16} />
          </a>
        )}
        {!url && !record.url && !file.href && (
          <a class="fl-act" href={folderHref} target="_blank" rel="noopener" title="Otevřít složku v IS" aria-label={`Otevřít složku v IS: ${file.name}`}>
            <ExternalIcon size={16} />
          </a>
        )}
      </div>
    </li>
  );
}

// Pause between the downloads of one batch; Chromium can drop downloads started in the same instant.
const DOWNLOAD_GAP_MS = 600;

function Toolbar({ all, chosen, select }: { all: string[]; chosen: string[]; select: (s: string[]) => void }) {
  const [status, setStatus] = useState<{ done: number; total: number; finished: boolean }>();
  const allOn = chosen.length === all.length;

  const download = async () => {
    const hrefs = [...chosen];
    setStatus({ done: 0, total: hrefs.length, finished: false });
    for (const [i, h] of hrefs.entries()) {
      if (i) await new Promise((r) => setTimeout(r, DOWNLOAD_GAP_MS));
      const a = document.createElement('a');
      a.href = fileUrl(h).href;
      a.download = '';
      a.click();
      setStatus({ done: i + 1, total: hrefs.length, finished: i === hrefs.length - 1 });
    }
  };
  const running = !!status && !status.finished;

  return (
    <div class="fl-bar">
      <label class="fl-all">
        <TriCheck on={allOn} mixed={chosen.length > 0 && !allOn} onChange={() => select(allOn ? [] : all)} />
        Vybrat vše
      </label>
      <button type="button" class={`btn btn-sm fl-dl${chosen.length ? ' btn-primary' : ''}`} disabled={!chosen.length || running} onClick={download}>
        <DownloadIcon /> {chosen.length ? `Stáhnout vybrané (${chosen.length})` : 'Stáhnout vybrané'}
      </button>
      {/* Always in the DOM, so screen readers announce the text when it changes. */}
      <p class="fl-note" role="status">
        {status &&
          status.total > 1 &&
          `${status.finished ? `Odesláno ke stažení: ${filesWord(status.total)}.` : `Stahuji ${status.done} z ${status.total}…`} Prohlížeč se může zeptat, jestli stránka smí stahovat více souborů: zvol Povolit. Když to zablokuješ, stáhne se jen první soubor a stránka to nepozná; povolit to jde ikonou stahování v adresním řádku.`}
      </p>
    </div>
  );
}

function Skeleton() {
  return (
    <div class="fl-skel" aria-busy="true">
      <div />
      <div />
      <div />
    </div>
  );
}

const Svg = ({ children, size = 16 }: { children: ComponentChildren; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const DownloadIcon = () => (
  <Svg>
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </Svg>
);
const EyeIcon = () => (
  <Svg>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.8" />
  </Svg>
);
const SpinnerIcon = () => (
  <Svg>
    <path class="fl-spin" d="M21 12a9 9 0 1 1-9-9" />
  </Svg>
);
const FolderIcon = () => (
  <Svg>
    <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" />
  </Svg>
);
const ChevronIcon = () => (
  <Svg size={14}>
    <path class="fl-chev" d="M9 6l6 6-6 6" />
  </Svg>
);
const ExternalIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </Svg>
);
