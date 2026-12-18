// The student's classmates lists ("Moji spolužáci", spoluzaci.pl): which lists exist per subject, and which of
// the student's seminar groups a timetable lesson belongs to. Only the student's own links are cached; the
// people themselves are loaded on demand and never stored (src/app/PeopleList.tsx).
import { personalKey, type Query } from './cache';
import { fetchIsDocument } from './is';
import { parseClassmateLinks, type ClassmateLinks } from './people';

export const classmatesQuery = (uid: string): Query<Record<string, ClassmateLinks>> => ({
  key: personalKey(uid, 'subjects:classmates:v1'),
  fetch: (signal) => fetchIsDocument('/auth/student/spoluzaci.pl?lang=cz', signal).then(parseClassmateLinks),
  fresh: 24 * 60 * 60_000,
});

const DAYS = ['ne', 'po', 'út', 'st', 'čt', 'pá', 'so'];

/**
 * The student's group whose IS label ("Cv Po 15.00-16.50 Q05") has the lesson's weekday and start time; the
 * room decides between two groups at the same time. None when no label matches: the caller then shows the
 * whole subject only, rather than guessing a group.
 */
export function groupForLesson(groups: ClassmateLinks['groups'], lesson: { date: string; start: number; room: string }) {
  const day = DAYS[new Date(`${lesson.date}T12:00:00`).getDay()];
  const at = groups.filter((g) => {
    const m = /^\S+\s+(\S+)\s+(\d{1,2})\.(\d{2})-/.exec(g.label);
    return !!m && m[1].toLowerCase() === day && Number(m[2]) * 60 + Number(m[3]) === lesson.start;
  });
  if (at.length <= 1) return at[0];
  const room = lesson.room.trim().toLowerCase();
  const inRoom = room ? at.filter((g) => g.label.toLowerCase().split(/\s+/).includes(room)) : [];
  return inRoom.length === 1 ? inRoom[0] : undefined;
}
