// Each feature lives in its own folder and owns everything inside it.
// Adding a feature = one folder + one entry here.
import type { FunctionComponent } from 'preact';

import { ScheduleView } from './schedule';
import { ExamsView } from './exams';
import { SubjectsView } from './subjects';
import { MenzaView } from './menza';
import { MapView } from './map';

/** param = text after ':' in the hash (#predmety:12345); navigate switches tab and param. */
export type ViewProps = { param: string | undefined; navigate: (tab: FeatureId, param?: string) => void };

export type FeatureId = 'rozvrh' | 'zkousky' | 'predmety' | 'menza' | 'mapa';

export const FEATURES: { id: FeatureId; label: string; View: FunctionComponent<ViewProps> }[] = [
  { id: 'rozvrh', label: 'Rozvrh', View: ScheduleView },
  { id: 'zkousky', label: 'Zkoušky', View: ExamsView },
  { id: 'predmety', label: 'Předměty', View: SubjectsView },
  { id: 'menza', label: 'Menza', View: MenzaView },
  { id: 'mapa', label: 'Mapa', View: MapView },
];
