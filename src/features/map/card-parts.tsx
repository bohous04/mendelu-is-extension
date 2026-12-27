// What the building and the room card share: the links at their foot and the loading placeholder.
import { footprintOf } from './buildings';
import { labelPoint } from './geometry';

/** Directions to the building in the student's map app (Google Maps opens the app on a phone). */
const directionsHref = (code: string) => {
  const f = footprintOf(code);
  if (!f) return undefined;
  const [lon, lat] = labelPoint(f.ring);
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lon.toFixed(6)}&travelmode=walking`;
};

export function Links({ code, isHref, isLabel }: { code: string | undefined; isHref: string; isLabel: string }) {
  const directions = code && directionsHref(code);
  return (
    <p class="mp-links">
      {directions && (
        <a class="mp-is" href={directions} target="_blank" rel="noopener">
          Google Mapy ↗
        </a>
      )}
      <a class="mp-is" href={isHref} target="_blank" rel="noopener">
        {isLabel} ↗
      </a>
    </p>
  );
}

export function Skeleton() {
  return (
    <div class="mp-skel" aria-busy="true">
      <div class="mp-sk" />
      <div class="mp-sk" />
      <div class="mp-sk" />
    </div>
  );
}
