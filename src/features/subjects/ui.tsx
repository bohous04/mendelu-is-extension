// Small shared pieces of the subjects views: icons, copy for IS codes, status pill, attendance dots.
import type { ComponentChildren } from 'preact';
import { SessionExpiredError } from '../../lib/is';
import { isImminent, wallDate } from '../../lib/time';
import type { Completion, Obligation } from './parse';
import { daysUntil, fmtTermDate, type AttendanceSummary, type Status } from './data';

const svg = (d: ComponentChildren) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {d}
  </svg>
);
export const IconFolder = () => svg(<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" />);
export const IconBook = () => svg(<path d="M5 4.5h11a2 2 0 0 1 2 2V20H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h11M9 8.5h5" />);
export const IconInbox = () => svg(<path d="M4 13.5 6.5 5h11l2.5 8.5V19H4zM4 13.5h4.5l1 2h5l1-2H20" />);
export const IconChart = () => svg(<path d="M5 19V5M5 19h14M9 15v-4M13 15V8M17 15v-6" />);
export const IconChevron = () => svg(<path d="m9 6 6 6-6 6" />);
export const IconBack = () => svg(<path d="M15 6l-6 6 6 6" />);
export const IconRefresh = () => svg(<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6" />);
export const IconExternal = () => svg(<path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4" />);
export const IconCheck = () => svg(<path d="m5 12.5 4.5 4.5L19 7.5" />);
export const IconClock = () => svg(<><circle cx="12" cy="12" r="8" /><path d="M12 8v4l2.5 2.5" /></>);

export const COMPLETION: Record<Completion, { label: string; hint: string }> = {
  zk: { label: 'Zkouška', hint: 'známka A–F' },
  zap: { label: 'Zápočet', hint: 'bez známky' },
  zak: { label: 'Zakončení kurzu', hint: 'stačí absolvovat' },
  kz: { label: 'Klasifikovaný zápočet', hint: 'se známkou' },
  other: { label: 'Jiné ukončení', hint: '' },
};

export const OBLIGATION: Record<Obligation, string> = {
  povinny: 'Povinné předměty',
  'povinne-volitelny': 'Povinně volitelné',
  volitelny: 'Volitelné',
  unknown: 'Ostatní',
};

export function plural(n: number, one: string, few: string, many: string): string {
  return n === 1 ? one : n >= 2 && n <= 4 ? few : many;
}

function inDays(d: number): string {
  if (d === 0) return 'dnes';
  if (d === 1) return 'zítra';
  return `za ${d} ${plural(d, 'den', 'dny', 'dní')}`;
}

/** The status pill: what the student should know or do about a subject right now. */
export function StatusPill({ status, now, termsLoading }: { status: Status; now: string; termsLoading: boolean }) {
  switch (status.kind) {
    case 'passed':
      return (
        <span class="sj-status" data-tone="ok">
          <b>Splněno{status.grade ? ` · ${status.grade}` : ''}</b>
          <span>{status.grade ? status.result.replace(/\s*\([A-F]\)$/, '') : status.result}{status.date ? `, ${status.date}` : ''}</span>
        </span>
      );
    case 'failed':
      return (
        <span class="sj-status" data-tone="bad">
          <b>Nesplněno{status.grade ? ` · ${status.grade}` : ''}</b>
          <span>{status.attempt ? `${status.attempt}. pokus` : status.result}{status.date ? `, ${status.date}` : ''}</span>
        </span>
      );
    case 'granted':
      return (
        <span class="sj-status" data-tone="ok">
          <b>Zápočet máš</b>
          <span>v e-indexu zatím není zapsaný</span>
        </span>
      );
    case 'result':
      return (
        <span class="sj-status" data-tone="none">
          <b>{status.result}</b>
        </span>
      );
    case 'registered': {
      const d = daysUntil(status.term.start, now);
      return (
        <span class="sj-status" data-urgency={isImminent(wallDate(status.term.start), wallDate(now)) ? 'now' : 'later'}>
          <b>
            {status.retry ? 'Opravný termín' : 'Máš termín'} {inDays(d)}
          </b>
          <span title={status.more ? `a ${status.more} ${plural(status.more, 'další', 'další', 'dalších')}` : undefined}>
            {fmtTermDate(status.term.start)} · {status.term.kind.replace(' - ', ' – ')}
          </span>
        </span>
      );
    }
    case 'open':
      return (
        <span class="sj-status" data-tone="warn">
          <b>
            {status.count} {plural(status.count, 'volný termín', 'volné termíny', 'volných termínů')}
          </b>
          <span>nejbližší {fmtTermDate(status.next.start)}</span>
        </span>
      );
    case 'waiting':
      return (
        <span class="sj-status" data-tone="none">
          {termsLoading ? <span class="sj-skel" style="width:90px" /> : 'Zatím bez termínu'}
        </span>
      );
  }
}

const ATT_LABEL: Record<string, string> = {
  present: 'účast',
  absent: 'absence',
  excused: 'omluveno',
  late: 'pozdní příchod',
  early: 'dřívější odchod',
  excluded: 'vyloučen z výuky',
  elsewhere: 'účast jinde',
  none: 'nezapsáno',
};

export function AttendanceDots({ summary, now }: { summary: AttendanceSummary; now: string }) {
  const today = now.slice(0, 10);
  return (
    <span class="sj-dots" role="img" aria-label={`Docházka: ${summary.attended} účastí z ${summary.recorded} zapsaných hodin`}>
      {summary.dots.map((d) => {
        const s = d.status === 'none' ? (d.date <= today ? 'past' : 'future') : d.status;
        return <i class="sj-dot" data-s={s} title={`${d.date.split('-').reverse().join('. ').replace(/^0/, '')} – ${ATT_LABEL[d.status]}`} />;
      })}
    </span>
  );
}

export function AttendanceLine({ s }: { s: AttendanceSummary }) {
  return (
    <>
      účast {s.attended} z {s.recorded}
      {s.absent > 0 && (
        <span style="color:var(--sj-bad)">
          {' '}
          · {s.absent} {plural(s.absent, 'absence', 'absence', 'absencí')}
        </span>
      )}
      {s.excused > 0 && <> · {s.excused} omluveno</>}
    </>
  );
}

/** "před 3 min" style freshness. */
export function ago(ts: number | undefined, nowMs: number): string {
  if (!ts) return '';
  const min = Math.round((nowMs - ts) / 60_000);
  if (min < 1) return 'právě teď';
  if (min < 60) return `před ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `před ${h} h`;
  return new Date(ts).toLocaleDateString('cs-CZ');
}

export function ErrorNote({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  if (error instanceof SessionExpiredError)
    return (
      <div class="sj-note" data-tone="bad">
        <span>Přihlášení do IS vypršelo, proto nejde načíst aktuální data.</span>
        <a class="btn" href="/auth/">
          Přihlásit se znovu
        </a>
      </div>
    );
  return (
    <div class="sj-note" data-tone="bad">
      <span>IS teď nevrátil data ({error.message}).</span>
      {onRetry && (
        <button class="btn" onClick={onRetry}>
          Zkusit znovu
        </button>
      )}
    </div>
  );
}

export function initials(name: string): string {
  const parts = name
    .replace(/,.*$/, '')
    .split(' ')
    .filter((p) => p && !p.endsWith('.'));
  return ((parts[0]?.[0] ?? '') + (parts[parts.length - 1]?.[0] ?? '')).toUpperCase();
}
