// eduroam: the certificate page read from a synthetic IS page (in Chromium), what the IS guard lets reach
// it, and the profiles built for the OS.
import { afterAll, describe, expect, it } from 'vitest';
import { buildEapConfig, buildMobileconfig, certState, expiresOn, nativeEduroam, nativeResult } from '../../src/lib/eduroam';
import { assertSafeIsUrl } from '../../src/lib/is';
import { openBundle } from './browser';
import eduroam from './fixtures/eduroam-certifikat.html?raw';

it('sends the certificate page nothing but get= downloads and the language', () => {
  const u = (s: string) => new URL(`https://is.mendelu.cz/auth/wifi/certifikat.pl${s}`);
  for (const ok of ['?lang=cz', '?get=root-der;lang=cz', '?get=user-p12;lang=cz', '?get=root-pem;lang=cz']) expect(() => assertSafeIsUrl(u(ok))).not.toThrow();
  for (const bad of ['?lang=cz;gen=Vygenerovat%20certifik%C3%A1t', '?gen=1', '?get=user-p12;x=1', '?get=other;lang=cz']) expect(() => assertSafeIsUrl(u(bad))).toThrow(/certificate page/);
});

describe('eduroam profiles', () => {
  const files = { rootDer: new Uint8Array([1, 2, 3]), userP12: new Uint8Array([250, 251, 252, 253]) };

  it('builds an Apple profile: root CA, the PKCS#12 without its password, eduroam over EAP-TLS checking aleph.mendelu.cz', () => {
    let n = 0;
    const p = buildMobileconfig(files, 'xtestov', () => `uuid-${++n}`);
    expect(p).toContain('<data>AQID</data>');
    expect(p).toContain('<data>+vv8/Q==</data>');
    expect(p).toContain('<key>PayloadCertificateUUID</key><string>uuid-3</string>');
    expect(p).toContain('<key>PayloadCertificateAnchorUUID</key><array><string>uuid-2</string></array>');
    expect(p).toContain('<key>TLSTrustedServerNames</key><array><string>aleph.mendelu.cz</string></array>');
    expect(p).toContain('<key>AcceptEAPTypes</key><array><integer>13</integer></array>');
    expect(p).toContain('<key>UserName</key><string>xtestov@mendelu.cz</string>');
    expect(p).not.toContain('<key>Password</key>');
  });

  it('builds a geteduroam profile with the same credentials', () => {
    const p = buildEapConfig(files, 'xtestov');
    expect(p).toContain('<EAPIdentityProvider ID="mendelu.cz"');
    expect(p).toContain('<CA format="X.509" encoding="base64">AQID</CA>');
    expect(p).toContain('<OuterIdentity>xtestov@mendelu.cz</OuterIdentity>');
    expect(p).toContain('<ClientCertificate format="PKCS12" encoding="base64">+vv8/Q==</ClientCertificate>');
    expect(p).toContain('<ServerID>aleph.mendelu.cz</ServerID>');
    expect(p).not.toContain('Passphrase');
  });

  it('counts 366 days of validity from the day the certificate was made', () => {
    expect(expiresOn('2026-09-03')).toBe('2027-09-04');
  });

  it('hands the phone the PKCS#12, its password, the root CA and how to check the server', () => {
    expect(nativeEduroam(files, 'abc.def', 'xtestov')).toEqual({
      ssid: 'eduroam',
      p12: '+vv8/Q==',
      password: 'abc.def',
      ca: 'AQID',
      identity: 'xtestov@mendelu.cz',
      serverName: 'aleph.mendelu.cz',
      domain: 'mendelu.cz',
    });
  });
});

describe('certificate expiry', () => {
  it('is fine until 30 days before its last day, then warns, and is expired from the day after', () => {
    expect(certState('2026-09-03', '2027-08-05')).toEqual({ until: '2027-09-04', daysLeft: 30, state: 'ok' });
    expect(certState('2026-09-03', '2027-08-06')).toEqual({ until: '2027-09-04', daysLeft: 29, state: 'soon' });
    expect(certState('2026-09-03', '2027-09-04')).toEqual({ until: '2027-09-04', daysLeft: 0, state: 'soon' });
    expect(certState('2026-09-03', '2027-09-05')).toEqual({ until: '2027-09-04', daysLeft: -1, state: 'expired' });
  });
});

describe('result of the phone setup', () => {
  it('takes only the results the panel knows how to explain', () => {
    for (const r of ['saved', 'already', 'cancelled', 'failed', 'connected']) expect(nativeResult({ result: r })).toBe(r);
    expect(() => nativeResult({ result: 'maybe' })).toThrow(/neznámý výsledek/);
    expect(() => nativeResult(null)).toThrow(/neznámý výsledek/);
  });
});

const b = await openBundle('src/lib/eduroam.ts');
afterAll(() => (typeof b === 'string' ? undefined : b.close()));

describe.skipIf(typeof b === 'string')('certificate page in Chromium', () => {
  const bundle = () => b as Exclude<typeof b, string>;

  it('reads login, date and password; none when IS has no certificate', async () => {
    expect(await bundle().parse('parseCertPage', eduroam)).toEqual({ login: 'xtestov', cert: { made: '2026-09-03', password: 'abc.def.1.ghi' } });
    const without = eduroam.replace(/<hr class="uisseparator"\/>V&nbsp;tomto okamžiku.*<\/ul>/, '');
    expect(await bundle().parse('parseCertPage', without)).toEqual({ login: 'xtestov', cert: null });
  });
});
