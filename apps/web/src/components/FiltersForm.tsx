import { useMemo, useState, type KeyboardEvent } from 'react';
import { AMENITIES, areaKey, areaPresets, CITIES, cityAreas, foldText, getCity, type AreaPreset, type SearchFilters } from '@find-dira/shared';
import { AMENITY_ICONS, AMENITY_LABELS } from '../i18n';
import { useApp } from '../state';

const POPULAR = ['tel-aviv', 'jerusalem', 'haifa', 'ramat-gan', 'givatayim', 'herzliya', 'petah-tikva', 'rishon-lezion', 'holon', 'bat-yam', 'netanya', 'beer-sheva'];
const ROOM_OPTIONS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6];
const AGE_OPTIONS = [7, 14, 30, 45, 90];

function numOrUndef(v: string): number | undefined {
  const n = Number(v.replace(/[^\d.]/g, ''));
  return v.trim() && Number.isFinite(n) ? n : undefined;
}

export function FiltersForm({ value, onChange, compact = false }: { value: SearchFilters; onChange: (f: SearchFilters) => void; compact?: boolean }) {
  const { t, lang } = useApp();
  const [citySearch, setCitySearch] = useState('');
  const [hoodInput, setHoodInput] = useState('');
  const set = (patch: Partial<SearchFilters>) => onChange({ ...value, ...patch });

  const cityOptions = useMemo(() => {
    const q = foldText(citySearch);
    const list = q
      ? CITIES.filter((c) => [c.he, c.en, ...c.aliases].some((n) => foldText(n).includes(q)))
      : POPULAR.map((id) => CITIES.find((c) => c.id === id)).filter((c): c is (typeof CITIES)[number] => !!c);
    const selected = value.cityIds.map((id) => CITIES.find((c) => c.id === id)).filter((c): c is (typeof CITIES)[number] => !!c);
    return [...selected, ...list.filter((c) => !value.cityIds.includes(c.id))].slice(0, q ? 24 : 16);
  }, [citySearch, value.cityIds]);

  const toggleCity = (id: string) =>
    value.cityIds.includes(id)
      ? // Dropping a city also drops the areas chosen inside it.
        set({ cityIds: value.cityIds.filter((c) => c !== id), areas: value.areas.filter((a) => !a.startsWith(`${id}/`)) })
      : set({ cityIds: [...value.cityIds, id] });

  const addHood = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== ',') return;
    e.preventDefault();
    const v = hoodInput.trim();
    if (v && !value.neighborhoods.includes(v)) set({ neighborhoods: [...value.neighborhoods, v] });
    setHoodInput('');
  };

  return (
    <div className="filters">
      <div className="field">
        <span>{t('filters.deal')}</span>
        <div className="segmented">
          {(['rent', 'sale'] as const).map((d) => (
            <button key={d} className={value.dealType === d ? 'on' : ''} onClick={() => set({ dealType: d, priceMax: d === 'sale' ? undefined : value.priceMax, priceMin: undefined })}>
              {t(d === 'rent' ? 'filters.rent' : 'filters.sale')}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <span>{t('filters.cities')}</span>
        <input className="input" value={citySearch} placeholder={t('filters.citySearch')} onChange={(e) => setCitySearch(e.target.value)} />
        <div className="chips">
          {cityOptions.map((c) => (
            <button key={c.id} className={`chip${value.cityIds.includes(c.id) ? ' on' : ''}`} onClick={() => toggleCity(c.id)}>
              {lang === 'he' ? c.he : c.en}
            </button>
          ))}
        </div>
      </div>

      {value.cityIds
        .filter((id) => cityAreas(id).length)
        .map((id) => (
          <AreaPicker key={id} cityId={id} areas={value.areas} onChange={(areas) => set({ areas })} />
        ))}

      {!compact && (
        <div className="field">
          <span>{t('filters.neighborhoods')}</span>
          <input className="input" value={hoodInput} placeholder={t('filters.neighborhoodsPlaceholder')} onChange={(e) => setHoodInput(e.target.value)} onKeyDown={addHood} />
          {value.neighborhoods.length > 0 && (
            <div className="chips">
              {value.neighborhoods.map((n) => (
                <button key={n} className="chip on" onClick={() => set({ neighborhoods: value.neighborhoods.filter((x) => x !== n) })}>
                  {n} ✕
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="field">
        <span>{t('filters.price')} (₪)</span>
        <div className="row2">
          <input
            className="input"
            inputMode="numeric"
            placeholder={t('filters.min')}
            value={value.priceMin ?? ''}
            onChange={(e) => set({ priceMin: numOrUndef(e.target.value) })}
          />
          <input
            className="input"
            inputMode="numeric"
            placeholder={t('filters.max')}
            value={value.priceMax ?? ''}
            onChange={(e) => set({ priceMax: numOrUndef(e.target.value) })}
          />
        </div>
      </div>

      <div className="field">
        <span>{t('filters.rooms')}</span>
        <div className="row2">
          <select className="input" value={value.roomsMin ?? ''} onChange={(e) => set({ roomsMin: numOrUndef(e.target.value) })} aria-label={`${t('filters.rooms')} ${t('filters.min')}`}>
            <option value="">{t('filters.min')}</option>
            {ROOM_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <select className="input" value={value.roomsMax ?? ''} onChange={(e) => set({ roomsMax: numOrUndef(e.target.value) })} aria-label={`${t('filters.rooms')} ${t('filters.max')}`}>
            <option value="">{t('filters.max')}</option>
            {ROOM_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
      </div>

      {!compact && (
        <div className="field">
          <span>{t('filters.sqmMin')}</span>
          <input className="input" inputMode="numeric" value={value.sqmMin ?? ''} onChange={(e) => set({ sqmMin: numOrUndef(e.target.value) })} />
        </div>
      )}

      <div className="field">
        <span>{t('filters.mustHave')}</span>
        <div className="chips">
          {AMENITIES.filter((a) => a !== 'bars' && a !== 'solarHeater').map((a) => (
            <button
              key={a}
              className={`chip${value.mustHave.includes(a) ? ' on' : ''}`}
              onClick={() => set({ mustHave: value.mustHave.includes(a) ? value.mustHave.filter((x) => x !== a) : [...value.mustHave, a] })}
            >
              {AMENITY_ICONS[a]} {AMENITY_LABELS[lang][a]}
            </button>
          ))}
        </div>
      </div>

      <label className="switch-row">
        <input type="checkbox" checked={value.noAgency} onChange={(e) => set({ noAgency: e.target.checked })} />
        <span>{t('filters.noAgency')}</span>
      </label>
      <label className="switch-row">
        <input type="checkbox" checked={value.requirePhotos} onChange={(e) => set({ requirePhotos: e.target.checked })} />
        <span>{t('filters.requirePhotos')}</span>
      </label>

      {!compact && (
        <div className="field">
          <span>{t('filters.maxAge')}</span>
          <div className="chips">
            {AGE_OPTIONS.map((d) => (
              <button key={d} className={`chip${value.maxAgeDays === d ? ' on' : ''}`} onClick={() => set({ maxAgeDays: d })}>
                {t('filters.days', { n: d })}
              </button>
            ))}
            <button className={`chip${value.maxAgeDays === undefined ? ' on' : ''}`} onClick={() => set({ maxAgeDays: undefined })}>
              {t('filters.any')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Areas inside one city: "whole city", shortcuts like "all of the north", and each area. */
function AreaPicker({ cityId, areas, onChange }: { cityId: string; areas: string[]; onChange: (areas: string[]) => void }) {
  const { t, lang } = useApp();
  const list = cityAreas(cityId);
  const presets = areaPresets(cityId);
  const city = getCity(cityId);
  const name = (x: { he: string; en: string }) => (lang === 'he' ? x.he : x.en);
  const prefix = `${cityId}/`;
  const chosen = new Set(areas.filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)));
  // Keep the stored order stable (the area list's order), so Settings doesn't see a change that isn't one.
  const setChosen = (ids: Set<string>) =>
    onChange([...areas.filter((k) => !k.startsWith(prefix)), ...list.filter((a) => ids.has(a.id)).map((a) => areaKey(cityId, a.id))]);
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
  };
  const presetOn = (p: AreaPreset) => p.areas.every((id) => chosen.has(id));
  const togglePreset = (p: AreaPreset) => {
    const next = new Set(chosen);
    const on = presetOn(p);
    for (const id of p.areas) {
      if (on) next.delete(id);
      else next.add(id);
    }
    setChosen(next);
  };

  return (
    <div className="field" data-testid={`areas-${cityId}`}>
      <span>{t('filters.areasIn', { city: city ? name(city) : cityId })}</span>
      <div className="chips">
        <button className={`chip${chosen.size === 0 ? ' on' : ''}`} onClick={() => setChosen(new Set())}>
          {t('filters.wholeCity')}
        </button>
        {presets.map((p) => (
          <button key={p.id} className={`chip${presetOn(p) ? ' on' : ''}`} onClick={() => togglePreset(p)}>
            {name(p)}
          </button>
        ))}
      </div>
      <div className="chips">
        {list.map((a) => (
          <button key={a.id} className={`chip${chosen.has(a.id) ? ' on' : ''}`} onClick={() => toggle(a.id)}>
            {name(a)}
          </button>
        ))}
      </div>
      {chosen.size > 0 && <div className="muted small">{t('filters.areasHint', { city: city ? name(city) : cityId })}</div>}
    </div>
  );
}
