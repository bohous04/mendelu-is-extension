// What differs when our code runs inside the mobile app (mobile/, src/mobile/) instead of the extension.

import type { NativeEduroam, NativeResult } from './eduroam';

/** The phone saves the eduroam network itself (bridge ops eduroam.*, mobile/BRIDGE.md). */
export type NativeWifi = { available(): Promise<boolean>; install(args: NativeEduroam): Promise<NativeResult> };

/** The app's WebISKAM login window (bridge op webiskam.login): `done` once WebISKAM let the student in. */
export type NativeWebiskamLogin = () => Promise<'done' | 'cancelled'>;

type Mobile = {
  platform?: 'ios' | 'android';
  demo: boolean;
  openFile: (blob: Blob, name: string) => Promise<void>;
  eduroam: NativeWifi;
  webiskamLogin: NativeWebiskamLogin;
};
const mobile = () => (globalThis as { __isplusMobile?: Mobile }).__isplusMobile;

/** Running inside the iOS app (its bridge, as the mobile shim found it); false in the extension and on Android. */
export function isIosApp(): boolean {
  return mobile()?.platform === 'ios';
}

/** The phone's own file viewer, set up by the mobile app's shim (src/mobile/shim.ts); undefined in the extension. */
export function nativeViewer(): ((blob: Blob, name: string) => Promise<void>) | undefined {
  return mobile()?.openFile;
}

/** The app's own eduroam setup; undefined in the extension. */
export function nativeWifi(): NativeWifi | undefined {
  return mobile()?.eduroam;
}

/** The app's own WebISKAM login; undefined in the extension (a link to a new tab there). */
export function nativeWebiskamLogin(): NativeWebiskamLogin | undefined {
  return mobile()?.webiskamLogin;
}

/**
 * The apps' demo mode (src/mobile/demo/): invented data, nothing sent to IS. Actions that would change something in IS
 * are switched off there with a short note; false in the extension.
 */
export function isDemo(): boolean {
  return mobile()?.demo === true;
}
