// "V IS" at the end of a view: the classic IS pages behind what the view shows. One place for them on
// every tab that has some (registry.ts), so the page header holds only icon buttons.
import { useStudentUid } from '../lib/student';
import { OutIcon } from './icons';

export type IsLink = { href: string; label: string };

/** Fixed links, or links built from the student's IS id (Rozvrh's page needs it). */
export type IsLinksOf = IsLink[] | ((uid: string) => IsLink[]);

/** Links built from the IS id show once the id is known; fixed ones right away. */
export function IsLinks({ links }: { links: IsLinksOf }) {
  const { uid } = useStudentUid();
  const list = typeof links === 'function' ? (uid ? links(uid) : undefined) : links;
  if (!list) return null;
  return (
    <section class="is-links" aria-label="V IS">
      <h2 class="is-links-title">V IS</h2>
      <ul class="is-links-list">
        {list.map((l) => (
          <li key={l.href}>
            <a class="is-link" href={l.href}>
              {l.label}
              <OutIcon />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
