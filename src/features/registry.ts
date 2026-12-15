// Each feature lives in its own folder and owns everything inside it.
// Adding a feature = one folder + one entry here.
import type { FunctionComponent } from 'preact';
import { ScheduleView } from './schedule';
import { ExamsView } from './exams';
import { SubjectsView } from './subjects';
import { MenzaView } from './menza';

export type FeatureId = 'rozvrh' | 'zkousky' | 'predmety' | 'menza';

export const FEATURES: { id: FeatureId; label: string; View: FunctionComponent }[] = [
  { id: 'rozvrh', label: 'Rozvrh', View: ScheduleView },
  { id: 'zkousky', label: 'Zkoušky', View: ExamsView },
  { id: 'predmety', label: 'Předměty', View: SubjectsView },
  { id: 'menza', label: 'Menza', View: MenzaView },
];
