import { useEffect, useState } from 'preact/hooks';
import { FEATURES, type FeatureId } from '../features/registry';
import { ClassicIcon, NAV_ICONS } from './icons';

const TAB_KEY = 'isplus:tab';

type Route = { tab: FeatureId; param: string | undefined };

function parseHash(): Route | undefined {
  const [tab, ...rest] = decodeURIComponent(location.hash.slice(1)).split(':');
  if (!FEATURES.some((f) => f.id === tab)) return undefined;
  return { tab: tab as FeatureId, param: rest.length ? rest.join(':') : undefined };
}

function initialRoute(): Route {
  const fromHash = parseHash();
  if (fromHash) return fromHash;
  const saved = localStorage.getItem(TAB_KEY) as FeatureId | null;
  return { tab: saved && FEATURES.some((f) => f.id === saved) ? saved : FEATURES[0].id, param: undefined };
}

export function App() {
  const [route, setRoute] = useState<Route>(initialRoute);
  useEffect(() => {
    localStorage.setItem(TAB_KEY, route.tab);
    const hash = `#${route.tab}${route.param ? `:${encodeURIComponent(route.param)}` : ''}`;
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }, [route]);
  useEffect(() => {
    const onHash = () => {
      const r = parseHash();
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
        <View param={route.param} navigate={navigate} />
      </main>
    </div>
  );
}
