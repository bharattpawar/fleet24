import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { apiClient } from '@/lib/api/client';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { ImageField } from '@/components/media/ImageField';
import { IMAGE_SLOTS } from '@/components/media/checkImageFile';
import { Badge } from '@/components/ui/Badge';
import { ConfirmDialog, FormError } from '@/components/ui/Dialog';
import { EmptyNote, ErrorNote, LoadingNote } from '@/components/ui/ListTools';
import { HomePreview } from './HomePreview';
import type { Catalog, Kind, RailFilter, Section, Shortcut, ShortcutAction, Target, TargetType } from './sections';
import { starterLayout } from './starterLayout';

const KIND_LABEL: Record<Kind, string> = {
  shortcuts: 'Service shortcuts',
  search_hints: 'Search hints',
  banner: 'Hero banner',
  tiles: 'Offer tiles',
  rail: 'Restaurant rail toggle',
  category: 'Cuisine circle',
  row: 'Curated row',
};
const KIND_HELP: Record<Kind, string> = {
  shortcuts: 'Up to 6 picture cards under the location. Choose an app destination or a launching-soon preview for each card.',
  search_hints: 'Rotating texts in the search bar, e.g. “biryani”. One per Home.',
  banner: 'Big campaign card at the top: small line, headline, offer line, photo and button.',
  tiles: 'Row of small offer cards. Each tile has its own photo, title and sub-line.',
  rail: 'Toggle over nearby restaurants. Offers = outlets with an offer title; Fastest = shortest delivery time.',
  category: 'One round cuisine photo. Tapping it filters Home by that menu category.',
  row: 'Hand-picked outlets or dishes in a horizontal row.',
};
const SHORTCUT_ACTIONS: { value: ShortcutAction; label: string }[] = [
  { value: 'instant', label: 'Instant — launching soon' },
  { value: 'dineout', label: 'Dineout — launching soon' },
  { value: 'scenes', label: 'Scenes — launching soon' },
  { value: 'food', label: 'Food home (top of page)' },
  { value: 'offers', label: 'Restaurants with offers' },
  { value: 'fast', label: 'Fastest delivery' },
  { value: 'veg', label: 'Veg mode' },
  { value: 'favourites', label: 'My favourites' },
  { value: 'orders', label: 'Orders / reorder' },
  { value: 'profile', label: 'Profile' },
];
const RAIL_FILTERS: { value: RailFilter; label: string }[] = [
  { value: 'offers100', label: 'Fixed discount of at least Rs. 100' },
  { value: 'fast10', label: 'Delivery within 10 minutes' },
  { value: 'all', label: 'All nearby' },
  { value: 'offers', label: 'With offers' },
  { value: 'fast', label: 'Fastest delivery' },
];

function blankSection(kind: Kind): Section {
  switch (kind) {
    case 'shortcuts': return { kind, title: 'Services', shortcuts: [{ title: 'FOOD', image: 'asset:shortcut-food', action: 'food' }], targets: [] };
    case 'search_hints': return { kind, title: 'Search hints', hints: [''], targets: [] };
    case 'rail': return { kind, title: '', tabs: [{ label: 'Near & Fast', filter: 'fast' }, { label: 'Offers', filter: 'offers' }], targets: [] };
    case 'tiles': return { kind, title: '', targets: [{ type: 'outlet', id: '', title: '', image: 'asset:promo-percent' }] };
    case 'category': return { kind, title: '', targets: [{ type: 'category', id: '' }] };
    default: return { kind, title: '', targets: [{ type: 'outlet', id: '' }] };
  }
}

function move<T>(items: T[], index: number, offset: number) {
  const result = [...items];
  const [item] = result.splice(index, 1);
  result.splice(index + offset, 0, item);
  return result;
}

const field = 'admin-control w-full';

export function CustomerHomeScreen() {
  const [catalog, setCatalog] = useState<Catalog>();
  const [sections, setSections] = useState<Section[]>([]);
  // On a narrow window the phone preview takes the editor's place; on a wide one both are visible.
  const [previewOnly, setPreviewOnly] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [ask, setAsk] = useState<{ kind: 'publish' } | { kind: 'remove'; index: number } | null>(null);
  const [saved, setSaved] = useState('[]');
  const [busy, setBusy] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const unsaved = JSON.stringify(sections) !== saved;

  function load() {
    setLoadFailed(false);
    apiClient.get<{ draft: Section[]; catalog: Catalog }>('/admin/customer-home')
      .then(({ data }) => { setCatalog(data.catalog); setSections(data.draft); setSaved(JSON.stringify(data.draft)); })
      .catch(() => setLoadFailed(true));
  }
  useEffect(load, []);

  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  function update(index: number, change: Partial<Section>) {
    setSections(items => items.map((item, i) => i === index ? { ...item, ...change } : item));
  }

  async function save(publish: boolean) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiClient.put('/admin/customer-home', { sections, publish });
      setSaved(JSON.stringify(sections));
      setAsk(null);
      setNotice(publish ? 'Customer Home published. Customers see it on their next refresh.' : 'Draft saved.');
    } catch (err) {
      const message = isAxiosError(err) ? err.response?.data?.message : undefined;
      setAsk(null);
      setError(typeof message === 'string' ? message : 'Could not save Customer Home.');
    } finally {
      setBusy(false);
    }
  }

  const name = (target: Target) => catalog?.[target.type].find(item => item.id === target.id)?.name ?? 'Choose a destination';
  const hasHints = sections.some(section => section.kind === 'search_hints');
  const hasShortcuts = sections.some(section => section.kind === 'shortcuts');

  function loadStarter() {
    if (!catalog) return;
    if (sections.length && !window.confirm('Replace the current draft with the starter layout? The live app is unchanged until you publish.')) return;
    setSections(starterLayout(catalog) as Section[]);
    setOpen(null);
    setNotice('Starter layout loaded into the draft. Edit the offer texts, then Publish.');
  }

  function addSection(kind: Kind) {
    setSections([...sections, blankSection(kind)]);
    setOpen(sections.length);
  }

  function moveSection(index: number, offset: number) {
    setSections(move(sections, index, offset));
    if (open === index) setOpen(index + offset);
    else if (open === index + offset) setOpen(index);
  }

  function removeSection(index: number) {
    setSections(sections.filter((_, i) => i !== index));
    setOpen(null);
    setAsk(null);
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <p className="max-w-3xl text-sm text-[#5F6E66]">
        Banners, offer tiles, cuisine photos and search texts for the customer app Home.
        Discount text and cover photos for one restaurant are set on its outlet, in Outlets → Edit details.
      </p>
      {loadFailed ? <div className="admin-panel"><ErrorNote onRetry={load}>Could not load Customer Home.</ErrorNote></div> : !catalog ? (
        <div className="admin-panel"><LoadingNote>Loading Customer Home…</LoadingNote></div>
      ) : (
        <>
          <div className="admin-panel sticky -top-4 z-10 flex flex-wrap items-center gap-2 p-3">
            <button className="admin-primary" disabled={busy} onClick={() => setAsk({ kind: 'publish' })}>Publish</button>
            <button className="admin-control" disabled={busy} onClick={() => void save(false)}>Save draft</button>
            <button className="admin-control" disabled={busy} onClick={loadStarter}>Load starter layout</button>
            {unsaved && <Badge tone="wait">Unsaved changes</Badge>}
            <button className="admin-control ml-auto xl:hidden" aria-pressed={previewOnly} onClick={() => setPreviewOnly(!previewOnly)}>{previewOnly ? 'Edit draft' : 'Preview draft'}</button>
          </div>
          <FormError>{error}</FormError>
          {notice && <p role="status" className="rounded-lg border border-[#BBD6C6] bg-[#E6F1EA] px-3 py-2 text-sm text-[#1F4937]">{notice}</p>}
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
            <fieldset disabled={busy} className={`min-w-0 space-y-3 ${previewOnly ? 'max-xl:hidden' : ''}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#5F6E66]">Add</span>
                {(Object.keys(KIND_LABEL) as Kind[]).map(kind => (
                  <button
                    key={kind}
                    className="admin-control admin-small"
                    aria-label={`Add ${KIND_LABEL[kind].toLowerCase()}`}
                    disabled={(kind === 'search_hints' && hasHints) || (kind === 'shortcuts' && hasShortcuts)}
                    onClick={() => addSection(kind)}
                  >{KIND_LABEL[kind]}</button>
                ))}
              </div>
              {sections.length === 0 && <div className="admin-panel"><EmptyNote title="The draft is empty">Add a section above, or load the starter layout.</EmptyNote></div>}
              {sections.map((section, i) => (
                <article key={i} className="admin-panel">
                  <div className="flex flex-wrap items-center gap-2 p-3">
                    <button type="button" className="mr-auto flex min-h-[34px] min-w-0 cursor-pointer items-center gap-2 rounded text-left" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                      {open === i ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                      <strong className="shrink-0">{KIND_LABEL[section.kind]}</strong>
                      <span className="truncate text-[#5F6E66]">{section.kind === 'search_hints' ? section.hints?.filter(Boolean).join(', ') : section.title}</span>
                      {section.hidden && <Badge>Hidden</Badge>}
                    </button>
                    <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={Boolean(section.hidden)} onChange={e => update(i, { hidden: e.target.checked })} /> Hidden</label>
                    <button className="admin-control admin-small" aria-label={`Move ${KIND_LABEL[section.kind].toLowerCase()} up`} disabled={i === 0} onClick={() => moveSection(i, -1)}>Up</button>
                    <button className="admin-control admin-small" aria-label={`Move ${KIND_LABEL[section.kind].toLowerCase()} down`} disabled={i === sections.length - 1} onClick={() => moveSection(i, 1)}>Down</button>
                    <button className="admin-control admin-small admin-danger-outline" onClick={() => setAsk({ kind: 'remove', index: i })}>Remove</button>
                  </div>
                  {open === i && <div className="space-y-3 border-t border-[#E0E9E2] p-4">
                  <p className="text-sm text-[#5F6E66]">{KIND_HELP[section.kind]}</p>
                  <label className="block">{section.kind === 'search_hints' ? 'Internal name' : 'Title'}
                    <input className={field} maxLength={100} value={section.title} onChange={e => update(i, { title: e.target.value })} />
                  </label>

                  {section.kind === 'banner' && <>
                    <label className="block">Small line above title (optional) <input className={field} maxLength={30} placeholder="WEEKEND SPECIAL" value={section.eyebrow ?? ''} onChange={e => update(i, { eyebrow: e.target.value })} /></label>
                    <label className="block">Offer line (optional) <input className={field} maxLength={80} placeholder="Flat ₹150 OFF on your favourites" value={section.subtitle ?? ''} onChange={e => update(i, { subtitle: e.target.value })} /></label>
                    <label className="block">Button label <input className={field} maxLength={40} placeholder="Order now" value={section.cta ?? ''} onChange={e => update(i, { cta: e.target.value })} /></label>
                  </>}
                  {section.kind === 'banner' && (
                    <ImageField label="Second photo, on the left" optional value={section.imageLeft} onChange={ref => update(i, { imageLeft: ref })}
                      aspect={{ width: 1, height: 1, hint: '800 × 800, transparent PNG or WebP' }} />
                  )}
                  {(section.kind === 'banner' || section.kind === 'category') && (
                    <ImageField
                      label={section.kind === 'banner' ? 'Banner photo' : 'Round photo'}
                      value={section.image}
                      onChange={ref => update(i, { image: ref })}
                      alt={section.imageAlt}
                      onAltChange={text => update(i, { imageAlt: text })}
                      aspect={section.kind === 'banner' ? IMAGE_SLOTS.banner : IMAGE_SLOTS.dish}
                    />
                  )}

                  {section.kind === 'shortcuts' && (
                    <div className="space-y-3">
                      {(section.shortcuts ?? []).map((item, j) => {
                        const change = (next: Partial<Shortcut>) => update(i, { shortcuts: section.shortcuts!.map((s, k) => k === j ? { ...s, ...next } : s) });
                        return (
                          <div key={j} className="space-y-2 rounded border p-3">
                            <strong className="block text-sm">Shortcut {j + 1}{j === 0 ? ' (shown selected)' : ''}</strong>
                            <div className="grid gap-2 sm:grid-cols-3">
                              <label className="block text-sm">Label <input className={field} maxLength={14} value={item.title} onChange={e => change({ title: e.target.value })} /></label>
                              <label className="block text-sm">Badge (optional) <input className={field} maxLength={12} placeholder="10 MINS" value={item.badge ?? ''} onChange={e => change({ badge: e.target.value })} /></label>
                              <label className="block text-sm">Opens
                                <select className={field} value={item.action} onChange={e => change({ action: e.target.value as ShortcutAction })}>
                                  {SHORTCUT_ACTIONS.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
                                </select>
                              </label>
                            </div>
                            <ImageField label="Picture" value={item.image} onChange={ref => change({ image: ref })} alt={item.alt} onAltChange={text => change({ alt: text })}
                              aspect={{ width: 1, height: 1, hint: '256 × 256, transparent PNG or WebP' }} />
                            <div className="flex gap-2">
                              <button className="admin-control" disabled={!j} onClick={() => update(i, { shortcuts: move(section.shortcuts!, j, -1) })}>Left</button>
                              <button className="admin-control" disabled={j === section.shortcuts!.length - 1} onClick={() => update(i, { shortcuts: move(section.shortcuts!, j, 1) })}>Right</button>
                              <button className="admin-control" disabled={section.shortcuts!.length === 1} onClick={() => update(i, { shortcuts: section.shortcuts!.filter((_, k) => k !== j) })}>Remove</button>
                            </div>
                          </div>
                        );
                      })}
                      <button className="admin-control" disabled={(section.shortcuts ?? []).length >= 6}
                        onClick={() => update(i, { shortcuts: [...(section.shortcuts ?? []), { title: '', image: 'asset:shortcut-offers', action: 'offers' }] })}>Add shortcut</button>
                    </div>
                  )}

                  {section.kind === 'search_hints' && (
                    <div className="space-y-2">
                      {(section.hints ?? []).map((hint, j) => (
                        <div key={j} className="flex gap-2">
                          <input aria-label={`Search hint ${j + 1}`} className={field} maxLength={40} placeholder="biryani" value={hint} onChange={e => update(i, { hints: section.hints!.map((h, k) => k === j ? e.target.value : h) })} />
                          <button className="admin-control" disabled={(section.hints ?? []).length === 1} onClick={() => update(i, { hints: section.hints!.filter((_, k) => k !== j) })}>Remove</button>
                        </div>
                      ))}
                      <button className="admin-control" disabled={(section.hints ?? []).length >= 10} onClick={() => update(i, { hints: [...(section.hints ?? []), ''] })}>Add hint</button>
                    </div>
                  )}

                  {section.kind === 'rail' && (
                    <div className="space-y-2">
                      {(section.tabs ?? []).map((tab, j) => (
                        <div key={j} className="flex flex-wrap gap-2">
                          <input aria-label={`Tab ${j + 1} label`} className="admin-control" maxLength={30} value={tab.label} onChange={e => update(i, { tabs: section.tabs!.map((t, k) => k === j ? { ...t, label: e.target.value } : t) })} />
                          <select aria-label={`Tab ${j + 1} shows`} className="admin-control" value={tab.filter} onChange={e => update(i, { tabs: section.tabs!.map((t, k) => k === j ? { ...t, filter: e.target.value as RailFilter } : t) })}>
                            {RAIL_FILTERS.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                          </select>
                          <button className="admin-control" disabled={(section.tabs ?? []).length === 1} onClick={() => update(i, { tabs: section.tabs!.filter((_, k) => k !== j) })}>Remove tab</button>
                        </div>
                      ))}
                      <button className="admin-control" disabled={(section.tabs ?? []).length >= 3} onClick={() => update(i, { tabs: [...(section.tabs ?? []), { label: '', filter: 'all' }] })}>Add tab</button>
                    </div>
                  )}

                  {section.targets.map((target, j) => {
                    const types: TargetType[] = section.kind === 'category' ? ['category'] : section.kind === 'row' ? ['outlet', 'dish'] : ['category', 'restaurant', 'outlet', 'dish'];
                    const multi = section.kind === 'row' || section.kind === 'tiles';
                    const max = section.kind === 'tiles' ? 8 : 20;
                    function change(next: Partial<Target>) {
                      update(i, { targets: section.targets.map((value, index) => index === j ? { ...value, ...next } : value) });
                    }
                    return (
                      <div key={j} className={section.kind === 'tiles' ? 'space-y-2 rounded border p-3' : 'flex flex-wrap gap-2'}>
                        {section.kind === 'tiles' && <>
                          <strong className="block text-sm">Tile {j + 1}</strong>
                          <label className="block">Tile title <input className={field} maxLength={40} placeholder="Flat 50% OFF" value={target.title ?? ''} onChange={e => change({ title: e.target.value })} /></label>
                          <label className="block">Tile sub-line (optional) <input className={field} maxLength={40} placeholder="On top biryanis" value={target.subtitle ?? ''} onChange={e => change({ subtitle: e.target.value })} /></label>
                          <ImageField label="Tile picture" value={target.image} onChange={ref => change({ image: ref })} alt={target.alt} onAltChange={text => change({ alt: text })}
                            aspect={{ width: 1, height: 1, hint: '400 × 400, transparent PNG or WebP' }} />
                        </>}
                        <div className="flex flex-wrap gap-2">
                          <select aria-label="Destination type" className="admin-control" value={target.type} onChange={e => change({ type: e.target.value as TargetType, id: '' })}>
                            {types.map(type => <option key={type} value={type}>{type}</option>)}
                          </select>
                          <select aria-label="Destination" className="admin-control min-w-0 max-w-full" value={target.id} onChange={e => change({ id: e.target.value })}>
                            <option value="">Choose destination</option>
                            {catalog[target.type].map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                          </select>
                          {multi && <>
                            <button className="admin-control" disabled={!j} onClick={() => update(i, { targets: move(section.targets, j, -1) })}>Left</button>
                            <button className="admin-control" disabled={j === section.targets.length - 1} onClick={() => update(i, { targets: move(section.targets, j, 1) })}>Right</button>
                            <button className="admin-control" disabled={section.targets.length === 1} onClick={() => update(i, { targets: section.targets.filter((_, index) => index !== j) })}>Remove</button>
                          </>}
                        </div>
                        {j === section.targets.length - 1 && multi && (
                          <button
                            className="admin-control"
                            disabled={section.targets.length >= max}
                            onClick={() => update(i, { targets: [...section.targets, section.kind === 'tiles' ? { type: 'outlet', id: '', title: '', image: 'asset:promo-percent' } : { type: 'outlet', id: '' }] })}
                          >{section.kind === 'tiles' ? 'Add tile' : 'Add card'}</button>
                        )}
                      </div>
                    );
                  })}
                  </div>}
                </article>
              ))}
            </fieldset>
            <aside className={`space-y-2 xl:sticky xl:top-[56px] xl:max-h-[calc(100dvh-140px)] xl:overflow-y-auto ${previewOnly ? '' : 'max-xl:hidden'}`}>
              <h3 className="text-sm font-bold">Phone preview (360 wide)</h3>
              <p className="text-xs text-[#5F6E66]">Follows the new Home layout. It shows this draft, saved or not.</p>
              <HomePreview sections={sections} name={name} />
            </aside>
          </div>
        </>
      )}
      {ask?.kind === 'publish' && (
        <ConfirmDialog title="Publish Customer Home?" confirmLabel="Publish now" pendingLabel="Publishing…" pending={busy} onConfirm={() => void save(true)} onCancel={() => setAsk(null)}>
          <p>Every customer sees this layout on their next refresh. It replaces what is live now.</p>
        </ConfirmDialog>
      )}
      {ask?.kind === 'remove' && (
        <ConfirmDialog title={`Remove ${KIND_LABEL[sections[ask.index].kind].toLowerCase()}?`} confirmLabel="Remove section" danger onConfirm={() => removeSection(ask.index)} onCancel={() => setAsk(null)}>
          <p>{sections[ask.index].title ? `“${sections[ask.index].title}”` : 'This section'} leaves the draft. The live app does not change until you publish. To only pause it, tick Hidden instead.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
