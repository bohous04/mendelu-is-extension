// The Rozvrh detail sheet and a plain scrolling sheet, rendered in Chromium for the swipe-to-close test.
// Both live in a shadow root under #isplus-root, like the dashboard, so focus return is the real path.
import { render } from 'preact';
import { useRef, useState } from 'preact/hooks';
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
  return { top: el.getBoundingClientRect().top };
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
