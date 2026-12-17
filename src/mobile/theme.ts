// The native chrome (status bar, backgrounds, native pickers) follows the dashboard's Vzhled setting
// through the bridge op theme.set (mobile/BRIDGE.md): null follows the system.
import { readThemePref, watchScheme, type ThemePref, type ThemeWindow } from '../lib/theme';
import type { Call } from './bridge';

export function followTheme(call: Call, w: ThemeWindow = window): () => void {
  let sent: ThemePref | undefined;
  return watchScheme(() => {
    const pref = readThemePref(w);
    // watchScheme also fires on system scheme changes, which the native side follows by itself.
    if (pref === sent) return;
    sent = pref;
    call('theme.set', { scheme: pref === 'system' ? null : pref }).catch((e) => console.error('IS Mendelu+: vzhled aplikace se nepodařilo nastavit.', e));
  }, w);
}
