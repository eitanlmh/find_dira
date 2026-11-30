import { useLayoutEffect, useRef, useState } from 'react';
import { MapPin } from 'lucide-react';
import type { CardLocation } from '@find-dira/shared';

const TILE = 256;

/** Web Mercator: the point's position in pixels on the whole world map at zoom z. */
function project(lat: number, lng: number, z: number): { x: number; y: number } {
  const size = TILE * 2 ** z;
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * size, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size };
}

interface Props {
  location: CardLocation;
  /** Opened when the map is tapped (Google Maps). */
  href: string;
  label: string;
  approximateLabel: string;
  height?: number;
}

/**
 * A small, still map of OpenStreetMap tiles with a pin, without a map library: it only needs a
 * handful of tiles, and a still map doesn't catch the finger while the details sheet scrolls.
 * Tapping it opens the location in Google Maps.
 */
export function MiniMap({ location, href, label, approximateLabel, height = 170 }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A street-level estimate gets a wider view and a circle instead of a pin.
  const zoom = location.approximate ? 15 : 16;
  const center = project(location.lat, location.lng, zoom);
  const left = center.x - width / 2;
  const top = center.y - height / 2;
  const max = 2 ** zoom;
  const tiles: Array<{ key: string; src: string; x: number; y: number }> = [];
  if (width > 0) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++) {
      for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
        if (ty < 0 || ty >= max) continue;
        const wx = ((tx % max) + max) % max;
        tiles.push({ key: `${tx}/${ty}`, src: `https://tile.openstreetmap.org/${zoom}/${wx}/${ty}.png`, x: tx * TILE - left, y: ty * TILE - top });
      }
    }
  }

  return (
    <div className="mini-map" ref={box} style={{ height }} dir="ltr" data-testid="mini-map">
      {tiles.map((t) => (
        <img key={t.key} className="map-tile" src={t.src} alt="" draggable={false} style={{ left: t.x, top: t.y }} />
      ))}
      {location.approximate ? <span className="map-area" /> : <MapPin className="map-pin" size={34} strokeWidth={2.2} />}
      <a className="map-link" href={href} target="_blank" rel="noreferrer" aria-label={label} />
      {location.approximate && <span className="map-note">{approximateLabel}</span>}
      <a className="map-attrib" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
        © OpenStreetMap
      </a>
    </div>
  );
}
