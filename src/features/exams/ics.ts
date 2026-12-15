// iCalendar export of registered terms, built locally (no network). Times are written as floating
// local times, which is what IS shows; DTEND only when IS states the duration, so no end time is invented.
import type { Term } from '../../lib/terms';
import type { TermDetail } from './parse';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
const stamp = (local: string) => local.replace(/[-:]/g, '') + '00';

export function addMinutes(local: string, min: number): string {
  const [d, t] = local.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  const x = new Date(Date.UTC(y, mo - 1, da, h, mi + min));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${x.getUTCFullYear()}-${p(x.getUTCMonth() + 1)}-${p(x.getUTCDate())}T${p(x.getUTCHours())}:${p(x.getUTCMinutes())}`;
}

// RFC 5545: lines longer than 75 octets are folded with CRLF + space.
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let cur = '';
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > (parts.length ? 74 : 75)) {
      parts.push(cur);
      cur = '';
    }
    cur += ch;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

export function buildIcs(terms: Term[], details: Record<string, TermDetail | null>, nowUtc: Date): string {
  const dtstamp = nowUtc.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//IS Mendelu+//zkousky//CS', 'CALSCALE:GREGORIAN'];
  for (const t of terms) {
    const d = details[t.id];
    const kind = t.form ? `${t.kind} (${t.form})` : t.kind;
    lines.push(
      'BEGIN:VEVENT',
      `UID:termin-${t.id}@is.mendelu.cz`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART:${stamp(t.start)}`,
      ...(d?.durationMin ? [`DTEND:${stamp(addMinutes(t.start, d.durationMin))}`] : []),
      `SUMMARY:${esc(`${t.subject} – ${kind}`)}`,
      `LOCATION:${esc(t.room)}`,
      `DESCRIPTION:${esc([`Vypsal: ${d?.teacher ?? t.teacher}`, d?.note ? `Poznámka: ${d.note}` : ''].filter(Boolean).join('\n'))}`,
      `URL:https://is.mendelu.cz/auth/student/terminy_info.pl?termin=${t.id};lang=cz`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
