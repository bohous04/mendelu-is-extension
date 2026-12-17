import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import manifestText from '../../src/static/manifest.json?raw';

// Read from disk: Vitest turns CSS imports (even ?raw) into empty modules.
const css = readFileSync(new URL('../../src/content/restyle.css', import.meta.url), 'utf8');

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '');

// Index of the brace that closes the block opened at `open`.
function closingBrace(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}' && --depth === 0) return i;
  }
  return -1;
}

describe('restyle.css', () => {
  const code = stripComments(css).trim();
  // Declarations only: attribute selectors like [style*="display:none"] are fine.
  const declarations = code.replace(/"[^"]*"/g, '""');

  it('is one @media screen block, so print keeps IS output', () => {
    expect(code.startsWith('@media screen {')).toBe(true);
    expect(closingBrace(code, code.indexOf('{'))).toBe(code.length - 1);
  });

  it('never hides content', () => {
    expect(declarations).not.toMatch(/display\s*:\s*none/);
    expect(declarations).not.toMatch(/visibility\s*:\s*hidden/);
    expect(declarations).not.toMatch(/opacity\s*:\s*0\s*[;!}]/);
    expect(declarations).not.toMatch(/content-visibility/);
  });

  it('has a dark scheme driven by the Vzhled setting (data-isp-theme on <html>, set by restyle.ts)', () => {
    expect(code).toMatch(/:root\[data-isp-theme="dark"\]/);
    expect(code).not.toMatch(/prefers-color-scheme/);
    expect(code).toMatch(/color-scheme: dark/);
    // The login page's light-grey panels are IS's own fixed colour, so dark needs its own rule for them.
    expect(code).toMatch(/:root\[data-isp-theme="dark"\] \.highlightbox/);
  });

  it('does not touch the layout of the timetable cells', () => {
    const rules = code.match(/[^{}]*rozvrh-(pred|cvic)[^{}]*\{[^}]*\}/g) ?? [];
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      const body = rule.slice(rule.indexOf('{'));
      // box changes are only allowed on the empty separator rows (tr.rozvrh-sep)
      if (!/rozvrh-sep/.test(rule)) expect(body).not.toMatch(/(^|[\s{;])(padding|width|height|display|position)\s*:/);
    }
  });
});

describe('manifest entry for the restyle', () => {
  const manifest = JSON.parse(manifestText) as chrome.runtime.ManifestV3;
  const entry = manifest.content_scripts?.find((c) => c.css?.includes('restyle.css'));

  it('injects before first paint on every IS page', () => {
    expect(entry?.run_at).toBe('document_start');
    expect(entry?.matches).toEqual(['https://is.mendelu.cz/*']);
    expect(entry?.js).toEqual(['restyle.js']);
  });

  it('leaves online test pages alone', () => {
    expect(entry?.exclude_matches).toContain('https://is.mendelu.cz/*/elis/ot/*');
  });
});
