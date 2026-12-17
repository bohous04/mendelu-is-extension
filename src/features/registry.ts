// Each feature lives in its own folder and owns everything inside it.
// Adding a feature = one folder + one entry here.
import type { FunctionComponent } from 'preact';
import type { IsLink, IsLinksOf } from '../app/IsLinks';
import type { NavigateOptions } from '../app/route';
import { TERMS_PAGE } from '../lib/terms';

import { ScheduleView } from './schedule';
import { ExamsView } from './exams';
import { SubjectsView } from './subjects';
import { MenzaView } from './menza';
import { MapView } from './map';

/**
 * param = text after ':' in the hash (#predmety:12345); navigate switches tab and param. A link into
 * another view gets its own history entry (Back returns); opts.push asks for one within a view.
 */
export type ViewProps = { param: string | undefined; navigate: (tab: FeatureId, param?: string, opts?: NavigateOptions) => void };

export type FeatureId = 'rozvrh' | 'zkousky' | 'predmety' | 'menza' | 'mapa';

const SUBJECTS_IS_LINKS: IsLink[] = [
  { href: '/auth/student/pruchod_studiem.pl?lang=cz', label: 'E-index' },
  { href: '/auth/student/list.pl?lang=cz', label: 'Záznamník učitele' },
  // No "Přihlašování na zkoušky": the subject detail's Termíny card links it, and the Zkoušky tab's footer.
  { href: '/auth/student/odevzdavarny.pl?lang=cz', label: 'Odevzdávárny' },
  { href: '/auth/student/hodnoceni.pl?lang=cz', label: 'Úspěšnost předmětů' },
];

/** isLinks: the classic IS pages behind the view, listed under it as "V IS" (the header keeps only icon buttons). */
export const FEATURES: { id: FeatureId; label: string; View: FunctionComponent<ViewProps>; isLinks?: IsLinksOf }[] = [
  {
    id: 'rozvrh',
    label: 'Rozvrh',
    View: ScheduleView,
    isLinks: (uid) => [{ href: `/auth/katalog/rozvrhy_view.pl?rozvrh_student=${uid};zobraz=1;format=html;lang=cz`, label: 'Rozvrh' }],
  },
  { id: 'zkousky', label: 'Zkoušky', View: ExamsView, isLinks: [{ href: TERMS_PAGE, label: 'Přihlašování na zkoušky' }] },
  { id: 'predmety', label: 'Předměty', View: SubjectsView, isLinks: SUBJECTS_IS_LINKS },
  { id: 'menza', label: 'Menza', View: MenzaView },
  { id: 'mapa', label: 'Mapa', View: MapView },
];
