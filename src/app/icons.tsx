// Navigation icons (stroke, currentColor). Keyed by feature id; a feature without one shows text only.
import type { JSX } from 'preact';

const Svg = ({ children }: { children: JSX.Element | JSX.Element[] }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const NAV_ICONS: Record<string, () => JSX.Element> = {
  rozvrh: () => (
    <Svg>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
      <path d="M8 14h3" />
    </Svg>
  ),
  zkousky: () => (
    <Svg>
      <path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1z" />
      <path d="M16 5h2a1.5 1.5 0 0 1 1.5 1.5v12A1.5 1.5 0 0 1 18 20H6a1.5 1.5 0 0 1-1.5-1.5v-12A1.5 1.5 0 0 1 6 5h2" />
      <path d="M9 13l2 2 4-4" />
    </Svg>
  ),
  predmety: () => (
    <Svg>
      <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z" />
      <path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3" />
      <path d="M9 7.5h6" />
    </Svg>
  ),
  menza: () => (
    <Svg>
      <path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10" />
      <path d="M17 21V3c-2 1.5-3 4-3 7v3h3" />
    </Svg>
  ),
  mapa: () => (
    <Svg>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.4" />
    </Svg>
  ),
};

export const ClassicIcon = () => (
  <Svg>
    <path d="M14 4h6v6M20 4l-8 8" />
    <path d="M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
  </Svg>
);

/** Vzhled: half-filled circle (follows the system), sun (light), moon (dark). */
export const THEME_ICONS = {
  system: () => (
    <Svg>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" />
    </Svg>
  ),
  light: () => (
    <Svg>
      <circle cx="12" cy="12" r="3.8" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
    </Svg>
  ),
  dark: () => (
    <Svg>
      <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z" />
    </Svg>
  ),
};

/** "Dovést": the navigation's arrow, the same in Rozvrh, Zkoušky and on the map. */
export const NavIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 11l18-8-8 18-2-8z" />
  </svg>
);

/** Profil and Upozornění: rows of the side nav, icon buttons in a phone's header. */
export const ProfileIcon = () => (
  <Svg>
    <circle cx="12" cy="8.5" r="3.5" />
    <path d="M5 20a7 7 0 0 1 14 0" />
  </Svg>
);
export const BellIcon = () => (
  <Svg>
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </Svg>
);

/** A link that leaves for a page of the classic IS. */
export const OutIcon = () => (
  <svg class="out-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M8 6h10v10M18 6L6 18" />
  </svg>
);

/** The product mark (Mřížka): a week's grid whose middle row and column form a plus. Same geometry and
    colours as the extension and app icons drawn by scripts/icons.mjs. */
export const BrandMark = () => (
  <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="7" fill="#1c1c1c" />
    {[0, 1, 2].flatMap((r) =>
      [0, 1, 2].map((c) => (
        <rect key={`${r}${c}`} x={5 + c * 7.8} y={5 + r * 7.8} width="6.4" height="6.4" rx="1.5" fill={r === 1 || c === 1 ? '#79be15' : '#3a3d3f'} />
      )),
    )}
  </svg>
);
