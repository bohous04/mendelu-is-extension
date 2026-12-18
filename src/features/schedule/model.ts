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

/** A registered exam / credit / test term in the calendar. IS gives only its start; we never make up an end. */
export type ExamEvent = {
  kind: 'exam';
  termId: string;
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
  /** Prague wall time 'YYYY-MM-DDTHH:mm'. */
  deregisterBy?: string;
  /** IS's page of the people registered for the term (src/lib/terms.ts termPeopleUrl), and how many others are on it. */
  peopleHref?: string;
  others?: number;
};

export type CalEvent = Lesson | ExamEvent;

export type TeachingWeek = { week: number; from: DateKey; to: DateKey };


export const eventKey = (e: CalEvent) => (e.kind === 'exam' ? `t${e.termId}` : `l${e.id}-${e.date}`);
