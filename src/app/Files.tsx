// The files of a subject's IS folder, shared by the Rozvrh lesson panel and the Předměty detail: every
// fetched file newest first, its subfolders as collapsible groups, download and in-page preview per file,
// and all or the selected files as one ZIP.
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
  limited,
  newestFirst,
  openGroups,
  recordUrl,
  subfolderHref,
  useFolder,
  type Folder,
  type FolderFile,
} from '../lib/folder';
import { fetchIsBlob } from '../lib/is';
import { archiveGaps, archiveGroups, archivePlan, ArchiveCancelled, buildZip, collect, zipName, type Collected, type Sub } from '../lib/archive';

/** `code`: the subject's code, dropped from subfolder names and naming the ZIP. */
type Props = { uid: string; href: string; heading: 'h2' | 'h3'; code: string };

/** Files the browser shows itself, with the type their blob must carry to be shown and not downloaded. */
const PREVIEW_TYPE: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};
const previewable = (f: FolderFile) => !!urlOf(f).url && !!PREVIEW_TYPE[f.type ?? ''];

/** One file of the IS folder, through the URL check and the shared three-request limit. A URL that fails
 * the check rejects like any other failure (async), so callers report it per file. */
async function fetchFile(href: string, signal: AbortSignal): Promise<Blob> {
  const url = fileUrl(href);
  return limited(() => fetchIsBlob(url.pathname + url.search, signal));
}
const fetchBytes = async (href: string, signal: AbortSignal) => new Uint8Array(await (await fetchFile(href, signal)).arrayBuffer());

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
  const [preview, setPreview] = useState<{ list: FolderFile[]; index: number }>();
  const onPreview = (file: FolderFile, files: FolderFile[]) => {
    const list = newestFirst(files).filter(previewable);
    setPreview({ list, index: list.indexOf(file) });
  };

  // What "Stáhnout vše" packs, and what it cannot (listed to the user before anything is saved).
  const archiveSubs: Sub[] = (f?.subfolders ?? []).map((s) => ({ name: folderName(s.name, code).name, folder: subs[s.id] }));
  const groups = f ? archiveGroups(f, archiveSubs) : [];
  const gaps = f ? archiveGaps(f, archiveSubs) : [];
  const pending = !!f && f.subfolders.some((s) => !subs[s.id]);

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
          {multi && (
            <Toolbar
              all={selectable}
              chosen={chosen}
              select={select}
              code={code}
              groups={groups}
              gaps={gaps}
              pending={pending}
            />
          )}
          <FileList folder={f} href={href} sel={sel} onPreview={onPreview} />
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
              onPreview={onPreview}
            />
          ))}
        </>
      )}
      {preview && preview.index >= 0 && (
        <Preview list={preview.list} index={preview.index} onIndex={(index) => setPreview({ ...preview, index })} onClose={() => setPreview(undefined)} />
      )}
    </div>
  );
}

/** Absent when there is nothing to choose between (at most one downloadable file). */
type Selection = { chosen: string[]; toggle: (hrefs: string[], on: boolean) => void };
/** Opens the in-page preview on `file`, stepping through the previewable files of `files` (its folder). */
type OnPreview = (file: FolderFile, files: FolderFile[]) => void;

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
  onPreview: OnPreview;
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
              <FileList folder={f} href={href} sel={p.sel} onPreview={p.onPreview} />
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

function FileList({ folder, href, sel, onPreview }: { folder: Folder; href: string; sel: Selection | undefined; onPreview: OnPreview }) {
  const cut = incomplete(folder);
  return (
    <>
      {folder.files.length > 0 && (
        <ul class="fl-list">
          {newestFirst(folder.files).map((file, i) => (
            <FileRow key={file.href ?? file.view ?? i} file={file} folderHref={href} sel={sel} onPreview={() => onPreview(file, folder.files)} />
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

function FileRow({ file, folderHref, sel, onPreview }: { file: FolderFile; folderHref: string; sel: Selection | undefined; onPreview: () => void }) {
  const download = urlOf(file);
  const record = recordOf(file);
  const url = download.url;
  const canPreview = !!url && previewable(file);
  const when = fileDate(file);
  const lesson = lessonLabel(file.comment);
  const checked = !!url && !!sel?.chosen.includes(file.href!);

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
              canPreview
                ? (ev) => {
                    ev.preventDefault();
                    onPreview();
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
        {file.attachmentOf ? (
          // Date, author and comment are its document's, shown on the row just above.
          <span class="fl-meta">
            Příloha k „{file.attachmentOf}“<span class="fl-sr"> ({label})</span>
          </span>
        ) : (
          <span class="fl-meta">
            {lesson && <span class="fl-lesson">{lesson.label}</span>}
            {lesson && (when || file.author) && ' · '}
            {when && czDate(when)}
            {when && file.author && ' · '}
            {file.author}
            <span class="fl-sr"> ({label})</span>
          </span>
        )}
        {file.comment && !lesson && !file.attachmentOf && (
          <span class="fl-comment" title={file.comment}>
            {file.comment}
          </span>
        )}
        {(download.problem ?? record.problem) && <span class="fl-err">{download.problem ?? record.problem}</span>}
      </div>
      <div class="fl-acts">
        {canPreview && (
          <button type="button" class="fl-act" tabIndex={-1} onClick={onPreview} title="Náhled" aria-label={`Náhled: ${file.name}`}>
            <EyeIcon />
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

/** Starts the browser download of `url` under `name` (a same-origin IS link or a blob of ours). */
function save(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
}

type Job =
  | { step: 'run'; done: number; total: number; ctrl: AbortController }
  | { step: 'ask'; zip: string; ok: Collected['ok']; failed: { name: string; reason: string }[] }
  | { step: 'end'; text: string; bad?: boolean };

/**
 * More than one file goes out as one ZIP. When anything cannot be included (a file that failed, a subfolder
 * that did not load or is only linked to IS, a folder cut at MAX_PAGES), nothing is saved until the user has
 * seen the list and chosen to save the rest without it. Closing the panel cancels a running download.
 */
function Toolbar(p: {
  all: string[];
  chosen: string[];
  select: (s: string[]) => void;
  code: string;
  groups: { dir: string | null; files: FolderFile[] }[];
  gaps: { name: string; reason: string }[];
  pending: boolean;
}) {
  const [job, setJob] = useState<Job>();
  const ctrl = useRef<AbortController | undefined>(undefined);
  const startedBy = useRef<HTMLButtonElement | null>(null);
  const askFirst = useRef<HTMLButtonElement>(null);
  const allOn = p.chosen.length === p.all.length;
  const running = job?.step === 'run';
  useEffect(() => () => ctrl.current?.abort(), []);
  // The button that had focus disappears with each step, so focus moves to where the user acts next.
  useEffect(() => {
    if (job?.step === 'ask') askFirst.current?.focus();
    else if (job?.step === 'end') startedBy.current?.focus();
  }, [job?.step]);

  const saveZip = (zip: string, ok: Collected['ok']) => {
    try {
      const url = URL.createObjectURL(new Blob([buildZip(ok)], { type: 'application/zip' }));
      save(url, zip);
      // The download has its own copy long before this; the URL only holds memory.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setJob({ step: 'end', text: `Hotovo: ${zip} (${filesWord(ok.length)}).` });
    } catch (e) {
      setJob({ step: 'end', text: `ZIP se nepodařilo vytvořit (${(e as Error).message}).`, bad: true });
    }
  };

  const start = async (kind: 'all' | 'selected', button: HTMLButtonElement) => {
    startedBy.current = button;
    const groups = kind === 'all' ? p.groups : p.groups.map((g) => ({ ...g, files: g.files.filter((f) => f.href && p.chosen.includes(f.href)) }));
    const items = archivePlan(groups);
    const gaps = kind === 'all' ? p.gaps : [];
    const run = (ctrl.current = new AbortController());
    try {
      if (items.length === 1 && !gaps.length) {
        save(fileUrl(items[0].href).href, '');
        return setJob(undefined);
      }
      setJob({ step: 'run', done: 0, total: items.length, ctrl: run });
      const r = await collect(items, fetchBytes, (done, total) => setJob({ step: 'run', done, total, ctrl: run }), run.signal);
      const failed = [...gaps, ...r.failed.map((x) => ({ name: x.name, reason: x.reason }))];
      if (failed.length) setJob({ step: 'ask', zip: zipName(p.code, kind), ok: r.ok, failed });
      else saveZip(zipName(p.code, kind), r.ok);
    } catch (e) {
      setJob(e instanceof ArchiveCancelled ? { step: 'end', text: 'Stahování zrušeno, nic se neuložilo.' } : { step: 'end', text: `Stahování selhalo (${(e as Error).message}).`, bad: true });
    }
  };

  // Read out once per step, not on every finished file; the buttons stay outside the live region.
  const say =
    job?.step === 'run'
      ? `Stahuji ${filesWord(job.total)} do ZIPu.`
      : job?.step === 'ask'
        ? `Do ZIPu nepůjde ${job.failed.length} z položek, vyber, co dál.`
        : (job?.text ?? '');

  return (
    <div class="fl-bar">
      <label class="fl-all">
        <TriCheck on={allOn} mixed={p.chosen.length > 0 && !allOn} onChange={() => p.select(allOn ? [] : p.all)} />
        Vybrat vše
      </label>
      <div class="fl-bar-acts">
        <button type="button" class="btn btn-sm fl-dl" disabled={!p.chosen.length || running} onClick={(ev) => start('selected', ev.currentTarget)}>
          <DownloadIcon /> {p.chosen.length ? `Stáhnout vybrané (${p.chosen.length})` : 'Stáhnout vybrané'}
        </button>
        <button
          type="button"
          class="btn btn-sm btn-primary fl-dl"
          disabled={running || p.pending}
          aria-label={p.pending ? 'Stáhnout vše, čekám na podsložky' : undefined}
          onClick={(ev) => start('all', ev.currentTarget)}
        >
          {p.pending ? <SpinnerIcon /> : <DownloadIcon />} Stáhnout vše
        </button>
      </div>
      <p class="fl-sr" role="status">
        {say}
      </p>
      {job && (
        <div class="fl-job">
          {job.step === 'run' && (
            <div class="fl-job-row">
              <span>
                Stahuji {job.done} z {job.total}…
              </span>
              <progress max={job.total} value={job.done} aria-label="Průběh stahování" />
              <button type="button" class="btn btn-sm" onClick={() => job.ctrl.abort()}>
                Zrušit
              </button>
            </div>
          )}
          {job.step === 'ask' && (
            <div class="fl-job-ask">
              <p>
                <b>Do ZIPu nepůjde:</b>
              </p>
              <ul>
                {job.failed.map((x, i) => (
                  <li key={i}>
                    {x.name}: {x.reason}
                  </li>
                ))}
              </ul>
              <div class="fl-job-row">
                {job.ok.length > 0 && (
                  <button type="button" class="btn btn-sm btn-primary" ref={askFirst} onClick={() => saveZip(job.zip, job.ok)}>
                    Stáhnout zbytek bez nich ({filesWord(job.ok.length)})
                  </button>
                )}
                <button
                  type="button"
                  class="btn btn-sm"
                  ref={job.ok.length ? undefined : askFirst}
                  onClick={() => setJob({ step: 'end', text: 'Nic se neuložilo.' })}
                >
                  Zrušit
                </button>
              </div>
            </div>
          )}
          {job.step === 'end' && <p class={job.bad ? 'fl-err' : 'fl-muted'}>{job.text}</p>}
        </div>
      )}
    </div>
  );
}

/** In-page preview of a PDF or an image, stepping through the previewable files of one folder. */
function Preview({ list, index, onIndex, onClose }: { list: FolderFile[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const file = list[index];
  const [shown, setShown] = useState<{ url: string; file: FolderFile } | { error: string; file: FolderFile }>();
  const box = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const go = (d: number) => index + d >= 0 && index + d < list.length && onIndex(index + d);

  useEffect(() => {
    const ctrl = new AbortController();
    let url: string | undefined;
    fetchFile(file.href!, ctrl.signal).then(
      (blob) => {
        if (ctrl.signal.aborted) return;
        // Typed by us, so the browser shows a PDF or an image and never runs anything IS sent.
        url = URL.createObjectURL(new Blob([blob], { type: PREVIEW_TYPE[file.type!] }));
        setShown({ url, file });
      },
      (e: Error) => !ctrl.signal.aborted && setShown({ error: e.message, file }),
    );
    return () => {
      ctrl.abort();
      if (url) URL.revokeObjectURL(url);
      // Going back to a file shown before must not show its revoked URL until the new one arrives.
      setShown(undefined);
    };
  }, [file]);

  // A modal <dialog> sits in the top layer: no `container-type` or transform of the host can trap it, and
  // everything behind it is inert, so focus stays inside.
  useEffect(() => {
    const root = box.current?.getRootNode() as ShadowRoot | Document | undefined;
    const before = root?.activeElement as HTMLElement | null;
    box.current?.showModal();
    closeRef.current?.focus();
    return () => before?.focus?.();
  }, []);

  useEffect(() => {
    // Capture on window, ahead of the drawer's own Escape handler, so Escape closes only the preview.
    const onKey = (k: KeyboardEvent) => {
      if (k.key === 'Escape') onClose();
      else if (k.key === 'ArrowLeft') go(-1);
      else if (k.key === 'ArrowRight') go(1);
      else return;
      k.preventDefault();
      k.stopPropagation();
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, [index, list]);

  const ready = shown?.file === file ? shown : undefined;
  return (
    // onClose: the browser can close the dialog itself (Escape inside the PDF viewer, the Android back gesture).
    <dialog class="fl-pv" aria-label={`Náhled: ${file.name}`} ref={box} onClose={onClose} onClick={(ev) => ev.target === box.current && onClose()}>
      <div class="fl-pv-box">
        <div class="fl-pv-head">
          <span class="fl-type" data-t={file.type ?? ''} aria-hidden="true">
            {TYPE_LABEL[file.type ?? ''] ?? file.type?.toUpperCase()}
          </span>
          <span class="fl-pv-name" title={file.name}>
            {file.name}
          </span>
          {list.length > 1 && (
            <span class="fl-pv-nav">
              <button type="button" class="fl-act" onClick={() => go(-1)} disabled={index === 0} title="Předchozí (←)" aria-label="Předchozí soubor">
                <ChevronIcon left />
              </button>
              <span class="fl-pv-count">
                {index + 1} / {list.length}
              </span>
              <button type="button" class="fl-act" onClick={() => go(1)} disabled={index === list.length - 1} title="Další (→)" aria-label="Další soubor">
                <ChevronIcon />
              </button>
            </span>
          )}
          <a class="btn btn-sm" href={fileUrl(file.href!).href} download="">
            <DownloadIcon /> Stáhnout
          </a>
          <button type="button" class="fl-act fl-pv-close" ref={closeRef} onClick={onClose} title="Zavřít (Esc)" aria-label="Zavřít náhled">
            <CloseIcon />
          </button>
        </div>
        <div class="fl-pv-body">
          {!ready ? (
            <div class="fl-pv-msg">
              <SpinnerIcon /> Načítám…
            </div>
          ) : 'error' in ready ? (
            <div class="fl-pv-msg fl-err">Náhled se nepodařilo načíst ({ready.error}).</div>
          ) : file.type === 'pdf' ? (
            <iframe src={ready.url} title={file.name} />
          ) : (
            <img src={ready.url} alt={file.name} />
          )}
        </div>
      </div>
    </dialog>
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
const ChevronIcon = ({ left }: { left?: boolean }) => (
  <Svg size={14}>
    <path class="fl-chev" d={left ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
  </Svg>
);
const CloseIcon = () => (
  <Svg size={18}>
    <path d="M18 6L6 18M6 6l12 12" />
  </Svg>
);
const ExternalIcon = ({ size = 13 }: { size?: number }) => (
  <Svg size={size}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </Svg>
);
