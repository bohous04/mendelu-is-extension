// What differs when our code runs inside the mobile app (mobile/, src/mobile/) instead of the extension.

/** The phone's own file viewer, set up by the mobile app's shim (src/mobile/shim.ts); undefined in the extension. */
export function nativeViewer(): ((blob: Blob, name: string) => Promise<void>) | undefined {
  return (globalThis as { __isplusMobile?: { openFile: (blob: Blob, name: string) => Promise<void> } }).__isplusMobile?.openFile;
}
