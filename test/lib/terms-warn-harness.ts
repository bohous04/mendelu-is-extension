// Parses a term list in Chromium and returns what it logged with console.warn (see registration.test.ts).
import { parseTermList } from '../../src/lib/terms';

export function warningsFor(html: string): string[] {
  const out: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => void out.push(args.map(String).join(' '));
  try {
    parseTermList(new DOMParser().parseFromString(html, 'text/html'));
  } finally {
    console.warn = original;
  }
  return out;
}
