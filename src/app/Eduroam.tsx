// Wi-Fi eduroam setup (#eduroam), per device: the certificate IS holds for the student (read from IS's
// page while the panel is open), its password to copy, and the shortest steps. Mac, iPhone and Windows get
// one file built from IS's certificate (src/lib/eduroam.ts); Android and Linux follow the university's own
// guide with IS's files. A certificate is made only in IS, by the student: this panel links there.
import { useEffect, useState } from 'preact/hooks';
import { buildEapConfig, buildMobileconfig, CERT_FILES, CERT_PAGE, DOMAIN, expiresOn, fetchCertFiles, fetchCertPage, identity, VALID_DAYS, type CertPage } from '../lib/eduroam';
import { isIosApp } from '../lib/platform';
import { save } from './Files';
import { CopyRow, errorText } from './Panel';

export const EDUROAM_HASH = '#eduroam';

type Device = 'mac' | 'windows' | 'ios' | 'android' | 'linux';

const DEVICES: { id: Device; label: string }[] = [
  { id: 'mac', label: 'Mac' },
  { id: 'windows', label: 'Windows' },
  { id: 'ios', label: 'iPhone' },
  { id: 'android', label: 'Android' },
  { id: 'linux', label: 'Linux' },
];

/** The university's guides with pictures (eduroam.mendelu.cz), for when a step here is not enough. */
const GUIDES: Record<Device, string> = {
  mac: 'https://eduroam.mendelu.cz/navody-k-instalaci/navody-pro-apple/35001-navod-pro-macos-ventura',
  windows: 'https://eduroam.mendelu.cz/navody-k-instalaci/navody-pro-windows/34430-navod-pro-windows-11',
  ios: 'https://eduroam.mendelu.cz/navody-k-instalaci/navody-pro-apple/33652-navod-pro-ios-15',
  android: 'https://eduroam.mendelu.cz/navody-k-instalaci/navody-pro-android/35560-navod-pro-android-13',
  linux: 'https://eduroam.mendelu.cz/navody-k-instalaci/navody-pro-linux/36872-navod-pro-ubuntu-24-10-a-mint-22-1',
};

/** The device this page runs on, to preselect it; iPadOS says Mac but has touch. */
export function thisDevice(ua = navigator.userAgent, touch = navigator.maxTouchPoints): Device | undefined {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Macintosh|Mac OS X/.test(ua)) return 'mac';
  if (/Windows/.test(ua)) return 'windows';
  if (/Linux|X11|CrOS/.test(ua)) return 'linux';
  return undefined;
}

const czDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d}. ${m}. ${y}`;
};

export function Eduroam() {
  const [page, setPage] = useState<{ data?: CertPage; error?: string }>({});
  const here = thisDevice();
  const [device, setDevice] = useState<Device | undefined>(here);
  useEffect(() => {
    const ctl = new AbortController();
    fetchCertPage(ctl.signal).then(
      (data) => ctl.signal.aborted || setPage({ data }),
      (e) => ctl.signal.aborted || setPage({ error: errorText(e) }),
    );
    return () => ctl.abort();
  }, []);

  const isLink = (
    <a class="pf-link" href={CERT_PAGE} target="_blank" rel="noopener">
      Certifikát v IS ↗
    </a>
  );
  if (page.error)
    return (
      <p class="pf-err">
        Stránku certifikátu nejde načíst: {page.error} {isLink}
      </p>
    );
  if (!page.data) return <p class="pf-note">Načítám tvůj certifikát z IS…</p>;
  const { login, cert } = page.data;
  if (!cert)
    return (
      <>
        <p class="pf-note">
          Na eduroam potřebuješ certifikát z IS a ten zatím nemáš. Vytvoř si ho v IS tlačítkem „Vygenerovat certifikát“ (platí {VALID_DAYS} dní) a pak se sem vrať.
        </p>
        <a class="btn" href={CERT_PAGE}>
          Otevřít certifikát v IS
        </a>
      </>
    );
  const until = expiresOn(cert.made);
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const expired = until < today;
  return (
    <>
      <p class={expired ? 'pf-err' : 'pf-note'}>
        {expired
          ? `Tvůj certifikát z ${czDate(cert.made)} vypršel ${czDate(until)}. Vytvoř si v IS nový a zařízení nastav znovu.`
          : `Certifikát z ${czDate(cert.made)}, platí do ${czDate(until)}. Nový si vytvoříš v IS.`}{' '}
        {isLink}
      </p>
      <ul class="pf-list">
        <CopyRow label="Heslo certifikátu" value={cert.password} />
      </ul>
      <div class="ed-devices" role="radiogroup" aria-label="Zařízení">
        {DEVICES.map((d) => (
          <button key={d.id} type="button" role="radio" aria-checked={device === d.id} class="ed-device" onClick={() => setDevice(d.id)}>
            {d.label}
          </button>
        ))}
      </div>
      {device && device !== here && <p class="pf-note">Tohle udělej na tom zařízení: otevři tam IS Mendelu+ nebo is.mendelu.cz.</p>}
      {device && <Steps device={device} login={login} />}
      {device && (
        <p class="pf-note">
          <a class="pf-link" href={GUIDES[device]} target="_blank" rel="noopener">
            Návod univerzity s obrázky ↗
          </a>
        </p>
      )}
    </>
  );
}

/** The built profile for Apple devices or geteduroam: IS's two files fetched on this click, then saved. */
function ProfileButton({ kind, login }: { kind: 'apple' | 'eap'; login: string }) {
  const [state, setState] = useState<{ step: 'idle' | 'run' | 'done' } | { step: 'failed'; message: string }>({ step: 'idle' });
  const name = kind === 'apple' ? 'eduroam-mendelu.mobileconfig' : 'eduroam-mendelu.eap-config';
  const run = async () => {
    setState({ step: 'run' });
    try {
      const files = await fetchCertFiles();
      const blob =
        kind === 'apple'
          ? new Blob([buildMobileconfig(files, login)], { type: 'application/x-apple-aspen-config' })
          : new Blob([buildEapConfig(files, login)], { type: 'application/eap-config' });
      const url = URL.createObjectURL(blob);
      save(url, name);
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setState({ step: 'done' });
    } catch (e) {
      setState({ step: 'failed', message: errorText(e) });
    }
  };
  return (
    <>
      <button type="button" class="btn btn-primary" disabled={state.step === 'run'} onClick={run}>
        {state.step === 'run' ? 'Připravuji profil…' : state.step === 'done' ? 'Staženo, stáhnout znovu' : 'Stáhnout profil'}
      </button>
      {state.step === 'failed' && <p class="pf-err">Profil se nepodařilo připravit: {state.message}</p>}
    </>
  );
}

const FileLink = ({ href, children }: { href: string; children: string }) => (
  <a class="btn" href={href}>
    {children}
  </a>
);

function Steps({ device, login }: { device: Device; login: string }) {
  const id = identity(login);
  switch (device) {
    case 'mac':
      return (
        <ol class="ed-steps">
          <li>
            <ProfileButton kind="apple" login={login} />
          </li>
          <li>Otevři stažený soubor. V Nastavení systému najdi Profily (hledej „profil“), otevři „MENDELU eduroam“ a klikni na Instalovat.</li>
          <li>Na dotaz zadej heslo certifikátu (nahoře) a heslo k Macu.</li>
          <li>Ve škole se připoj k síti eduroam.</li>
        </ol>
      );
    case 'ios':
      return isIosApp() ? (
        <ol class="ed-steps">
          <li>
            <ProfileButton kind="apple" login={login} />
          </li>
          <li>Vyber Uložit do Souborů. V aplikaci Soubory na profil klepni.</li>
          <li>Nastavení → Stažený profil → Instalovat. Zadej kód telefonu a heslo certifikátu (nahoře).</li>
          <li>Ve škole se připoj k síti eduroam.</li>
        </ol>
      ) : (
        <ol class="ed-steps">
          <li>Na iPhonu otevři is.mendelu.cz v Safari (v jiném prohlížeči to nejde), přihlas se a otevři Certifikát bezdrátové sítě (eduroam).</li>
          <li>Stáhni uživatelský certifikát PKCS#12 a nainstaluj ho v Nastavení → Stažený profil. Zadej heslo certifikátu (nahoře).</li>
          <li>
            Wi-Fi → eduroam: Režim EAP-TLS, Identita {id}, pak Důvěřovat.
          </li>
        </ol>
      );
    case 'windows':
      return (
        <ol class="ed-steps">
          <li>
            Jednou si nainstaluj aplikaci{' '}
            <a class="pf-link" href="https://www.geteduroam.app/" target="_blank" rel="noopener">
              geteduroam ↗
            </a>
            .
          </li>
          <li>
            <ProfileButton kind="eap" login={login} />
          </li>
          <li>V geteduroam klikni na ··· a vyber Load .eap-config file. Vyber stažený soubor.</li>
          <li>Na dotaz zadej heslo certifikátu (nahoře). Ve škole se připoj k síti eduroam.</li>
        </ol>
      );
    case 'android':
      return (
        <>
          <ol class="ed-steps">
            <li>
              <span class="ed-files">
                <FileLink href={CERT_FILES.rootDer}>Kořenový certifikát</FileLink>
                <FileLink href={CERT_FILES.userP12}>Tvůj certifikát</FileLink>
              </span>
            </li>
            <li>Nastavení → hledej „certifikát“ → Instalovat certifikáty → Certifikát Wi-Fi. Nainstaluj kořenový (.crt), pak svůj (.p12) s heslem certifikátu (nahoře).</li>
            <li>Wi-Fi → eduroam: metoda TLS, certifikát CA ten kořenový, doména a identita níž, uživatelský certifikát ten tvůj.</li>
          </ol>
          <ul class="pf-list">
            <CopyRow label="Doména" value={DOMAIN} />
            <CopyRow label="Identita" value={id} />
          </ul>
        </>
      );
    case 'linux':
      return (
        <>
          <ol class="ed-steps">
            <li>
              <span class="ed-files">
                <FileLink href={CERT_FILES.rootPem}>Kořenový certifikát</FileLink>
                <FileLink href={CERT_FILES.userP12}>Tvůj certifikát</FileLink>
              </span>
            </li>
            <li>Wi-Fi eduroam: zabezpečení WPA2/WPA3 Enterprise, ověření TLS, identita a doména níž.</li>
            <li>Certifikát CA: kořenový. Uživatelský certifikát i soukromý klíč: tvůj .p12, heslo klíče je heslo certifikátu (nahoře).</li>
          </ol>
          <ul class="pf-list">
            <CopyRow label="Identita" value={id} />
            <CopyRow label="Doména" value={DOMAIN} />
          </ul>
        </>
      );
  }
}
