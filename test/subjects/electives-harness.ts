// Bundled into Chromium by electives.test.ts: the parser, and the lookup with IS answered from a map of path → page.
import { loadElectives } from '../../src/features/subjects/electives';
import type { StudyPlan } from '../../src/features/subjects/plan-parse';

export { parseFacultySubjects } from '../../src/features/subjects/electives';

/** The result (or the error's message) and every page read for it; `faculties`: subject id → its faculty's id. */
export async function electivesWith(pages: Record<string, string>, faculties: Record<string, string>, plan: StudyPlan, type: 'ZS' | 'LS', today: string) {
  const reads: string[] = [];
  const load = {
    doc: async (path: string) => {
      reads.push(path);
      if (!(path in pages)) throw new Error(`no page for ${path}`);
      return new DOMParser().parseFromString(pages[path], 'text/html');
    },
    facultyOf: async (id: string) => (reads.push(id), faculties[id]),
  };
  return loadElectives(load, plan, type, today).then((ok) => ({ ok, error: '', reads }), (e: Error) => ({ ok: undefined, error: e.message, reads }));
}
