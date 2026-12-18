// The files of a subject's IS folder, shared by the Rozvrh lesson panel and the Předměty detail: every
// fetched file newest first, its subfolders as collapsible groups, download and in-page preview per file,
// and all or the selected files as one ZIP.
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  fileDate,
  filesWord,
  fileUrl,
  firstDocuments,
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
import { fetchIsBlob, UnsafeIsUrlError } from '../lib/is';
import { archiveGaps, archiveGroups, archivePlan, ArchiveCancelled, buildZip, collect, failReason, zipName, type ArchiveItem, type Collected, type Sub } from '../lib/archive';
import { nativeViewer } from '../lib/platform';

/** `code`: the subject's code, dropped from subfolder names and naming the ZIP. `collapsible`: the list
 * starts folded under its heading (the Předměty detail, where the files are not what most visits are for). */
type Props = { uid: string; href: string; heading: 'h2' | 'h3'; code: string; collapsible?: boolean };

/** Unfolding the files once keeps them unfolded in every subject until the tab closes. */
const OPEN_KEY = 'isplus:files-open';
function filesOpen(): boolean {
  // A per-session convenience only: without sessionStorage the list simply starts folded.
  try {
    return sessionStorage.getItem(OPEN_KEY) === '1';
  } catch {
    return false;
  }
}
function rememberFilesOpen(on: boolean) {
  try {
    if (on) sessionStorage.setItem(OPEN_KEY, '1');
    else sessionStorage.removeItem(OPEN_KEY);
  } catch {
    // Not remembered; the current list still folds and unfolds.
  }
}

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

export function FolderFiles({ uid, href, heading: H, code, collapsible }: Props) {
  const root = useFolder(uid, href);
  const [open, setOpen] = useState(() => !collapsible || filesOpen());
  const bodyId = useId();
  const [subs, setSubs] = useState<Record<string, Folder | Error>>({});
  const [selected, setSelected] = useState<string[]>([]);
  // Checkboxes only after "Vybrat": most visits open or download one file, and on a phone the always-on
  // checkbox column took a quarter of each row.
  const [picking, setPicking] = useState(false);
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
  const sel: Selection | undefined = multi && picking
    ? { chosen, toggle: (hrefs, on) => select(on ? [...new Set([...chosen, ...hrefs])] : chosen.filter((h) => !hrefs.includes(h))) }
    : undefined;
  const onSettle = (id: string, r: Folder | Error) => setSubs((s) => (s[id] === r ? s : { ...s, [id]: r }));
  const [preview, setPreview] = useState<{ list: FolderFile[]; index: number }>();

  // What "Stáhnout vše" packs, and what it cannot (listed to the user before anything is saved).
  const archiveSubs: Sub[] = (f?.subfolders ?? []).map((s) => ({ name: folderName(s.name, code).name, folder: subs[s.id] }));
  const groups = f ? archiveGroups(f, archiveSubs) : [];
  /** The preview steps through every previewable file of the panel, in panel order, across subfolders. */
  const onPreview = (file: FolderFile) => {
    const list = groups.flatMap((g) => g.files).filter(previewable);
    // By href: the row's object and the panel's list can come from two renders of the same folder.
    setPreview({ list, index: list.findIndex((x) => x.href === file.href) });
  };
  const gaps = f ? archiveGaps(f, archiveSubs) : [];
  const pending = !!f && f.subfolders.some((s) => !subs[s.id]);
  const count = f && <span class="fl-count">{folderCount([f, ...loaded.map((s) => s.folder)])}</span>;

  return (
    <div class="fl" data-open={open ? '' : undefined}>
      <div class="fl-top">
        <H class="fl-head">
          {collapsible ? (
            <button
              type="button"
              class="fl-head-toggle"
              aria-expanded={open}
              aria-controls={bodyId}
              onClick={() => {
                setOpen(!open);
                rememberFilesOpen(!open);
              }}
            >
              <ChevronIcon />
              Soubory
              {count}
            </button>
          ) : (
            <>
              Soubory
              {count}
            </>
          )}
        </H>
        <a class="fl-is" href={href} target="_blank" rel="noopener">
          Otevřít v IS <ExternalIcon />
        </a>
      </div>
      {/* Folded, the list stays mounted (hidden): the count needs the subfolders, and a selection survives. */}
      <div id={bodyId} class="fl-body" hidden={!open}>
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
                picking={picking}
                setPicking={(on) => {
                  setPicking(on);
                  if (!on) setSelected([]);
                }}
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
      </div>
      {preview && preview.index >= 0 && (
        <Preview list={preview.list} index={preview.index} onIndex={(index) => setPreview({ ...preview, index })} onClose={() => setPreview(undefined)} />
      )}
    </div>
  );
}

/** Absent when there is nothing to choose between (at most one downloadable file). */
type Selection = { chosen: string[]; toggle: (hrefs: string[], on: boolean) => void };
/** Opens the in-page preview on `file`. */
type OnPreview = (file: FolderFile) => void;

/** A checkbox that also shows "some selected". */
function TriCheck({ on, mixed, onChange, label, disabled }: { on: boolean; mixed: boolean; onChange: () => void; label?: string; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  });
  return <input ref={ref} type="checkbox" class="fl-check" checked={on} disabled={disabled} onChange={onChange} aria-label={label} />;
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

/** Documents a list shows before "Další": the newest are what a student comes for mid-semester. */
const SHOWN_FIRST = 5;

function FileList({ folder, href, sel, onPreview }: { folder: Folder; href: string; sel: Selection | undefined; onPreview: OnPreview }) {
  const cut = incomplete(folder);
  const [all, setAll] = useState(false);
  const sorted = newestFirst(folder.files);
  // While picking, every file is listed, so nothing gets selected out of sight.
  const { shown, hidden } = all || sel ? { shown: sorted, hidden: 0 } : firstDocuments(sorted, SHOWN_FIRST);
  return (
    <>
      {folder.files.length > 0 && (
        <ul class="fl-list">
          {shown.map((file, i) => (
            <FileRow key={file.href ?? file.view ?? i} file={file} folderHref={href} sel={sel} onPreview={() => onPreview(file)} />
          ))}
        </ul>
      )}
      {hidden > 0 && (
        <button type="button" class="fl-more" onClick={() => setAll(true)}>
          Další ({hidden})
        </button>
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

export function FileRow({ file, folderHref, sel, onPreview }: { file: FolderFile; folderHref: string; sel: Selection | undefined; onPreview: () => void }) {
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
  // On a phone the type moves from the chip into the meta line (CSS picks one), keeping the left edge clean.
  const metaRest = !!(file.attachmentOf || lesson || when || file.author);
  const inlineType = (
    <span class="fl-type-inline" aria-hidden="true">
      <b data-t={file.href ? (file.type ?? '') : 'record'}>{label}</b>
      {metaRest && ' · '}
    </span>
  );

  return (
    <li
      class="fl-row"
      data-checked={checked ? '' : undefined}
      data-inert={!url && !record.url ? '' : undefined}
      data-att={file.attachmentOf ? '' : undefined}
      data-tap={(sel && url) || canPreview ? '' : undefined}
      // The whole row is the target on a phone; keyboard users have the name link and the checkbox.
      onClick={(ev) => {
        if ((ev.target as Element).closest('a, button, input, label')) return;
        if (sel && url) sel.toggle([file.href!], !checked);
        else if (canPreview) onPreview();
      }}
    >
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
            {inlineType}
            Příloha k „{file.attachmentOf}“<span class="fl-sr"> ({label})</span>
          </span>
        ) : (
          <span class="fl-meta">
            {inlineType}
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

/** Starts the browser download of `url` under `name` (a same-origin IS link or a blob of ours); in the apps the shim saves it. */
export function save(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
}

type Job =
  | { step: 'run'; done: number; total: number; current: string; ctrl: AbortController }
  | { step: 'ask'; kind: 'all' | 'selected'; ok: Collected['ok']; failed: Collected['failed']; gaps: { name: string; reason: string }[] }
  | { step: 'end'; text: string; tone: 'ok' | 'info' | 'bad'; more?: string };

// A finished download says so for this long, then the buttons come back.
const END_SHOWN_MS = 6000;

/**
 * One primary action that follows the selection: "Stáhnout vše (n)" with nothing selected, "Stáhnout vybrané (n)"
 * otherwise. More than one file goes out as one ZIP. While it downloads, and when it is done, a status strip
 * takes the buttons' place in the same row, so the list below does not move. When anything cannot be included
 * (a file that failed, a subfolder that did not load or is only linked to IS, a folder cut at MAX_PAGES),
 * nothing is saved until the user has seen the list and chosen: retry the failed files, save the rest without
 * them, or cancel. Closing the panel cancels a running download.
 */
/** Exported for the Chromium test harness (test/app/files-harness.tsx). */
export function Toolbar(p: {
  all: string[];
  chosen: string[];
  select: (s: string[]) => void;
  code: string;
  groups: { dir: string | null; files: FolderFile[] }[];
  gaps: { name: string; reason: string }[];
  pending: boolean;
  /** Whether the checkboxes are out; leaving clears the selection. */
  picking: boolean;
  setPicking: (on: boolean) => void;
}) {
  const [job, setJob] = useState<Job>();
  const ctrl = useRef<AbortController | undefined>(undefined);
  const bar = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const askFirst = useRef<HTMLButtonElement>(null);
  const dismissRef = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  // "Vybrat" and "Zrušit" each take their own button away: focus goes on to the control that replaces it.
  const pickFocus = useRef(false);
  const pick = (on: boolean) => {
    pickFocus.current = true;
    p.setPicking(on);
  };
  useEffect(() => {
    if (!pickFocus.current) return;
    pickFocus.current = false;
    bar.current?.querySelector<HTMLElement>(p.picking ? '.fl-all .fl-check' : '.fl-pickbtn')?.focus();
  }, [p.picking]);
  const allOn = p.chosen.length === p.all.length;
  const locked = job?.step === 'run' || job?.step === 'ask';
  useEffect(() => () => ctrl.current?.abort(), []);
  // Each step replaces the focused button. Focus follows to where the user acts next, but only when it was
  // in the toolbar: someone who moved on into the list is not pulled back when a download ends.
  useEffect(() => {
    if (!refocus.current) return;
    const to = job?.step === 'run' ? cancelRef : job?.step === 'ask' ? askFirst : job?.step === 'end' ? dismissRef : primary;
    to.current?.focus();
  }, [job?.step]);
  useEffect(() => {
    if (job?.step !== 'end' || job.tone === 'bad') return;
    const t = setTimeout(() => step(undefined), END_SHOWN_MS);
    return () => clearTimeout(t);
  }, [job]);

  /** Moves to the next state, noting first whether focus is in the toolbar (see the effect above). */
  function step(next: Job | undefined) {
    const root = bar.current?.getRootNode() as ShadowRoot | Document | undefined;
    refocus.current = !!root?.activeElement && !!bar.current?.contains(root.activeElement);
    setJob(next);
  }
  /** `more`: the file count, kept out of the strip so it stays one short line. */
  const end = (text: string, tone: 'ok' | 'info' | 'bad', more?: string) => step({ step: 'end', text, tone, more });

  const saveZip = (kind: 'all' | 'selected', ok: Collected['ok']) => {
    const zip = zipName(p.code, kind);
    try {
      const url = URL.createObjectURL(new Blob([buildZip(ok)], { type: 'application/zip' }));
      save(url, zip);
      // The download has its own copy long before this; the URL only holds memory.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      end(`Staženo: ${zip}`, 'ok', filesWord(ok.length));
    } catch (e) {
      end(`ZIP se nepodařilo vytvořit (${(e as Error).message})`, 'bad');
    }
  };

  /** Fetches `items` into the ZIP of `kind`, on top of files `before` already fetched. */
  const run = async (kind: 'all' | 'selected', items: ArchiveItem[], gaps: { name: string; reason: string }[], before: Collected['ok']) => {
    const c = (ctrl.current = new AbortController());
    step({ step: 'run', done: 0, total: items.length, current: items[0]?.name ?? '', ctrl: c });
    try {
      const r = await collect(items, fetchBytes, (pr) => setJob({ step: 'run', ...pr, ctrl: c }), c.signal);
      const ok = [...before, ...r.ok];
      if (r.failed.length || gaps.length) step({ step: 'ask', kind, ok, failed: r.failed, gaps });
      else saveZip(kind, ok);
    } catch (e) {
      if (e instanceof ArchiveCancelled) end('Stahování zrušeno, nic se neuložilo', 'info');
      else end(`Stahování selhalo (${failReason(e).text})`, 'bad');
    }
  };

  const start = (kind: 'all' | 'selected') => {
    const groups = kind === 'all' ? p.groups : p.groups.map((g) => ({ ...g, files: g.files.filter((f) => f.href && p.chosen.includes(f.href)) }));
    const items = archivePlan(groups);
    const gaps = kind === 'all' ? p.gaps : [];
    // One file goes straight from IS; only the browser knows whether it arrives, so no "Staženo" here.
    if (items.length === 1 && !gaps.length) {
      try {
        save(fileUrl(items[0].href).href, '');
      } catch (e) {
        end(`${items[0].name}: ${failReason(e).text}`, 'bad');
      }
      return;
    }
    void run(kind, items, gaps, []);
  };

  // Read out once per step, not on every finished file; the buttons stay outside the live region.
  const say =
    job?.step === 'run'
      ? `Stahuji ${filesWord(job.total)} do ZIPu.`
      : job?.step === 'ask'
        ? `Do ZIPu nepůjde ${job.failed.length + job.gaps.length} z položek, vyber, co dál.`
        : job
          ? `${job.text}${job.more ? ` (${job.more})` : ''}`
          : '';
  const some = p.chosen.length > 0;
  // A link that failed the URL check fails the same way every time; anything else may go through on a retry.
  const retryable = job?.step === 'ask' && job.failed.some((x) => !(x.error instanceof UnsafeIsUrlError));

  return (
    <div class="fl-bar" ref={bar}>
      {p.picking ? (
        <label class="fl-all">
          <TriCheck on={allOn} mixed={some && !allOn} disabled={locked} onChange={() => p.select(allOn ? [] : p.all)} />
          Vybrat vše
        </label>
      ) : (
        <button type="button" class="btn btn-sm fl-pickbtn" disabled={locked} onClick={() => pick(true)}>
          Vybrat
        </button>
      )}
      <div class="fl-bar-acts">
        {job?.step === 'run' ? (
          <div class="fl-strip" data-tone="run">
            <span class="fl-strip-text" title={job.current}>
              Stahuji {job.done}/{job.total} · {job.current}
            </span>
            <button type="button" class="fl-strip-btn" ref={cancelRef} onClick={() => job.ctrl.abort()} aria-label="Zrušit stahování">
              Zrušit
            </button>
            <span
              class="fl-strip-bar"
              role="progressbar"
              aria-label="Průběh stahování"
              aria-valuemin={0}
              aria-valuemax={job.total}
              aria-valuenow={job.done}
              style={{ width: `${(100 * job.done) / Math.max(job.total, 1)}%` }}
            />
          </div>
        ) : job?.step === 'end' ? (
          <div class="fl-strip" data-tone={job.tone}>
            {job.tone === 'ok' && <CheckIcon />}
            <span class="fl-strip-text" title={job.more ? `${job.text} (${job.more})` : job.text}>
              {job.text}
            </span>
            <button type="button" class="fl-act fl-strip-x" ref={dismissRef} onClick={() => step(undefined)} title="Zavřít" aria-label="Zavřít zprávu">
              <CloseIcon />
            </button>
          </div>
        ) : (
          <>
            {p.picking && (
              <button type="button" class="btn btn-sm btn-ghost fl-dl fl-dl-clear" disabled={locked} onClick={() => pick(false)}>
                Zrušit
              </button>
            )}
            <button
              type="button"
              class="btn btn-sm btn-primary fl-dl"
              ref={primary}
              disabled={locked || (!some && p.pending)}
              aria-label={!some && p.pending ? 'Stáhnout vše, čekám na podsložky' : undefined}
              onClick={() => start(some ? 'selected' : 'all')}
            >
              {!some && p.pending ? <SpinnerIcon /> : <DownloadIcon />}
              {some ? `Stáhnout vybrané (${p.chosen.length})` : `Stáhnout vše (${p.all.length})`}
            </button>
          </>
        )}
      </div>
      <p class="fl-sr" role="status">
        {say}
      </p>
      {job?.step === 'ask' && (
        <div class="fl-job-ask">
          <p>
            <b>Do ZIPu nepůjde:</b>
          </p>
          <ul>
            {job.failed.map((x) => {
              const why = failReason(x.error);
              return (
                <li key={x.path} title={why.detail}>
                  {x.name}: {why.text}
                </li>
              );
            })}
            {job.gaps.map((x, i) => (
              <li key={`gap-${i}`}>
                {x.name}: {x.reason}
              </li>
            ))}
          </ul>
          <div class="fl-job-row">
            {retryable && (
              <button type="button" class="btn btn-sm btn-primary" ref={askFirst} onClick={() => void run(job.kind, job.failed, job.gaps, job.ok)}>
                Zkusit znovu
              </button>
            )}
            {job.ok.length > 0 && (
              <button
                type="button"
                class="btn btn-sm"
                ref={retryable ? undefined : askFirst}
                onClick={() => saveZip(job.kind, job.ok)}
              >
                Stáhnout zbytek bez nich ({filesWord(job.ok.length)})
              </button>
            )}
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              ref={retryable || job.ok.length ? undefined : askFirst}
              onClick={() => end('Nic se neuložilo', 'info')}
            >
              Zrušit
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** In-page preview of a PDF or an image, stepping through the previewable files of the panel. */
function Preview({ list, index, onIndex, onClose }: { list: FolderFile[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const file = list[index];
  const [shown, setShown] = useState<{ url: string; blob: Blob; file: FolderFile } | { error: { text: string; detail: string }; file: FolderFile }>();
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
        const typed = new Blob([blob], { type: PREVIEW_TYPE[file.type!] });
        url = URL.createObjectURL(typed);
        setShown({ url, blob: typed, file });
      },
      (e: unknown) => !ctrl.signal.aborted && setShown({ error: failReason(e), file }),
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
          {/* Shown for a single file too (1 / 1), so the header is the same wherever the preview opens. */}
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
            <div class="fl-pv-msg fl-err" title={ready.error.detail}>
              Náhled se nepodařilo načíst: {ready.error.text}.
            </div>
          ) : file.type === 'pdf' && nativeViewer() ? (
            // A phone WebView shows only a PDF's first page in a frame (iOS) or nothing at all (Android).
            <NativePdf blob={ready.blob} name={file.name} />
          ) : file.type === 'pdf' ? (
            // navpanes=0: Chromium's viewer opens without its thumbnail rail.
            <iframe src={`${ready.url}#navpanes=0`} title={file.name} />
          ) : (
            <img src={ready.url} alt={file.name} />
          )}
        </div>
      </div>
    </dialog>
  );
}

/** In the mobile app, a PDF opens in the phone's own viewer (zoom, search, share). */
function NativePdf({ blob, name }: { blob: Blob; name: string }) {
  const [failed, setFailed] = useState<string>();
  const open = () => {
    setFailed(undefined);
    nativeViewer()!(blob, name).catch((e: Error) => setFailed(e.message));
  };
  return (
    <div class="fl-pv-msg">
      <button type="button" class="btn btn-primary" onClick={open}>
        Otevřít PDF
      </button>
      {failed && <span class="fl-err">Nepodařilo se otevřít: {failed}</span>}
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
const CheckIcon = () => (
  <Svg size={16}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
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
