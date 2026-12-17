// What differs when our code runs inside the mobile app (mobile/, src/mobile/) instead of the extension.

type Mobile = { platform?: 'ios' | 'android'; openFile: (blob: Blob, name: string) => Promise<void> };
const mobile = () => (globalThis as { __isplusMobile?: Mobile }).__isplusMobile;

/** Running inside the iOS app (its bridge, as the mobile shim found it); false in the extension and on Android. */
export function isIosApp(): boolean {
  return mobile()?.platform === 'ios';
}

/** The phone's own file viewer, set up by the mobile app's shim (src/mobile/shim.ts); undefined in the extension. */
export function nativeViewer(): ((blob: Blob, name: string) => Promise<void>) | undefined {
  return mobile()?.openFile;
}
