import { useEffect, useState } from 'preact/hooks';
import { FEATURES, type FeatureId } from '../features/registry';
import type { Notice } from './home';
import { hideNotice, visibleNotices } from './notices';
import { PeopleSearch } from './PeopleSearch';
import { ClassicIcon, NAV_ICONS } from './icons';
import { NoticeBoard } from './NoticeBoard';
import { hashOf, parseHash, pushesHistory, type NavigateOptions, type Route } from './route';

const TAB_KEY = 'isplus:tab';
const FEATURE_IDS = FEATURES.map((f) => f.id);

function initialRoute(): Route<FeatureId> {
  const fromHash = parseHash(location.hash, FEATURE_IDS);
  if (fromHash) return fromHash;
  const saved = localStorage.getItem(TAB_KEY) as FeatureId | null;
  return { tab: saved && FEATURES.some((f) => f.id === saved) ? saved : FEATURES[0].id, param: undefined };
}

/** notices: the IS home's critical and warning notices; undefined until the IS page has been parsed. */
export function App({ notices }: { notices?: Notice[] }) {
  const [route, setRoute] = useState<Route<FeatureId>>(initialRoute);
  useEffect(() => {
    localStorage.setItem(TAB_KEY, route.tab);
    const hash = hashOf(route);
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }, [route]);
  useEffect(() => {
    const onHash = () => {
      const r = parseHash(location.hash, FEATURE_IDS);
      if (r) setRoute(r);
    };
    // Back/Forward between entries made by pushState fire popstate; a typed or linked hash fires hashchange.
    addEventListener('hashchange', onHash);
    addEventListener('popstate', onHash);
    return () => {
      removeEventListener('hashchange', onHash);
      removeEventListener('popstate', onHash);
    };
  }, []);
  const navigate = (tab: FeatureId, param?: string, opts?: NavigateOptions) => {
    const next = { tab, param };
    // The effect above replaces the entry otherwise.
    if (pushesHistory(route, next, opts)) history.pushState(null, '', hashOf(next));
    setRoute(next);
  };
  const active = FEATURES.find((f) => f.id === route.tab) ?? FEATURES[0];
  const View = active.View;
  return (
    <div class="shell">
      <nav class="nav" aria-label="Sekce">
        <div class="brand">
          <span class="brand-mark" aria-hidden="true">
            IS
          </span>
          <span class="brand-name">
            Mendelu<span class="brand-plus">+</span>
          </span>
        </div>
        {FEATURES.map((f) => {
          const Icon = NAV_ICONS[f.id];
          return (
            <button key={f.id} class="nav-item" aria-current={f.id === route.tab ? 'page' : undefined} onClick={() => navigate(f.id)}>
              {Icon && <Icon />}
              <span>{f.label}</span>
            </button>
          );
        })}
        <a class="nav-item nav-classic" href="/auth/?klasicky=1" title="Původní úvodní stránka IS">
          <ClassicIcon />
          <span>Klasický IS</span>
        </a>
      </nav>
      <main class="main">
        {notices && notices.length > 0 && <Notices notices={notices} />}
        <View param={route.param} navigate={navigate} />
        {active.id === 'rozvrh' && <NoticeBoard notices={notices} />}
      </main>
      <PeopleSearch />
    </div>
  );
}

const LEVEL_LABEL: Record<Notice['level'], string> = { crit: 'Důležité', warning: 'Upozornění' };

const HIDDEN_KEY = 'isplus:notices:hidden';

function readHidden(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return []; // unreadable preference: show every notice, which is the safe side
  }
}

/** IS notices as one floating card over the view, one notice at a time; a hidden notice stays hidden until IS changes it. */
function Notices({ notices }: { notices: Notice[] }) {
  const [hidden, setHidden] = useState(readHidden);
  const visible = visibleNotices(notices, hidden);
  const n = visible[0];
  if (!n) return null;
  const hide = () => {
    const next = hideNotice(hidden, n, notices);
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(next));
    setHidden(next);
  };
  return (
    <div class={`toast notice-${n.level}`} role="status" aria-label="Oznámení z IS">
      <div class="toast-body">
        <strong class="toast-level">
          {LEVEL_LABEL[n.level]}
          {visible.length > 1 && <span class="toast-count"> · 1 z {visible.length}</span>}
        </strong>
        <span class="toast-text">
          {n.parts.map((p, j) => (p.href ? <a key={j} href={p.href}>{p.text}</a> : p.text))}
          {n.opensInIs && (
            <>
              {' '}
              <a href="/auth/?klasicky=1">Otevřít v IS</a>
            </>
          )}
        </span>
      </div>
      <button class="toast-close" type="button" onClick={hide} aria-label="Skrýt oznámení" title="Skrýt, dokud IS oznámení nezmění">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      </button>
    </div>
  );
}
