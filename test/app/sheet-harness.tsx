// The Rozvrh detail sheet, a plain scrolling sheet, the IS notice card and a week-swiped timetable, rendered
// in Chromium for the touch gesture tests.
// Both live in a shadow root under #isplus-root, like the dashboard, so focus return is the real path.
import { render } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { Notices } from '../../src/app/NoticeCard';
import { useTimetableSwipe } from '../../src/features/schedule/timetable-swipe';
import appCss from '../../src/app/app.css';
import scheduleCss from '../../src/features/schedule/schedule.css';
import { Detail } from '../../src/features/schedule/Detail';
import type { ExamEvent } from '../../src/features/schedule/model';
import { SHEET_MEDIA, useSheetDrag } from '../../src/app/sheet-drag';

const exam: ExamEvent = {
  kind: 'exam',
  termId: '1',
  date: '2030-01-15',
  start: 540,
  code: 'TST',
  name: 'Testovací předmět',
  type: 'zkouška',
  room: 'Q01',
  occupancy: '10/20',
};

const state = { closed: 0 };

function shadow(): ShadowRoot {
  document.body.replaceChildren();
  const host = document.createElement('div');
  host.id = 'isplus-root';
  document.body.append(host);
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = appCss + scheduleCss;
  root.append(style);
  return root;
}

function DetailHost() {
  const [open, setOpen] = useState(false);
  return (
    <div class="root">
      <button id="opener" onClick={() => setOpen(true)}>
        Otevřít
      </button>
      {open && (
        <Detail
          uid="0"
          event={exam}
          events={[exam]}
          now={{ today: '2030-01-01', min: 0 }}
          onClose={() => {
            state.closed++;
            setOpen(false);
          }}
          onOpen={() => undefined}
          navigate={() => undefined}
        />
      )}
    </div>
  );
}

/** Opens the detail from a focused button; resolves once the sheet is up. */
export async function mountDetail() {
  state.closed = 0;
  const root = shadow();
  const box = document.createElement('div');
  root.append(box);
  render(<DetailHost />, box);
  const opener = root.getElementById('opener') as HTMLButtonElement;
  opener.focus();
  opener.click();
  await new Promise((r) => setTimeout(r, 50));
  const sheet = root.querySelector('.dt') as HTMLElement;
  // Let the opening animation end, so a drag's transform is not overridden.
  await Promise.all(sheet.getAnimations().map((a) => a.finished));
  const r = sheet.getBoundingClientRect();
  const handle = root.querySelector('.sheet-handle') as HTMLElement;
  return { media: matchMedia(SHEET_MEDIA).matches, top: r.top, height: r.height, handleShown: handle.offsetHeight > 0 };
}

function Scroller() {
  const sheet = useRef<HTMLDivElement>(null);
  useSheetDrag(sheet, () => state.closed++);
  return (
    <div ref={sheet} id="scroller" style="position:fixed;left:0;right:0;bottom:0;height:400px;overflow-y:auto;background:#fff">
      <div class="sheet-handle" id="handle" style="margin:20px auto" />
      <div style="height:2000px">Dlouhý obsah</div>
    </div>
  );
}

/** A sheet whose content is scrolled `by` px down. */
export async function mountScroller(by: number) {
  state.closed = 0;
  const root = shadow();
  const box = document.createElement('div');
  root.append(box);
  render(<Scroller />, box);
  const el = root.getElementById('scroller')!;
  el.scrollTop = by;
  await new Promise((r) => setTimeout(r, 30));
  const handle = root.getElementById('handle')!.getBoundingClientRect();
  return { top: el.getBoundingClientRect().top, handleY: handle.top + handle.height / 2 };
}

/** The sheet's transform right now, read mid-drag. */
export function transform() {
  const root = document.getElementById('isplus-root')!.shadowRoot!;
  return (root.querySelector('.dt, #scroller') as HTMLElement).style.transform;
}

export function status() {
  const root = document.getElementById('isplus-root')!.shadowRoot!;
  const sheet = root.querySelector('.dt, #scroller') as HTMLElement | null;
  return {
    closed: state.closed,
    open: !!sheet,
    transform: sheet?.style.transform ?? null,
    scrollTop: sheet?.scrollTop ?? null,
    focus: (root.activeElement as HTMLElement | null)?.id ?? null,
  };
}

/** Two IS notices in the floating card (phone layout); links are recorded, not followed. */
export async function mountNotices() {
  const mem = new Map<string, string>();
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) },
  });
  const root = shadow();
  const shell = document.createElement('div');
  shell.className = 'root shell';
  const main = document.createElement('main');
  shell.append(main);
  root.append(shell);
  const opened: string[] = [];
  main.addEventListener('click', (e) => {
    const a = (e.target as Element).closest('a');
    if (a) {
      e.preventDefault();
      opened.push(a.href);
    }
  }, true);
  const ns = [
    { level: 'crit' as const, parts: [{ text: 'První', href: 'https://is.mendelu.cz/a' }], opensInIs: false },
    { level: 'warning' as const, parts: [{ text: 'Druhé' }], opensInIs: true },
  ];
  render(<Notices notices={ns} />, main);
  await new Promise((r) => setTimeout(r, 300));
  const notice = () => {
    const t = root.querySelector('.toast') as HTMLElement | null;
    const r = t?.getBoundingClientRect();
    return { text: t?.querySelector('.toast-text')?.textContent ?? null, transform: t?.style.transform ?? null, x: r?.left, y: r && r.top + r.height / 2 };
  };
  (globalThis as any).noticeState = () => ({ ...notice(), opened, hidden: JSON.parse(mem.get('isplus:notices:hidden') ?? '[]').length });
  return notice();
}
export const noticeState = () => (globalThis as any).noticeState();

const weeks = { steps: [] as number[], taps: 0 };

function Timetable() {
  const box = useRef<HTMLDivElement>(null);
  const [week, setWeek] = useState(0);
  useTimetableSwipe(box, (step) => {
    weeks.steps.push(step);
    setWeek(week + step);
  }, String(week));
  return (
    <div class="shell" id="shell">
      <div ref={box} id="tt" class="sch-body" style="height:500px;background:#eee">
        <p>Týden {week}</p>
        <button id="lesson" style="display:block;width:100%;height:60px" onClick={() => weeks.taps++}>
          Hodina
        </button>
        <div id="wide" style="width:300px;overflow-x:auto">
          <div style="width:900px;height:100px;background:#ccc">Široký rozvrh</div>
        </div>
      </div>
    </div>
  );
}

/** A timetable with a horizontally scrolling strip (#wide) in it; swipes are counted in weekStatus(). */
export async function mountTimetable() {
  weeks.steps = [];
  weeks.taps = 0;
  const root = shadow();
  const box = document.createElement('div');
  root.append(box);
  render(<Timetable />, box);
  await new Promise((r) => setTimeout(r, 30));
  const wide = root.getElementById('wide')!.getBoundingClientRect();
  const lesson = root.getElementById('lesson')!.getBoundingClientRect();
  return { wideY: wide.top + 50, plainY: wide.bottom + 100, lessonY: lesson.top + 30 };
}

export function weekStatus() {
  const root = document.getElementById('isplus-root')!.shadowRoot!;
  const wide = root.getElementById('wide')!;
  const tt = root.getElementById('tt')!;
  return {
    steps: weeks.steps,
    taps: weeks.taps,
    text: root.querySelector('#tt p')!.textContent,
    wideScroll: wide.scrollLeft,
    swiping: 'swiping' in tt.dataset,
    style: tt.getAttribute('style'),
    clip: getComputedStyle(root.getElementById('shell')!).overflowX,
  };
}
