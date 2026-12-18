// The header every view starts with, so switching tabs never moves the title, the freshness control
// or the start of the content.
import type { ComponentChildren } from 'preact';
import { BellButton } from './Bell';
import { FreshnessTail } from './Freshness';
import { ProfileIcon } from './icons';
import { PROFILE_HASH } from './Profile';
import { SEARCH_HASH, SearchIcon } from './Search';

/**
 * title + subtitle on the left, then `middle` (fills the free space, e.g. Rozvrh's "next up"), then the
 * view's actions and the freshness control at the end. The subtitle line keeps its height when empty.
 */
export function PageHeader(props: { title: ComponentChildren; sub?: ComponentChildren; middle?: ComponentChildren; actions?: ComponentChildren; freshness: ComponentChildren }) {
  return (
    <header class="page-head">
      <div class="page-title">
        <h1>{props.title}</h1>
        <p class="page-sub">{props.sub}</p>
      </div>
      {props.middle && <div class="page-middle">{props.middle}</div>}
      <div class="page-actions">
        {props.actions}
        <FreshnessTail.Provider
          value={
            <>
              <a class="btn btn-icon" href={SEARCH_HASH} aria-label="Hledat v IS" title="Hledat v IS (Ctrl+K)">
                <SearchIcon />
              </a>
              <BellButton />
              <a class="btn btn-icon" href={PROFILE_HASH} aria-label="Profil" title="Profil">
                <ProfileIcon />
              </a>
            </>
          }
        >
          {props.freshness}
        </FreshnessTail.Provider>
      </div>
    </header>
  );
}
