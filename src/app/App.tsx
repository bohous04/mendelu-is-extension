import { useEffect, useState } from 'preact/hooks';
import { FEATURES, type FeatureId } from '../features/registry';

const TAB_KEY = 'isplus:tab';

function initialTab(): FeatureId {
  const fromHash = location.hash.slice(1) as FeatureId;
  if (FEATURES.some((f) => f.id === fromHash)) return fromHash;
  const saved = localStorage.getItem(TAB_KEY) as FeatureId | null;
  return saved && FEATURES.some((f) => f.id === saved) ? saved : FEATURES[0].id;
}

export function App() {
  const [tab, setTab] = useState<FeatureId>(initialTab);
  useEffect(() => {
    localStorage.setItem(TAB_KEY, tab);
    history.replaceState(null, '', `#${tab}`);
  }, [tab]);
  const active = FEATURES.find((f) => f.id === tab) ?? FEATURES[0];
  const View = active.View;
  return (
    <div class="shell">
      <nav class="nav" aria-label="Sekce">
        <div class="brand">IS+</div>
        {FEATURES.map((f) => (
          <button key={f.id} class="nav-item" aria-current={f.id === tab ? 'page' : undefined} onClick={() => setTab(f.id)}>
            {f.label}
          </button>
        ))}
        <a class="nav-item nav-classic" href="/auth/?klasicky=1">
          Klasický IS
        </a>
      </nav>
      <main class="main">
        <View />
      </main>
    </div>
  );
}
