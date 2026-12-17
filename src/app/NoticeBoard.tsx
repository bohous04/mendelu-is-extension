// "Oznámení a vývěska" under the timetable: the IS notices the student dismissed from the floating card (so
// they can be read again; the visible ones are only in the card) and the newest unread posts of the IS notice board.
import { useState } from 'preact/hooks';
import { personalKey, useCached } from '../lib/cache';
import { fetchIsDocument, SessionExpiredError } from '../lib/is';
import { useStudentUid } from '../lib/student';
import css from './board.css';
import { NEW_POSTS_PAGE, parseNewPosts, type Board as BoardData, type Post } from './board';
import type { Notice } from './home';
import { LEVEL_LABEL, NoticeText, useHiddenNotices } from './notice-ui';
import { hiddenNotices } from './notices';

const MAX_AGE = 30 * 60_000;
const FIRST = 4;

const IMPORTANCE: Record<string, string> = { zasadni: 'Zásadní', dulezita: 'Důležité' };

const shortDate = (iso: string, now = new Date()) => {
  const [y, m, d] = iso.split('-').map(Number);
  return y === now.getFullYear() ? `${d}. ${m}.` : `${d}. ${m}. ${y}`;
};

export function NoticeBoard({ notices }: { notices: Notice[] | undefined }) {
  const { uid, error: uidError } = useStudentUid();
  const [hidden] = useHiddenNotices();
  const dismissed = notices ? hiddenNotices(notices, hidden) : [];
  return (
    <section class="board" aria-labelledby="board-title">
      <style>{css}</style>
      <h2 id="board-title">Oznámení a vývěska</h2>
      {dismissed.length > 0 && (
        <div class="board-hidden">
          <h3>Skrytá upozornění</h3>
          <ul class="board-list">
            {dismissed.map((n, i) => (
              <li key={i} class={`board-notice board-${n.level}`}>
                <span class="board-tag">{LEVEL_LABEL[n.level]}</span>{' '}
                <span>
                  <NoticeText n={n} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {uid ? <Posts uid={uid} /> : uidError ? <p class="board-err">Vývěsku nejde načíst: {uidError.message}</p> : null}
    </section>
  );
}

function Posts({ uid }: { uid: string }) {
  const board = useCached<BoardData>(personalKey(uid, 'board:new-posts:v1'), (signal) => fetchIsDocument(NEW_POSTS_PAGE, signal).then(parseNewPosts), MAX_AGE);
  const [all, setAll] = useState(false);
  const data = board.data;
  const shown = data ? (all ? data.posts : data.posts.slice(0, FIRST)) : [];
  return (
    <div class="board-posts">
      <h3>
        Vývěska{data && ' '}
        {data && <span class="board-count">{data.total === 0 ? 'nic nového' : `${data.total} ${data.total === 1 ? 'nový příspěvek' : data.total < 5 ? 'nové příspěvky' : 'nových příspěvků'}`}</span>}
      </h3>
      {!data && board.loading && <p class="board-muted">Načítám…</p>}
      {board.error && (
        <p class="board-err">
          {board.error instanceof SessionExpiredError ? 'Přihlášení do IS vypršelo.' : `Vývěsku se nepodařilo načíst (${board.error.message}).`}{' '}
          <a href={NEW_POSTS_PAGE} target="_blank" rel="noopener">
            Vývěska v IS
          </a>
        </p>
      )}
      {shown.length > 0 && (
        <ul class="board-list">
          {shown.map((p) => (
            <PostRow key={p.id} p={p} />
          ))}
        </ul>
      )}
      {data && (
        <div class="board-more">
          {data.posts.length > FIRST && (
            <button type="button" class="board-link" onClick={() => setAll(!all)} aria-expanded={all}>
              {all ? 'Méně' : `Dalších ${data.posts.length - FIRST}`}
            </button>
          )}
          <a href={NEW_POSTS_PAGE} target="_blank" rel="noopener">
            {data.total > data.posts.length ? `Všech ${data.total} v IS` : 'Vývěska v IS'}
          </a>
        </div>
      )}
    </div>
  );
}

function PostRow({ p }: { p: Post }) {
  const tag = p.importance && IMPORTANCE[p.importance];
  return (
    <li class="board-post">
      <a href={p.href} target="_blank" rel="noopener">
        {tag && (
          <>
            <span class={`board-tag board-imp-${p.importance}`}>{tag}</span>{' '}
          </>
        )}
        {p.title}
      </a>
      <span class="board-meta">
        {p.path.join(' / ')}
        {p.path.length > 0 && ' · '}
        {shortDate(p.date)}
      </span>
    </li>
  );
}
