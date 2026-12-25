import { useEffect, useRef, useState } from 'preact/hooks';
import { FEATURES, type FeatureId } from '../features/registry';
import { CLASSIC_HOME_URL } from '../lib/classic';
import { UNOFFICIAL, UNOFFICIAL_SHORT } from '../lib/unofficial';
import type { Notice } from './home';
import { IsLinks } from './IsLinks';
import { Notices } from './NoticeCard';
import { AlertsPanel, BellButton } from './Bell';
import { AutoRegister } from './AutoRegister';
import { PROFILE_HASH, ProfilePanel } from './Profile';
import { Search, SEARCH_HASH, SearchIcon } from './Search';
import { SHORTCUT } from './search-nav';
import { SignInGate } from './SignInGate';
import { BrandMark, ClassicIcon, NAV_ICONS, ProfileIcon } from './icons';
import { startPrefetch } from './prefetch';
import { FROM_STATE, hashOf, navigationStep, parseHash, withoutFrom, type NavigateOptions, type Route } from './route';
import { useTabGlide } from './tab-glide';
import { ThemeSwitch } from './ThemeSwitch';

const TAB_KEY = 'isplus:tab';
// The phone layout's breakpoint in app.css.
const PHONE = '(max-width: 760px)';

function usePhone(): boolean {
  const [phone, setPhone] = useState(() => matchMedia(PHONE).matches);
  useEffect(() => {
    const mq = matchMedia(PHONE);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}
const FEATURE_IDS = FEATURES.map((f) => f.id);

function initialRoute(): Route<FeatureId> {
  const fromHash = parseHash(location.hash, FEATURE_IDS);
  if (fromHash) return fromHash;
  let saved: FeatureId | null = null;
  try {
    saved = localStorage.getItem(TAB_KEY) as FeatureId | null;
  } catch {
    // Blocked site data: the last tab is only a convenience, open on the first one.
  }
  return { tab: saved && FEATURES.some((f) => f.id === saved) ? saved : FEATURES[0].id, param: undefined };
}

/** Puts `route` into the address, replacing the entry. */
function writeHash(route: Route<FeatureId>) {
  const hash = hashOf(route);
  if (location.hash === hash) return;
  // Within one view the entry keeps where it was opened from (FROM_STATE); switched to another tab, it
  // is another view, and a back link reading that would step somewhere unexpected.
  const same = parseHash(location.hash, FEATURE_IDS)?.tab === route.tab;
  history.replaceState(same ? history.state : withoutFrom(history.state), '', hash);
}

/** notices: the IS home's critical and warning notices; undefined until the IS page has been parsed. */
export function App({ notices }: { notices?: Notice[] }) {
  return (
    <SignInGate>
      <Dashboard notices={notices} />
    </SignInGate>
  );
}

function Dashboard({ notices }: { notices?: Notice[] }) {
  const [route, setRoute] = useState<Route<FeatureId>>(initialRoute);
  const phone = usePhone();
  // Once per open, from the tab it opened on.
  useEffect(() => startPrefetch(route.tab, FEATURE_IDS), []);
  useEffect(() => {
    try {
      localStorage.setItem(TAB_KEY, route.tab);
    } catch {
      // Full or blocked site data: the tab is just not remembered; a throw here would take the whole dashboard down.
    }
  }, [route.tab]);
  // The address is written where the route changes (here once for the opening tab, and in navigate), never by
  // an effect on the route: that runs after the paint, and a hash set in between (a panel's #upozorneni) would
  // be overwritten with the route it had already left.
  useEffect(() => writeHash(route), []);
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
    const step = navigationStep(route, next, opts);
    // popstate then sets the route.
    if (step === 'back') {
      // The step back is asynchronous: with the entry still marked, a second tap before popstate would step back
      // again, out of the dashboard. Unmarked, that tap is a plain tab switch that the step back then settles.
      history.replaceState(withoutFrom(history.state), '');
      return history.back();
    }
    // The entry remembers where it came from, so going back there steps back instead of adding one.
    // The effect above replaces the entry otherwise.
    if (step === 'push') history.pushState({ [FROM_STATE]: hashOf(route) }, '', hashOf(next));
    else writeHash(next);
    setRoute(next);
  };
  const active = FEATURES.find((f) => f.id === route.tab) ?? FEATURES[0];
  const nav = useRef<HTMLElement>(null);
  useTabGlide(nav, phone, FEATURES.indexOf(active), (i) => navigate(FEATURES[i].id));
  const View = active.View;
  const card = notices && notices.length > 0 && <Notices notices={notices} />;
  return (
    <div class="shell">
      <nav ref={nav} class="nav" aria-label="Sekce" style={{ '--tab': FEATURES.indexOf(active), '--tabs': FEATURES.length }}>
        <div class="brand">
          <BrandMark />
          <span class="brand-name">
            IS<span class="brand-plus">+</span>
          </span>
        </div>
        {/* Computer only (the tab bar hides them): the page header shows these three as icons on a phone. */}
        <a class="nav-search" href={SEARCH_HASH} title={`Hledat v IS (${SHORTCUT})`}>
          <SearchIcon />
          <span>Hledat v IS</span>
          <kbd class="nav-kbd">{SHORTCUT}</kbd>
        </a>
        {FEATURES.map((f) => {
          const Icon = NAV_ICONS[f.id];
          return (
            <button key={f.id} class="nav-item" data-tab aria-current={f.id === route.tab ? 'page' : undefined} onClick={() => navigate(f.id)}>
              {Icon && <Icon />}
              <span>{f.label}</span>
            </button>
          );
        })}
        <div class="nav-group">
          <BellButton nav />
          <a class="nav-item nav-profile" href={PROFILE_HASH}>
            <ProfileIcon />
            <span>Profil</span>
          </a>
        </div>
        {/* On a phone the nav is the bottom tab bar, only the sections: Vzhled and the classic IS are in Profil there. */}
        <ThemeSwitch />
        <a class="nav-item nav-classic" href={CLASSIC_HOME_URL} title="Původní úvodní stránka IS">
          <ClassicIcon />
          <span>Klasický IS</span>
        </a>
        <p class="nav-note" title={UNOFFICIAL}>
          {UNOFFICIAL_SHORT}
        </p>
      </nav>
      <main class="main">
        {/* At the top of the view, before its header. On a phone it floats above the tab bar, so it comes last
            in the DOM there: Tab and a screen reader reach the view's header first, the card where it shows. */}
        {!phone && card}
        {/* "Přihlásit automaticky": runs whatever view is open; its banner and results sit above the view. */}
        <AutoRegister />
        <View param={route.param} navigate={navigate} />
        {active.isLinks && <IsLinks links={active.isLinks} />}
        {phone && card}
      </main>
      <Search />
      <AlertsPanel notices={notices} />
      <ProfilePanel />
    </div>
  );
}
