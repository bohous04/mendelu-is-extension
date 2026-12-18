// Wi-Fi eduroam at MENDELU: EAP-TLS with a personal certificate from IS ("Certifikát bezdrátové sítě",
// /auth/wifi/certifikat.pl). The page shows whether a certificate exists, its date, the password of its
// PKCS#12 file and download links; a new one is made only by the page's own POST form, in IS, by the
// student (this code never sends it). Server and identity as the university's own guides give them
// (eduroam.mendelu.cz, checked 2026-12-18): the RADIUS server presents aleph.mendelu.cz (macOS guide),
// Android validates the domain mendelu.cz with identity <login>@mendelu.cz.
//
// For Apple devices and the geteduroam app (Windows) one file sets everything up; it is built here from the
// two IS files (root CA and the student's PKCS#12), fetched only on the student's click and never stored.
// The PKCS#12 stays encrypted with IS's password: the system asks for it on install.
// In the phone apps the same two files and the password go to the system instead (nativeEduroam), which saves the network.
import { fetchIsBlob, fetchIsDocument, IsPageError } from './is';

export const CERT_PAGE = '/auth/wifi/certifikat.pl?lang=cz';
/** IS's downloads of the existing certificate (GET, they change nothing). */
export const CERT_FILES = {
  rootDer: '/auth/wifi/certifikat.pl?get=root-der;lang=cz',
  rootPem: '/auth/wifi/certifikat.pl?get=root-pem;lang=cz',
  userP12: '/auth/wifi/certifikat.pl?get=user-p12;lang=cz',
};
/**
 * The RADIUS server's certificate name the university's macOS guide tells the student to trust
 * (eduroam.mendelu.cz, "Návod pro macOS Ventura"); the Android guide checks the domain mendelu.cz instead.
 */
export const SERVER_NAME = 'aleph.mendelu.cz';
export const DOMAIN = 'mendelu.cz';
/** The EAP identity the university's guides give: the IS login at the realm. */
export const identity = (login: string) => `${login}@${DOMAIN}`;
/** IS: a certificate is valid this many days from when it was made. */
export const VALID_DAYS = 366;
/** From this many days before its end the panel warns that the certificate runs out. */
export const WARN_DAYS = 30;
export const SSID = 'eduroam';

/** cert: null when IS has none for the student yet. made: ISO date. */
export type CertPage = { login: string; cert: { made: string; password: string } | null };

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

export function parseCertPage(doc: Document): CertPage {
  const main = doc.querySelector('#stranka');
  if (!main) throw new IsPageError('Stránka certifikátu eduroam nerozpoznána');
  const text = norm(main.textContent);
  const login = [...main.querySelectorAll('b')].find((b) => /pro uživatele\s*$/.test(norm(b.previousSibling?.textContent)))?.textContent?.trim();
  if (!login) throw new IsPageError('Na stránce certifikátu chybí login');
  const made = text.match(/existuje certifikát ze dne (\d{1,2})\. ?(\d{1,2})\. ?(\d{4})/);
  if (!made) {
    if (main.querySelector('a[href*="get=user-p12"]')) throw new IsPageError('Certifikát v IS je, ale jeho datum nerozpoznávám');
    return { login, cert: null };
  }
  const password = norm([...main.querySelectorAll('b')].find((b) => /použijte prosím heslo\s*$/.test(norm(b.previousSibling?.textContent)))?.textContent);
  if (!password) throw new IsPageError('Na stránce certifikátu chybí jeho heslo');
  if (!main.querySelector('a[href*="get=user-p12"]') || !main.querySelector('a[href*="get=root-der"]')) throw new IsPageError('Na stránce certifikátu chybí odkazy ke stažení');
  const iso = `${made[3]}-${made[2].padStart(2, '0')}-${made[1].padStart(2, '0')}`;
  return { login, cert: { made: iso, password } };
}

/** The last day the certificate made on `made` (ISO) works, as an ISO date. */
export function expiresOn(made: string): string {
  const d = new Date(`${made}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + VALID_DAYS);
  return d.toISOString().slice(0, 10);
}

export type CertState = { until: string; daysLeft: number; state: 'ok' | 'soon' | 'expired' };

/** How the certificate made on `made` stands on `today` (both ISO dates): its last day and how many days are left. */
export function certState(made: string, today: string): CertState {
  const until = expiresOn(made);
  const daysLeft = Math.round((Date.parse(`${until}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  return { until, daysLeft, state: daysLeft < 0 ? 'expired' : daysLeft < WARN_DAYS ? 'soon' : 'ok' };
}

export const fetchCertPage = (signal: AbortSignal) => fetchIsDocument(CERT_PAGE, signal, { cache: 'no-store' }).then(parseCertPage);

export type CertFiles = { rootDer: Uint8Array; userP12: Uint8Array };

/**
 * The root CA and the student's PKCS#12 from IS: only from the student's click. no-store: IS sends them without
 * Cache-Control, and the private key must not stay in the browser's disk cache.
 */
export async function fetchCertFiles(signal?: AbortSignal): Promise<CertFiles> {
  const get = async (path: string) => new Uint8Array(await (await fetchIsBlob(path, signal, { cache: 'no-store' })).arrayBuffer());
  const [rootDer, userP12] = await Promise.all([get(CERT_FILES.rootDer), get(CERT_FILES.userP12)]);
  if (!rootDer.length || !userP12.length) throw new IsPageError('IS poslal prázdný soubor certifikátu');
  return { rootDer, userP12 };
}

function base64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * What the app's native side needs to save the network itself (bridge op eduroam.install, mobile/BRIDGE.md):
 * the PKCS#12 and the root CA as base64, the PKCS#12's password, the identity and how the server is checked
 * (iOS by its certificate name, Android by the domain).
 */
export type NativeEduroam = { ssid: string; p12: string; password: string; ca: string; identity: string; serverName: string; domain: string };

export function nativeEduroam(files: CertFiles, password: string, login: string): NativeEduroam {
  return { ssid: SSID, p12: base64(files.userP12), password, ca: base64(files.rootDer), identity: identity(login), serverName: SERVER_NAME, domain: DOMAIN };
}

/** How the phone's own setup ended (eduroam.install's `result`); `connected`: it is on eduroam now, so the network cannot be replaced. */
export const NATIVE_RESULTS = ['saved', 'already', 'cancelled', 'failed', 'connected'] as const;
export type NativeResult = (typeof NATIVE_RESULTS)[number];

export function nativeResult(value: unknown): NativeResult {
  const result = (value as { result?: unknown } | null)?.result;
  if (!NATIVE_RESULTS.includes(result as NativeResult)) throw new Error(`Aplikace vrátila neznámý výsledek: ${String(result)}`);
  return result as NativeResult;
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const PROFILE_ID = 'cz.bohous04.isplus.eduroam';
const PROFILE_NAME = 'MENDELU eduroam';

/** An Apple configuration profile (macOS, iOS): the root CA, the student's PKCS#12 and the eduroam network (EAP-TLS). */
export function buildMobileconfig(files: CertFiles, login: string, uuid: () => string = () => crypto.randomUUID()): string {
  const [top, ca, p12, wifi] = [uuid(), uuid(), uuid(), uuid()];
  const data = (b: Uint8Array) => `<data>${base64(b)}</data>`;
  const str = (s: string) => `<string>${xml(s)}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadType</key>${str('Configuration')}
  <key>PayloadVersion</key><integer>1</integer>
  <key>PayloadIdentifier</key>${str(PROFILE_ID)}
  <key>PayloadUUID</key>${str(top)}
  <key>PayloadDisplayName</key>${str(PROFILE_NAME)}
  <key>PayloadOrganization</key>${str('IS Mendelu+')}
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadType</key>${str('com.apple.security.root')}
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadIdentifier</key>${str(`${PROFILE_ID}.ca`)}
      <key>PayloadUUID</key>${str(ca)}
      <key>PayloadDisplayName</key>${str('MENDELU – kořenový certifikát')}
      <key>PayloadContent</key>${data(files.rootDer)}
    </dict>
    <dict>
      <key>PayloadType</key>${str('com.apple.security.pkcs12')}
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadIdentifier</key>${str(`${PROFILE_ID}.identity`)}
      <key>PayloadUUID</key>${str(p12)}
      <key>PayloadDisplayName</key>${str('eduroam – tvůj certifikát')}
      <key>PayloadContent</key>${data(files.userP12)}
    </dict>
    <dict>
      <key>PayloadType</key>${str('com.apple.wifi.managed')}
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadIdentifier</key>${str(`${PROFILE_ID}.wifi`)}
      <key>PayloadUUID</key>${str(wifi)}
      <key>PayloadDisplayName</key>${str('eduroam')}
      <key>SSID_STR</key>${str(SSID)}
      <key>AutoJoin</key><true/>
      <key>EncryptionType</key>${str('WPA')}
      <key>PayloadCertificateUUID</key>${str(p12)}
      <key>EAPClientConfiguration</key>
      <dict>
        <key>AcceptEAPTypes</key><array><integer>13</integer></array>
        <key>UserName</key>${str(identity(login))}
        <key>PayloadCertificateAnchorUUID</key><array>${str(ca)}</array>
        <key>TLSTrustedServerNames</key><array>${str(SERVER_NAME)}</array>
        <key>TLSAllowTrustExceptions</key><false/>
      </dict>
    </dict>
  </array>
</dict>
</plist>
`;
}

/** An eduroam CAT profile (.eap-config) for the geteduroam app: EAP-TLS with the root CA and the student's PKCS#12. */
export function buildEapConfig(files: CertFiles, login: string): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<EAPIdentityProviderList xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="eap-metadata.xsd">
  <EAPIdentityProvider ID="${DOMAIN}" namespace="urn:RFC4282:realm" version="1">
    <AuthenticationMethods>
      <AuthenticationMethod>
        <EAPMethod><Type>13</Type></EAPMethod>
        <ServerSideCredential>
          <CA format="X.509" encoding="base64">${base64(files.rootDer)}</CA>
          <ServerID>${SERVER_NAME}</ServerID>
        </ServerSideCredential>
        <ClientSideCredential>
          <OuterIdentity>${xml(identity(login))}</OuterIdentity>
          <ClientCertificate format="PKCS12" encoding="base64">${base64(files.userP12)}</ClientCertificate>
        </ClientSideCredential>
      </AuthenticationMethod>
    </AuthenticationMethods>
    <CredentialApplicability>
      <IEEE80211><SSID>${SSID}</SSID><MinRSNProto>CCMP</MinRSNProto></IEEE80211>
    </CredentialApplicability>
    <ProviderInfo><DisplayName>${PROFILE_NAME}</DisplayName></ProviderInfo>
  </EAPIdentityProvider>
</EAPIdentityProviderList>
`;
}
