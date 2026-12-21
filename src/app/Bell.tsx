// The bell in every view's header: the count of new notice-board posts, and the Upozornění panel
// (#upozorneni) with the Vývěska and the IS notices the student hid from the floating card.
import { useQuery } from '../lib/cache';
import { useStudentUid } from '../lib/student';
import { boardQuery } from './board';
import type { Notice } from './home';
import { NoticeBoard } from './NoticeBoard';
import { Panel, usePanelHash } from './Panel';

export const ALERTS_HASH = '#upozorneni';

const BellIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </svg>
);

/** nav: the labelled row of the side nav on a computer, instead of the page header's icon button. */
export function BellButton({ nav }: { nav?: boolean }) {
  const { uid } = useStudentUid();
  return uid ? <Bell uid={uid} nav={nav} /> : <BellLink count={0} nav={nav} />;
}

function Bell({ uid, nav }: { uid: string; nav?: boolean }) {
  // Background: the badge never holds up the view's own data (the dashboard's prefetch loads the board anyway).
  const board = useQuery(boardQuery(uid), { background: true });
  return <BellLink count={board.data?.total ?? 0} nav={nav} />;
}

function BellLink({ count, nav }: { count: number; nav?: boolean }) {
  const label = count ? `Upozornění: ${count} ${count === 1 ? 'nový příspěvek' : count < 5 ? 'nové příspěvky' : 'nových příspěvků'} na vývěsce` : 'Upozornění';
  return (
    <a class={nav ? 'nav-item bell' : 'btn btn-icon bell'} href={ALERTS_HASH} aria-label={label} title={label}>
      <BellIcon />
      {nav && <span>Upozornění</span>}
      {count > 0 && (
        <span class="bell-badge" aria-hidden="true">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </a>
  );
}

/** notices: the IS home's notices (App's), undefined until the IS page has been parsed. */
export function AlertsPanel({ notices }: { notices: Notice[] | undefined }) {
  const [open, close] = usePanelHash(ALERTS_HASH);
  return open ? (
    <Panel title="Upozornění" onClose={close}>
      <NoticeBoard notices={notices} />
    </Panel>
  ) : null;
}
