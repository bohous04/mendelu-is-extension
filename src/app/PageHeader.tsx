// The header every view starts with, so switching tabs never moves the title, the freshness control
// or the start of the content.
import type { ComponentChildren } from 'preact';
import { BellButton } from './Bell';
import { FreshnessTail } from './Freshness';
import { BrandMark, ProfileIcon } from './icons';
import { PROFILE_HASH } from './Profile';
import { SEARCH_HASH, SearchIcon } from './Search';
import { SHORTCUT } from './search-nav';

/**
 * title + subtitle on the left, then `middle` (fills the free space, e.g. Rozvrh's "next up"), then the
 * view's actions and the freshness control at the end. The subtitle line keeps its height when empty.
 */
export function PageHeader(props: { title: ComponentChildren; sub?: ComponentChildren; middle?: ComponentChildren; actions?: ComponentChildren; freshness: ComponentChildren }) {
  return (
    <header class="page-head">
      {/* A phone's header bar carries the mark (the side nav, which has it on a computer, is the tab bar there). */}
      <span class="head-brand" aria-hidden="true">
        <BrandMark />
      </span>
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
              {/* These three are the side nav's labelled rows on a computer (app.css hides .head-nav there). */}
              <a class="btn btn-icon head-nav" href={SEARCH_HASH} aria-label="Hledat v IS" title={`Hledat v IS (${SHORTCUT})`}>
                <SearchIcon />
              </a>
              <span class="head-nav">
                <BellButton />
              </span>
              <a class="btn btn-icon head-nav" href={PROFILE_HASH} aria-label="Profil" title="Profil">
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
