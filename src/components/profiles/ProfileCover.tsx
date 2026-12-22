import { useEffect } from 'react';
import { ensureFont } from '../../fonts/googleFonts';
import { isLoadableFontFamily } from '../../fonts/googleFontCatalog';
import { PRESETS, type EditingProfile } from './profileModel';
import { coverFont, coverOf } from './profileLook';

/** The channel's look at a glance: its colours, and its name set in its own font. */
export function ProfileCover({ profile, small }: { profile: EditingProfile; small?: boolean }) {
  const { background, text, chips } = coverOf(profile.colors);
  useEffect(() => {
    const family = profile.font.trim();
    // Offline, the cover simply keeps the interface font.
    if (family && isLoadableFontFamily(family)) void ensureFont(family, 700).catch(() => undefined);
  }, [profile.font]);
  return (
    <span className="occ-cover" data-small={small || undefined} style={{ background, color: text }}>
      <strong style={{ fontFamily: coverFont(profile.font) }}>{profile.name || 'Sem nome'}</strong>
      <span className="occ-cover-chips" aria-hidden="true">{chips.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
    </span>
  );
}

/** Pick one editing style, or none, by its cover. */
export function StylePicker({ profiles, value, disabled, onChange }: { profiles: readonly EditingProfile[]; value: string; disabled?: boolean; onChange: (profile: EditingProfile | undefined) => void }) {
  const option = (id: string, label: string, profile?: EditingProfile) => (
    <label key={id || 'none'} className="occ-style-option">
      <input type="radio" name="occ-style" checked={value === id} disabled={disabled} onChange={() => onChange(profile)} aria-label={label} />
      {profile ? <ProfileCover profile={profile} small /> : <span className="occ-cover occ-cover-none" data-small><strong>Sem estilo</strong></span>}
    </label>
  );
  return (
    <div className="occ-style-picker" role="radiogroup" aria-label="Estilo de edição">
      {option('', 'Sem estilo')}
      {[...profiles].sort((a, b) => b.updatedAt - a.updatedAt).map((p) => option(p.id, p.name, p))}
      {PRESETS.map((p) => option(p.id, `${p.name} (modelo pronto)`, p))}
    </div>
  );
}
