// The files of a subject's IS folder, shared by the Rozvrh lesson panel and the Předměty detail: every
// fetched file newest first, its subfolders as collapsible groups, download and PDF preview per file,
// and several files downloaded at once.
import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { fileDate, filesWord, fileUrl, folderCount, newestFirst, incomplete, subfolderHref, useFolder, type Folder, type FolderFile } from '../lib/folder';
import { fetchIsBlob } from '../lib/is';

type Props = { uid: string; href: string; heading: 'h2' | 'h3' };

export function FolderFiles({ uid, href, heading: H }: Props) {
  const root = useFolder(uid, href);
  const [subs, setSubs] = useState<Record<string, Folder>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const f = root.data;
  const loadedSubs = f ? f.subfolders.flatMap((s) => subs[s.id] ?? []) : [];
  const selectable = [f, ...loadedSubs].flatMap((x) => x?.files ?? []).flatMap((x) => (urlOf(x).url ? [x.href!] : []));
  const multi = selectable.length > 1;
  const toggle = (h: string) => setSelected((s) => (s.includes(h) ? s.filter((x) => x !== h) : [...s, h]));
  const onLoad = (id: string, sub: Folder) => setSubs((s) => (s[id] === sub ? s : { ...s, [id]: sub }));

  return (
    <div class="fl">
      <div class="fl-top">
        <H class="fl-head">
          Soubory
          {f && <span class="fl-count">{folderCount([f, ...loadedSubs])}</span>}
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
          {multi && <Toolbar all={selectable} selected={selected.filter((h) => selectable.includes(h))} setSelected={setSelected} />}
          <FileList folder={f} href={href} selected={selected} toggle={multi ? toggle : undefined} />
          {f.subfolders.map((s) => (
            <Subfolder key={s.id} uid={uid} id={s.id} name={s.name} open={!f.files.length} selected={selected} toggle={multi ? toggle : undefined} onLoad={onLoad} />
          ))}
        </>
      )}
    </div>
  );
}

/** No `toggle` when there is nothing to choose between (a single downloadable file). */
type Selection = { selected: string[]; toggle?: (href: string) => void };

/** Only one level of subfolders is fetched: each one costs up to six IS requests, and the subject folders
 * seen in IS nest one level (Přednášky, Cvičení). Deeper folders are linked to IS, never dropped. */
function Subfolder({ uid, id, name, open, onLoad, ...sel }: Selection & { uid: string; id: string; name: string; open: boolean; onLoad: (id: string, f: Folder) => void }) {
  const href = subfolderHref(id);
  const sub = useFolder(uid, href);
  useEffect(() => {
    if (sub.data) onLoad(id, sub.data);
  }, [sub.data]);
  const f = sub.data;
  return (
    <details class="fl-group" open={open}>
      <summary>
        <ChevronIcon />
        <FolderIcon />
        <span class="fl-group-name">{name}</span>
        <span class="fl-group-count">{f ? folderCount([f]) : sub.error ? 'chyba' : '…'}</span>
      </summary>
      {f ? (
        <>
          {!f.files.length && !f.subfolders.length && <p class="fl-muted">Podsložka je prázdná.</p>}
          <FileList folder={f} href={href} {...sel} />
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
      ) : sub.error ? (
        <p class="fl-err">
          Podsložku se nepodařilo načíst ({sub.error.message}).{' '}
          <a href={href} target="_blank" rel="noopener">
            Otevřít v IS
          </a>
        </p>
      ) : (
        <Skeleton />
      )}
    </details>
  );
}

function FileList({ folder, href, ...sel }: Selection & { folder: Folder; href: string }) {
  const cut = incomplete(folder);
  return (
    <>
      {folder.files.length > 0 && (
        <ul class="fl-list">
          {newestFirst(folder.files).map((file, i) => (
            <FileRow key={file.href ?? i} file={file} folderHref={href} {...sel} />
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
function urlOf(file: FolderFile): { url: URL; problem?: undefined } | { url?: undefined; problem: string } {
  // IS documents without an attachment are a text record that only IS shows (and marks as read).
  if (!file.href) return { problem: 'Jen záznam v IS, bez souboru ke stažení.' };
  try {
    return { url: fileUrl(file.href) };
  } catch (e) {
    return { problem: `Odkaz ke stažení neprošel kontrolou bezpečnosti (${(e as Error).message}), rozšíření ho nenabízí.` };
  }
}

const TYPE_LABEL: Record<string, string> = { pdf: 'PDF', pptx: 'PPTX', ppt: 'PPT', docx: 'DOCX', doc: 'DOC', xlsx: 'XLSX', xls: 'XLS', zip: 'ZIP', txt: 'TXT' };
const czDate = (iso: string) => iso.split('-').reverse().map(Number).join('. ');

function FileRow({ file, folderHref, selected, toggle }: Selection & { file: FolderFile; folderHref: string }) {
  const [problem, setProblem] = useState<string>();
  const [opening, setOpening] = useState(false);
  const { url, problem: linkProblem } = urlOf(file);
  const pdf = file.type === 'pdf';
  const when = fileDate(file);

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
  const label = TYPE_LABEL[file.type ?? ''] ?? (file.type ? file.type.toUpperCase().slice(0, 4) : '—');

  return (
    <li class="fl-row" data-checked={url && selected.includes(file.href!) ? '' : undefined}>
      {url && toggle ? (
        <input
          type="checkbox"
          class="fl-check"
          checked={selected.includes(file.href!)}
          onChange={() => toggle(file.href!)}
          aria-label={`Vybrat: ${file.name}`}
        />
      ) : (
        <span class="fl-check" />
      )}
      <span class="fl-type" data-t={file.type ?? ''} aria-hidden="true">
        {label}
      </span>
      <div class="fl-main">
        {url ? (
          <a
            class="fl-name"
            href={url.href}
            download=""
            title={pdf ? `Otevřít náhled: ${file.name}` : `Stáhnout: ${file.name}`}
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
        ) : (
          <span class="fl-name">{file.name}</span>
        )}
        <span class="fl-meta">
          {when && czDate(when)}
          {when && file.author && ' · '}
          {file.author}
          <span class="fl-sr"> ({label})</span>
        </span>
        {file.comment && <span class="fl-comment">{file.comment}</span>}
        {problem && <span class="fl-err">{problem}</span>}
        {linkProblem && (
          <span class="fl-note-row">
            {linkProblem}{' '}
            <a href={folderHref} target="_blank" rel="noopener">
              Otevřít složku v IS
            </a>
          </span>
        )}
      </div>
      {url && (
        <div class="fl-acts">
          {pdf && (
            <button type="button" class="fl-act" tabIndex={-1} onClick={() => preview(url)} disabled={opening} title="Otevřít náhled" aria-label={`Otevřít náhled: ${file.name}`}>
              {opening ? <SpinnerIcon /> : <EyeIcon />}
            </button>
          )}
          <a class="fl-act" href={url.href} download="" title="Stáhnout" aria-label={`Stáhnout: ${file.name}`}>
            <DownloadIcon />
          </a>
        </div>
      )}
    </li>
  );
}

// Pause between the downloads of one batch; Chromium can drop downloads started in the same instant.
const DOWNLOAD_GAP_MS = 600;

function Toolbar({ all, selected, setSelected }: { all: string[]; selected: string[]; setSelected: (s: string[]) => void }) {
  const [status, setStatus] = useState<{ done: number; total: number; finished: boolean }>();
  const allOn = selected.length === all.length;

  const download = async () => {
    const hrefs = [...selected];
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
        <input
          type="checkbox"
          checked={allOn}
          ref={(el) => {
            if (el) el.indeterminate = selected.length > 0 && !allOn;
          }}
          onChange={() => setSelected(allOn ? [] : all)}
        />
        Vybrat vše
      </label>
      <button type="button" class={`btn btn-sm fl-dl${selected.length ? ' btn-primary' : ''}`} disabled={!selected.length || running} onClick={download}>
        <DownloadIcon /> {selected.length ? `Stáhnout vybrané (${selected.length})` : 'Stáhnout vybrané'}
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
const ExternalIcon = () => (
  <Svg size={13}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </Svg>
);
