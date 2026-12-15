import type { DateKey } from './time';

/** `short` is IS's "J. Novák" form, shown where a full name with titles does not fit. */
export type Person = { name: string; short?: string; id?: string };

/** One dated timetable occurrence, as IS lists it (free days and odd/even weeks already applied). */
export type Lesson = {
  kind: 'lecture' | 'seminar' | 'consultation';
  /** IS id of this one dated occurrence. */
  id: string;
  date: DateKey;
  start: number;
  end: number;
  subjectId: string;
  code: string;
  name: string;
  room: string;
  roomId?: string;
  /** Set only when the lesson is outside the student's home campus. */
  campus?: string;
  teachers: Person[];
  /** IS study and period ids; the teaching-weeks page needs them. */
  studyId?: string;
  periodId?: string;
};

/** A registered exam / credit / test term. IS gives only its start; we never make up an end. */
export type ExamTerm = {
  kind: 'exam';
  termId?: string;
  date: DateKey;
  start: number;
  subjectId?: string;
  code: string;
  name: string;
  /** IS "Druh", e.g. "zkouška", "zápočet - průběžný", "průběžný test 1". */
  type: string;
  /** IS "forma", e.g. "písemná". */
  form?: string;
  room: string;
  roomId?: string;
  teacher?: Person;
  /** "60/75" */
  occupancy?: string;
  /** "15.12.2026 12:00" as IS writes it. */
  deregisterBy?: string;
};

export type CalEvent = Lesson | ExamTerm;

export type TeachingWeek = { week: number; from: DateKey; to: DateKey };

export type FolderDoc = { name: string; comment?: string; author?: string; date?: DateKey; href?: string; mime?: string };
export type Folder = { docs: FolderDoc[]; total: number; subfolders: { name: string; id: string }[] };

export const eventKey = (e: CalEvent) => (e.kind === 'exam' ? `t${e.termId ?? `${e.code}-${e.date}-${e.start}`}` : `l${e.id}-${e.date}`);
