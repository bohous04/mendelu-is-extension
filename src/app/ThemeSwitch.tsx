// The Vzhled setting. A native <select>, so a phone shows its own picker and no popup code is needed:
// a row in the side nav, and one in Profil's Nastavení (the only one on a phone, where the nav is the bottom tab bar).
import { useEffect, useState } from 'preact/hooks';
import { readThemePref, setThemePref, THEME_PREFS, watchScheme, type ThemePref } from '../lib/theme';
import { THEME_ICONS } from './icons';

export function ThemeSwitch() {
  const [pref, setPref] = useState<ThemePref>(() => readThemePref());
  // Another switch (nav or header) or another tab may change it.
  useEffect(() => watchScheme(() => setPref(readThemePref())), []);
  const Icon = THEME_ICONS[pref];
  const label = THEME_PREFS.find((p) => p.value === pref)!.label;
  return (
    <label class="theme-switch" title={`Vzhled: ${label.toLowerCase()}`}>
      <Icon />
      <span class="theme-switch-label">Vzhled</span>
      <select
        aria-label="Vzhled"
        value={pref}
        onChange={(e) => {
          const select = e.currentTarget;
          try {
            setThemePref(select.value as ThemePref);
          } catch (err) {
            console.error('IS Mendelu+: nastavení vzhledu se nepodařilo uložit.', err);
            select.value = readThemePref();
          }
        }}
      >
        {THEME_PREFS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
    </label>
  );
}
