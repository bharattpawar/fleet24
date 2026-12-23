import { useEffect, useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { serviceZonesApi } from '@/lib/api/serviceZones';
import { MAPS_KEY } from '@/lib/googleMaps';
import type { PlaceSuggestion, ServiceZone } from '@/lib/api/serviceZones';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog, FormActions, FormError } from '@/components/ui/Dialog';
import { FormRow } from '@/components/ui/Fields';
import { EmptyNote, ErrorNote, LoadingNote } from '@/components/ui/ListTools';
import { ServiceZonesMap } from './ServiceZonesMap';

interface FormState {
  id?: string;
  name: string;
  latitude: string;
  longitude: string;
  radiusKm: string;
}

const EMPTY: FormState = { name: '', latitude: '', longitude: '', radiusKm: '3' };

function errorMessage(err: unknown, fallback: string) {
  const message = isAxiosError(err) ? err.response?.data?.message : undefined;
  if (Array.isArray(message)) return message.join('. ');
  return typeof message === 'string' ? message : fallback;
}

function newToken() {
  return Array.from({ length: 32 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
}

/** Admin page to add, edit and switch off delivery service areas (circles). */
export function ServiceZonesScreen() {
  const [zones, setZones] = useState<ServiceZone[]>();
  const [form, setForm] = useState<FormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [toPause, setToPause] = useState<ServiceZone | null>(null);
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [token, setToken] = useState(newToken);

  const load = () =>
    serviceZonesApi
      .list()
      .then((list) => { setZones(list); setLoadError(''); })
      .catch((err) => setLoadError(errorMessage(err, 'Service areas did not load.')));

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!form || query.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const t = setTimeout(() => {
      serviceZonesApi.searchPlaces(query.trim(), token).then(setSuggestions).catch(() => setSuggestions([]));
    }, 300);
    return () => clearTimeout(t);
  }, [query, form, token]);

  const draft = useMemo(() => {
    if (!form) return null;
    const lat = Number(form.latitude);
    const lng = Number(form.longitude);
    const km = Number(form.radiusKm);
    if (!form.latitude || !form.longitude || !Number.isFinite(lat) || !Number.isFinite(lng) || !(km > 0)) return null;
    return { latitude: lat, longitude: lng, radiusMeters: km * 1000 };
  }, [form]);

  function openForm(zone?: ServiceZone) {
    setError('');
    setNotice('');
    setQuery('');
    setSuggestions([]);
    setToken(newToken());
    setForm(
      zone
        ? {
            id: zone.id,
            name: zone.name,
            latitude: String(zone.centerLatitude),
            longitude: String(zone.centerLongitude),
            radiusKm: String(zone.radiusMeters / 1000),
          }
        : EMPTY,
    );
  }

  async function pickPlace(s: PlaceSuggestion) {
    try {
      const place = await serviceZonesApi.placeDetails(s.placeId, token);
      setForm((f) =>
        f && { ...f, name: f.name || s.primaryText, latitude: place.latitude.toFixed(7), longitude: place.longitude.toFixed(7) },
      );
      setQuery('');
      setSuggestions([]);
      setToken(newToken());
    } catch (err) {
      setError(errorMessage(err, 'Could not look up that place.'));
    }
  }

  async function save() {
    if (!form) return;
    const input = {
      name: form.name.trim(),
      centerLatitude: Number(form.latitude),
      centerLongitude: Number(form.longitude),
      radiusKm: Number(form.radiusKm),
    };
    if (!input.name || !draft) {
      setError('Enter a name, a centre (search or click the map) and a radius.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (form.id) await serviceZonesApi.update(form.id, input);
      else await serviceZonesApi.create(input);
      setNotice(form.id ? `Updated ${input.name}.` : `Added ${input.name}. Deliveries are now open there.`);
      setForm(null);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not save the service area.'));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(zone: ServiceZone) {
    setBusy(true);
    setError('');
    try {
      await serviceZonesApi.update(zone.id, { isActive: !zone.isActive });
      setNotice(`${zone.name} is now ${zone.isActive ? 'paused' : 'live'}.`);
      setToPause(null);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not change the service area.'));
    } finally {
      setBusy(false);
    }
  }

  const activeCount = zones?.filter((z) => z.isActive).length ?? 0;

  const closeForm = () => { setForm(null); setError(''); };

  return (
    <div className="space-y-3">
      <h2 className="sr-only">Service areas</h2>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-[#5F6E66]">Customers can order, restaurants can operate and riders can go online only inside a live area.</p>
        <button type="button" className="admin-primary" onClick={() => openForm()} disabled={busy || Boolean(form)}>Add service area</button>
      </div>

      {!form && !toPause && <FormError>{error}</FormError>}
      {notice && <p role="status" className="rounded-lg border border-[#BBD6C6] bg-[#E6F1EA] px-3 py-2 text-sm text-[#1F4937]">{notice}</p>}
      {zones && zones.length > 0 && activeCount === 0 && <FormError>Every service area is paused. No one can order right now.</FormError>}

      <div className={form ? 'grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_340px]' : ''}>
        <section className="admin-panel p-3">
          <ServiceZonesMap
            zones={zones ?? []}
            draft={draft}
            onPickCenter={form ? (lat, lng) => setForm((f) => f && { ...f, latitude: lat.toFixed(7), longitude: lng.toFixed(7) }) : undefined}
          />
        </section>

        {form && (
          <section className="admin-panel p-4" aria-label={form.id ? 'Edit service area' : 'Add service area'}>
            <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <h2 className="text-base font-bold">{form.id ? 'Edit service area' : 'New service area'}</h2>
              <div>
                <FormRow label="Find the centre" hint={MAPS_KEY ? 'Or click the map.' : undefined}>
                  <input type="search" autoFocus className="admin-control w-full" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search a sector, campus or landmark" />
                </FormRow>
                {suggestions.length > 0 && (
                  <ul className="mt-1 max-h-48 divide-y divide-[#E0E9E2] overflow-y-auto rounded-lg border border-[#E0E9E2]" role="listbox" aria-label="Places">
                    {suggestions.map((s) => (
                      <li key={s.placeId}>
                        <button type="button" role="option" aria-selected={false} className="w-full cursor-pointer px-3 py-2 text-left text-sm -outline-offset-2 hover:bg-[#F3F7EE]" onClick={() => void pickPlace(s)}>
                          <strong>{s.primaryText}</strong> <span className="text-[#5F6E66]">{s.secondaryText}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <FormRow label="Name"><input className="admin-control w-full" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Knowledge Park III" /></FormRow>
              <div className="grid grid-cols-2 gap-3">
                <FormRow label="Latitude"><input className="admin-control w-full" inputMode="decimal" value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} /></FormRow>
                <FormRow label="Longitude"><input className="admin-control w-full" inputMode="decimal" value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} /></FormRow>
              </div>
              <FormRow label="Radius (km)"><input className="admin-control w-full" inputMode="decimal" value={form.radiusKm} onChange={(e) => setForm({ ...form, radiusKm: e.target.value })} /></FormRow>
              <FormError>{error}</FormError>
              <FormActions label={form.id ? 'Save changes' : 'Add area'} pending={busy} onCancel={closeForm} />
            </form>
          </section>
        )}
      </div>

      <section className="admin-panel overflow-hidden">
        {loadError && !zones ? <ErrorNote onRetry={() => void load()}>{loadError}</ErrorNote>
          : !zones ? <LoadingNote>Loading service areas…</LoadingNote>
            : zones.length === 0 ? <EmptyNote title="No service areas yet, so delivery is open everywhere">Add one to start limiting where Fleet24 delivers.</EmptyNote>
              : (
                <div className="overflow-x-auto">
                  <table className="admin-table-fit w-full text-left">
                    <thead>
                      <tr><th>Name</th><th>Centre</th><th className="num">Radius</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr>
                    </thead>
                    <tbody>
                      {zones.map((z) => (
                        <tr key={z.id}>
                          <td className="font-semibold">{z.name}</td>
                          <td className="text-[#5F6E66]">{z.centerLatitude.toFixed(5)}, {z.centerLongitude.toFixed(5)}</td>
                          <td className="num">{(z.radiusMeters / 1000).toFixed(1)} km</td>
                          <td><Badge tone={z.isActive ? 'good' : 'wait'}>{z.isActive ? 'Live' : 'Paused'}</Badge></td>
                          <td>
                            <div className="flex justify-end gap-2">
                              <button type="button" className="admin-control admin-small" onClick={() => openForm(z)} disabled={busy} aria-label={`Edit ${z.name}`}>Edit</button>
                              <button type="button" className="admin-control admin-small" onClick={() => { setError(''); setNotice(''); if (z.isActive) setToPause(z); else void toggle(z); }} disabled={busy} aria-label={`${z.isActive ? 'Pause' : 'Resume'} ${z.name}`}>
                                {z.isActive ? 'Pause' : 'Resume'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
      </section>

      {toPause && (
        <ConfirmDialog danger title={`Pause ${toPause.name}?`} confirmLabel="Pause area" pending={busy} error={error} onConfirm={() => void toggle(toPause)} onCancel={() => { setToPause(null); setError(''); }}>
          <p>Customers cannot order, and restaurants and riders cannot work, in this area until you resume it.</p>
          {activeCount === 1 && toPause.isActive && <p className="font-semibold text-[#8A2318]">This is the only live area. No one will be able to order.</p>}
        </ConfirmDialog>
      )}
    </div>
  );
}
