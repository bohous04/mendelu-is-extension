import { useEffect, useState } from 'preact/hooks';
import { FEATURES, type FeatureId } from '../features/registry';
import type { Notice } from './home';
import { ClassicIcon, NAV_ICONS } from './icons';
import { parseHash, type Route } from './route';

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
    const hash = `#${route.tab}${route.param ? `:${encodeURIComponent(route.param)}` : ''}`;
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }, [route]);
  useEffect(() => {
    const onHash = () => {
      const r = parseHash(location.hash, FEATURE_IDS);
      if (r) setRoute(r);
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);
  const navigate = (tab: FeatureId, param?: string) => setRoute({ tab, param });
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
      </main>
    </div>
  );
}

const LEVEL_LABEL: Record<Notice['level'], string> = { crit: 'Důležité', warning: 'Upozornění' };

function Notices({ notices }: { notices: Notice[] }) {
  return (
    <section class="notices" aria-label="Upozornění z IS">
      {notices.map((n, i) => (
        <p key={i} class={`notice notice-${n.level}`}>
          <strong class="notice-level">{LEVEL_LABEL[n.level]}</strong>
          <span class="notice-text">
            {n.parts.map((p, j) => (p.href ? <a key={j} href={p.href}>{p.text}</a> : p.text))}
          </span>
          {n.opensInIs && (
            <a class="notice-open" href="/auth/?klasicky=1">
              Otevřít v IS
            </a>
          )}
        </p>
      ))}
    </section>
  );
}
