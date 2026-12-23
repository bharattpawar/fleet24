import { useState } from 'react';
import { ChevronDown, ImageOff, MapPin, Search, User } from 'lucide-react';
import { imageRefUrl } from '@/lib/api/media';
import { IMAGE_SLOTS } from '@/components/media/checkImageFile';
import { NOT_LIVE, type Section, type Target } from './sections';

/** The customer app's narrowest common phone; everything inside is drawn at real size. */
const GUTTER = 'px-4';

function Picture({ value, alt = '', className }: { value?: string; alt?: string; className?: string }) {
  const [failed, setFailed] = useState<string>();
  const src = imageRefUrl(value);
  if (!src || failed === src) {
    return <span className={`grid place-items-center bg-[#EEF3EF] text-[#5F6E66] ${className ?? ''}`}><ImageOff size={18} aria-label="No picture" /></span>;
  }
  return <img src={src} alt={alt} className={`object-contain ${className ?? ''}`} onError={() => setFailed(src)} />;
}

function Banner({ section }: { section: Section }) {
  const [size, setSize] = useState<{ src: string; width: number; height: number }>();
  const src = imageRefUrl(section.image);
  // A wide photo fills the banner. A cut-out (square) photo stands beside the text, always in full.
  const measured = size && size.src === src ? size : undefined;
  const fills = Boolean(measured && !section.imageLeft && measured.width / measured.height >= 1.6);
  const measure = (event: React.SyntheticEvent<HTMLImageElement>) => {
    if (src) setSize({ src, width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight });
  };
  return (
    <div className="w-[328px] shrink-0">
      <div className="relative h-[164px] overflow-hidden rounded-2xl bg-[linear-gradient(155deg,#193B2C_0%,#24533F_48%,#397658_100%)] text-white">
        {section.imageLeft && <Picture value={section.imageLeft} className="absolute bottom-2 left-2 h-[76px] w-[84px] !bg-transparent" />}
        {src && <img src={src} alt={section.imageAlt ?? ''} onLoad={measure}
          className={fills ? 'absolute inset-0 h-full w-full object-cover' : `absolute bottom-2 right-2 object-contain ${section.imageLeft ? 'h-[76px] w-[84px]' : 'h-[120px] w-[132px]'}`} />}
        {fills && <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(15,35,26,.82)_0%,rgba(15,35,26,.45)_55%,rgba(15,35,26,0)_100%)]" />}
        <div className={`relative flex h-full flex-col gap-1 p-4 ${section.imageLeft ? 'items-center text-center' : 'max-w-[190px] justify-center'}`}>
          {section.eyebrow && <span className="text-[11px] font-extrabold tracking-wider text-[#D9F078]">{section.eyebrow}</span>}
          <strong className="line-clamp-2 text-[19px] leading-[23px] font-extrabold">{section.title || 'No title yet'}</strong>
          {section.subtitle && <span className="line-clamp-2 text-xs leading-[17px]">{section.subtitle}</span>}
          {section.cta && <span className="mt-1 w-fit rounded-full bg-[#D9F078] px-3.5 py-1 text-[11px] font-extrabold text-[#193B2C]">{section.cta}</span>}
        </div>
      </div>
      {measured && !fills && !section.imageLeft && (
        <p className="mt-1 text-[11px] text-[#5F6E66]">This photo is {measured.width} × {measured.height}, so it sits beside the text. {IMAGE_SLOTS.banner.hint} fills the banner.</p>
      )}
    </div>
  );
}

const Title = ({ children }: { children: React.ReactNode }) => <h4 className={`${GUTTER} mb-3 text-[17px] font-extrabold`}>{children}</h4>;

/** What the customer's own location decides is shown as an empty frame, never as made-up shops. */
const LivePart = ({ children }: { children: React.ReactNode }) => (
  <p className="mx-4 rounded-xl border border-dashed border-[#C9D8CE] bg-[#F5F8F5] px-3 py-5 text-center text-xs text-[#5F6E66]">{children}</p>
);

/** The customer app Home at 360 wide, in the app's own order: search, banners, cuisines, then the other sections. */
export function HomePreview({ sections, name }: { sections: Section[]; name: (target: Target) => string }) {
  const shown = sections.filter(section => !section.hidden);
  const banners = shown.filter(section => section.kind === 'banner');
  const cuisines = shown.filter(section => section.kind === 'category');
  const rest = shown.filter(section => ['tiles', 'rail', 'row'].includes(section.kind));
  const hint = shown.find(section => section.kind === 'search_hints')?.hints?.find(text => text.trim());
  const allShortcuts = shown.find(section => section.kind === 'shortcuts')?.shortcuts ?? [];
  const live = allShortcuts.filter(item => !NOT_LIVE.includes(item.action));
  const shortcuts = live.length > 1 ? live : [];
  return (
    <section aria-label="Phone preview, 360 wide" className="w-[362px] max-w-full overflow-x-auto rounded-[20px] border border-[#C9D8CE] bg-white">
      <div className="w-[360px] pb-6 text-[#17211B]">
        <div className="bg-[linear-gradient(155deg,#193B2C_0%,#24533F_48%,#397658_100%)] pt-3 pb-4 text-white">
          <div className={`${GUTTER} mb-3`}>
            <div className="grid h-11 grid-cols-2 rounded-2xl border border-white/15 bg-[#1B422F] p-[3px] text-center text-sm font-extrabold">
              <span className="grid place-items-center rounded-xl bg-white text-[#24533F]">Food</span><span className="grid place-items-center">Grocery</span>
            </div>
          </div>
          <div className={`${GUTTER} mb-3 flex items-center gap-2`}>
            <MapPin size={17} aria-hidden="true" />
            <span className="flex flex-1 items-center gap-1 text-[15px] font-extrabold">Customer’s address <ChevronDown size={16} aria-hidden="true" /></span>
            <span className="grid h-10 w-10 place-items-center rounded-full bg-white/15"><User size={18} aria-hidden="true" /></span>
          </div>
          {shortcuts.length > 0 && (
            <div className={`${GUTTER} mb-3 flex gap-3 overflow-x-auto`}>
              {shortcuts.map((item, index) => (
                <span key={index} className={`relative flex h-20 w-[73px] shrink-0 flex-col items-center justify-end rounded-[18px] border pb-2 text-[11px] font-extrabold ${index === 0 ? 'border-[#D9F078] bg-[#D9F078]/15' : 'border-white/15 bg-[#1B422F]'}`}>
                  <Picture value={item.image} alt={item.alt} className="absolute top-1.5 h-12 w-[54px] !bg-transparent" />
                  {item.badge && <span className="absolute top-10 rounded-md bg-[#3F7453] px-1.5">{item.badge}</span>}
                  {item.title}
                </span>
              ))}
            </div>
          )}
          <div className={`${GUTTER} flex gap-2`}>
            <span className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-xl bg-white px-3 text-[15px] text-[#5F6E66]"><Search size={18} aria-hidden="true" /><span className="truncate">Search for {hint ? `‘${hint}’` : 'food'}</span></span>
            <span className="grid h-12 w-[50px] place-items-center rounded-xl bg-white text-[11px] font-extrabold text-[#17211B]">VEG</span>
          </div>
        </div>

        {banners.length > 0 && (
          <div className={`${GUTTER} mt-4 flex snap-x gap-3 overflow-x-auto pb-1`} tabIndex={banners.length > 1 ? 0 : undefined} aria-label="Banners">
            {banners.map((section, index) => <Banner key={index} section={section} />)}
          </div>
        )}

        {cuisines.length > 0 && (
          <div className="mt-6">
            <Title>What’s on your mind?</Title>
            <div className={`${GUTTER} grid auto-cols-[78px] grid-flow-col gap-3 overflow-x-auto pb-1 ${cuisines.length > 8 ? 'grid-rows-2' : ''}`} tabIndex={0} aria-label="Cuisines">
              {cuisines.map((section, index) => (
                <span key={index} className="flex flex-col items-center gap-1 text-center text-xs font-semibold">
                  <Picture value={section.image} alt={section.imageAlt} className="h-[72px] w-[72px] rounded-full" />
                  <span className="w-full truncate">{section.title || 'No title'}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {rest.map((section, index) => (
          <div key={index} className="mt-6">
            {section.title && <Title>{section.title}</Title>}
            {section.kind === 'tiles' && (
              <div className={`${GUTTER} flex gap-2 overflow-x-auto pb-1`} tabIndex={0} aria-label="Offer tiles">
                {section.targets.map((tile, tileIndex) => (
                  <span key={tileIndex} className="flex h-[108px] w-[76px] shrink-0 flex-col items-center rounded-xl bg-[#EAF2EC] p-1.5 text-center text-[11px] leading-[14px]">
                    <strong className="w-full truncate">{tile.title || 'No title'}</strong>
                    <span className="w-full truncate text-[#5F6E66]">{tile.subtitle}</span>
                    <Picture value={tile.image} alt={tile.alt} className="mt-auto h-[62px] w-[68px] !bg-transparent" />
                  </span>
                ))}
              </div>
            )}
            {section.kind === 'rail' && <>
              <div className="mx-4 mb-3 flex rounded-full bg-[#EEF3EF] p-1 text-center text-[11px] font-extrabold">
                {section.tabs?.map((tab, tabIndex) => <span key={tabIndex} className={`min-w-0 flex-1 truncate rounded-full px-2 py-1.5 ${tabIndex === 0 ? 'bg-white text-[#24533F] shadow-sm' : 'text-[#4A5750]'}`}>{tab.label || 'No label'}</span>)}
              </div>
              <LivePart>Restaurants near the customer appear here.</LivePart>
            </>}
            {section.kind === 'row' && (
              <div className={`${GUTTER} flex gap-2.5 overflow-x-auto pb-1`} tabIndex={0} aria-label="Picked cards">
                {section.targets.map((target, targetIndex) => (
                  <span key={targetIndex} className="w-[107px] shrink-0 text-xs font-bold">
                    <span className="mb-1 grid h-28 place-items-center rounded-xl bg-[#EEF3EF] px-2 text-center text-[11px] font-normal text-[#5F6E66]">Photo from the {target.type}</span>
                    <span className="line-clamp-2">{name(target)}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}

        <div className="mt-6">
          <Title>Restaurants near you</Title>
          <LivePart>The customer’s location decides this list.</LivePart>
        </div>
      </div>
    </section>
  );
}
