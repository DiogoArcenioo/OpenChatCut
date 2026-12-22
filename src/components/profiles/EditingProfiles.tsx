import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ensureFont } from '../../fonts/googleFonts';
import { FONT_CATALOG, isLoadableFontFamily } from '../../fonts/googleFontCatalog';
import { Icon } from '../icons';
import { PRESETS, SOURCES, MOTION_MODES, freshProfile, loadProfiles, saveProfile, removeProfile, profileSnapshot, profileInstructions, validateProfile, type EditingProfile } from './profileModel';
import { coverFont, coverOf, paletteOf, withColor } from './profileLook';
import './profiles.css';

const MOTION = [{ id: 'low', label: 'Pouco' }, { id: 'medium', label: 'Médio' }, { id: 'high', label: 'Bastante' }] as const;
const MEDIA = [{ id: 'real', label: 'Só reais' }, { id: 'mixed', label: 'Reais e geradas' }, { id: 'generated', label: 'Mais geradas' }] as const;
const PARTS = [{ id: 'look', label: 'Visual' }, { id: 'pace', label: 'Ritmo' }, { id: 'sound', label: 'Som' }, { id: 'ai', label: 'Instruções para a IA' }] as const;
type Part = typeof PARTS[number]['id'];
type Patch = <K extends keyof EditingProfile>(key: K, value: EditingProfile[K]) => void;

function useProfiles() {
  const [profiles, setProfiles] = useState<EditingProfile[]>([]);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let alive = true;
    void loadProfiles().then((items) => { if (alive) { setProfiles(items); setReady(true); } })
      .catch(() => { if (alive) setMessage('Não foi possível carregar os perfis.'); });
    return () => { alive = false; };
  }, []);
  return { profiles, setProfiles, ready, message, setMessage };
}

/** The channel's look at a glance: its colours, and its name set in its own font. */
function ProfileCover({ profile, small }: { profile: EditingProfile; small?: boolean }) {
  const { background, text, chips } = coverOf(profile.colors);
  useEffect(() => {
    const family = profile.font.trim();
    // Offline, the cover simply keeps the interface font.
    if (family && isLoadableFontFamily(family)) void ensureFont(family, 700).catch(() => undefined);
  }, [profile.font]);
  return (
    <div className="occ-cover" data-small={small || undefined} style={{ background, color: text }}>
      <strong style={{ fontFamily: coverFont(profile.font) }}>{profile.name || 'Sem nome'}</strong>
      <span className="occ-cover-chips" aria-hidden="true">{chips.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
    </div>
  );
}

function ProfileFacts({ profile: p }: { profile: EditingProfile }) {
  return (
    <dl className="occ-facts">
      <div><dt>Cada cena</dt><dd>{p.sceneSeconds} s</dd></div>
      <div><dt>Motion</dt><dd>{MOTION.find((m) => m.id === p.motionFrequency)?.label}</dd></div>
      <div><dt>Imagens</dt><dd>{MEDIA.find((m) => m.id === p.mediaPolicy)?.label}</dd></div>
    </dl>
  );
}

export function ProfileManager() {
  const { profiles, setProfiles, ready, message, setMessage } = useProfiles();
  const [draft, setDraft] = useState<{ value: EditingProfile; original: string; isNew: boolean }>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  async function run(work: () => Promise<EditingProfile[]>, done: string) {
    if (pending.current || !ready) return;
    pending.current = true; setBusy(true); setMessage('');
    try { setProfiles(await work()); setDraft(undefined); setMessage(done); }
    catch (e) { setMessage(e instanceof Error ? e.message : 'Não foi possível salvar. Tente de novo.'); }
    finally { pending.current = false; setBusy(false); }
  }
  function open(value: EditingProfile, isNew: boolean) { setMessage(''); setDraft({ value, original: JSON.stringify(value), isNew }); }
  function close() {
    if (draft && JSON.stringify(draft.value) !== draft.original && !window.confirm('Sair sem salvar as mudanças deste perfil?')) return;
    setMessage(''); setDraft(undefined);
  }

  if (draft) {
    return <ProfileForm profile={draft.value} isNew={draft.isNew} busy={busy} message={message}
      onChange={(value) => setDraft({ ...draft, value })} onCancel={close}
      onSave={() => void run(() => saveProfile(draft.value), 'Perfil salvo.')} />;
  }
  const mine = [...profiles].sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <section className="occ-profiles">
      <div className="occ-profiles-head">
        <h2 className="occ-section-title">Seus perfis</h2>
        <span role="status">{message}</span>
        <button className="occ-btn occ-btn--primary" disabled={!ready || busy} onClick={() => open(freshProfile(), true)}><Icon name="plus" size={15} /> Criar perfil</button>
      </div>
      {ready && mine.length === 0 && (
        <div className="occ-profiles-empty"><strong>Você ainda não tem um perfil</strong><p>Crie um do zero ou comece por um dos modelos prontos.</p></div>
      )}
      <div className="occ-profile-grid">
        {mine.map((p) => (
          <article key={p.id} className="occ-profile-card">
            <button type="button" className="occ-profile-open" disabled={busy} onClick={() => open(profileSnapshot(p), false)} aria-label={`Editar ${p.name}`}><ProfileCover profile={p} /></button>
            <div className="occ-profile-body">
              {p.channel && p.channel !== p.name && <span className="occ-profile-channel">{p.channel}</span>}
              <p>{p.visualStyle}</p>
              <ProfileFacts profile={p} />
              <div className="occ-profile-actions">
                <button className="occ-btn" disabled={busy} onClick={() => open(profileSnapshot(p), false)}><Icon name="pencil" size={14} /> Editar</button>
                <span className="occ-spacer" />
                <button className="occ-icon-btn" title="Duplicar" aria-label={`Duplicar ${p.name}`} disabled={!ready || busy} onClick={() => open(freshProfile(p), true)}><Icon name="copy" size={15} /></button>
                <button className="occ-icon-btn occ-icon-btn--danger" title="Excluir" aria-label={`Excluir ${p.name}`} disabled={busy} onClick={() => { if (window.confirm('Excluir este perfil? Produções existentes manterão sua cópia.')) void run(() => removeProfile(p.id), 'Perfil excluído.'); }}><Icon name="trash" size={15} /></button>
              </div>
            </div>
          </article>
        ))}
      </div>
      <h2 className="occ-section-title occ-presets-title">Modelos prontos</h2>
      <div className="occ-presets">
        {PRESETS.map((p) => (
          <article key={p.id} className="occ-preset">
            <ProfileCover profile={p} small />
            <div><p>{p.visualStyle}</p><button className="occ-btn" disabled={!ready || busy} onClick={() => open(freshProfile(p), true)}>Usar como modelo</button></div>
          </article>
        ))}
      </div>
    </section>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: ReadonlyArray<{ id: T; label: string }>; onChange: (value: T) => void }) {
  return (
    <div className="occ-field" role="radiogroup" aria-label={label}>
      <span>{label}</span>
      <div className="occ-choice">{options.map((o) => (
        <label key={o.id}><input type="radio" checked={value === o.id} onChange={() => onChange(o.id)} /><span>{o.label}</span></label>
      ))}</div>
    </div>
  );
}
function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="occ-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}

function Palette({ colors, onChange }: { colors: string; onChange: (colors: string) => void }) {
  const palette = paletteOf(colors);
  return (
    <div className="occ-field">
      <span>Cores do canal</span>
      <div className="occ-palette">
        {palette.map((hex, i) => (
          <span key={i} className="occ-swatch">
            <input type="color" value={hex} aria-label={i === 0 ? 'Cor de fundo da capa' : `Cor ${i + 1}`} onChange={(e) => onChange(withColor(colors, i, e.target.value))} />
            <button type="button" aria-label={`Tirar a cor ${i + 1}`} title="Tirar" onClick={() => onChange(withColor(colors, i, null))}><Icon name="x" size={11} /></button>
          </span>
        ))}
        {palette.length < 6 && <button type="button" className="occ-swatch-add" aria-label="Adicionar cor" title="Adicionar cor" onClick={() => onChange(withColor(colors, palette.length, '#ffd35c'))}><Icon name="plus" size={16} /></button>}
      </div>
      <input aria-label="Cores em texto" value={colors} maxLength={240} onChange={(e) => onChange(e.target.value)} />
      <small>Clique numa cor para trocar. A primeira vira o fundo da capa.</small>
    </div>
  );
}

function ProfileForm({ profile: p, isNew, busy, message, onChange, onCancel, onSave }: { profile: EditingProfile; isNew: boolean; busy: boolean; message: string; onChange: (p: EditingProfile) => void; onCancel: () => void; onSave: () => void }) {
  const [part, setPart] = useState<Part>('look');
  const patch: Patch = (key, value) => onChange({ ...p, [key]: value });
  const problem = validateProfile(p);
  const mode = MOTION_MODES.find((m) => m.id === (p.motionCreationMode ?? 'creative'));
  const long = (key: 'visualStyle' | 'pacing' | 'transitions' | 'motionStyle' | 'musicStyle' | 'sfxStyle' | 'instructions', label: string, rows = 3) => (
    <Field label={label}><textarea rows={rows} value={p[key]} maxLength={6000} onChange={(e) => patch(key, e.target.value)} /></Field>
  );
  const volume = (key: 'musicVolume' | 'sfxVolume', label: string) => (
    <Field label={`${label}: ${p[key]}%`}><input type="range" min={0} max={100} value={p[key]} onChange={(e) => patch(key, Number(e.target.value))} /></Field>
  );
  return (
    <form className="occ-profile-form" noValidate onSubmit={(e) => { e.preventDefault(); if (!problem) onSave(); }}>
      <div className="occ-profiles-head">
        <button type="button" className="occ-btn" disabled={busy} onClick={onCancel}>Voltar</button>
        <h2 className="occ-section-title">{isNew ? 'Novo perfil' : 'Editar perfil'}</h2>
        <span role="status">{problem ?? message}</span>
        <button className="occ-btn occ-btn--primary" type="submit" disabled={busy || !!problem}>Salvar perfil</button>
      </div>
      <div className="occ-form-columns">
        <fieldset disabled={busy}>
          <div className="occ-form-tabs" role="tablist" aria-label="Partes do perfil">
            {PARTS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={part === t.id} onClick={() => setPart(t.id)}>{t.label}</button>)}
          </div>
          <div className="occ-form-part" role="tabpanel" aria-label={PARTS.find((t) => t.id === part)?.label}>
            {part === 'look' && <>
              <div className="occ-form-pair">
                <Field label="Nome do perfil"><input value={p.name} maxLength={240} onChange={(e) => patch('name', e.target.value)} /></Field>
                <Field label="Canal"><input value={p.channel} maxLength={240} onChange={(e) => patch('channel', e.target.value)} /></Field>
              </div>
              <Palette colors={p.colors} onChange={(colors) => patch('colors', colors)} />
              <Field label="Fonte dos títulos">
                <input list="occ-profile-fonts" value={p.font} maxLength={240} onChange={(e) => patch('font', e.target.value)} />
                <datalist id="occ-profile-fonts">{FONT_CATALOG.map((f) => <option key={f.family} value={f.family} />)}</datalist>
              </Field>
              {long('visualStyle', 'Como as imagens devem ser')}
              <Choice label="Tipo de imagem" value={p.mediaPolicy} options={MEDIA} onChange={(v) => patch('mediaPolicy', v)} />
            </>}
            {part === 'pace' && <>
              <Field label={`Duração média de cada cena: ${p.sceneSeconds} s`}><input type="range" min={1} max={60} value={p.sceneSeconds} onChange={(e) => patch('sceneSeconds', Number(e.target.value))} /></Field>
              {long('pacing', 'Ritmo da edição')}
              {long('transitions', 'Transições')}
              <Choice label="Quanto motion usar" value={p.motionFrequency} options={MOTION} onChange={(v) => patch('motionFrequency', v)} />
              {long('motionStyle', 'Estilo dos motions')}
              <Choice label="Liberdade da IA para criar motions" value={p.motionCreationMode ?? 'creative'} options={MOTION_MODES} onChange={(v) => patch('motionCreationMode', v)} />
              <small className="occ-form-note">{mode?.instruction}</small>
            </>}
            {part === 'sound' && <>
              {long('musicStyle', 'Trilha sonora')}
              {volume('musicVolume', 'Volume da música')}
              {long('sfxStyle', 'Efeitos sonoros')}
              {volume('sfxVolume', 'Volume dos efeitos')}
            </>}
            {part === 'ai' && <>
              {long('instructions', 'O que a IA deve sempre seguir', 8)}
              <div className="occ-field"><span>Onde buscar imagens e sons</span>
                <div className="occ-sources">{SOURCES.map((s) => (
                  <label key={s.id}><input type="checkbox" checked={p.sources.includes(s.id)} onChange={(e) => patch('sources', e.target.checked ? [...p.sources, s.id] : p.sources.filter((id) => id !== s.id))} />{s.label}</label>
                ))}</div>
              </div>
            </>}
          </div>
        </fieldset>
        <aside className="occ-form-preview" aria-label="Prévia do perfil">
          <div className="occ-profile-card"><ProfileCover profile={p} /><div className="occ-profile-body">{p.channel && p.channel !== p.name && <span className="occ-profile-channel">{p.channel}</span>}<p>{p.visualStyle}</p><ProfileFacts profile={p} /></div></div>
        </aside>
      </div>
    </form>
  );
}

export function ProfileSelection({profile,disabled,onApply}:{profile?:EditingProfile;disabled:boolean;onApply:(profile:EditingProfile|undefined)=>Promise<void>}){
 const {profiles,ready,message}=useProfiles();const [choice,setChoice]=useState('');const [preview,setPreview]=useState(false);
 const all=[...PRESETS,...profiles];const selected=all.find(p=>p.id===choice);
 return <div className="occ-profile-selection"><strong>Perfil de edição</strong><p>{profile?'Aplicado: '+profile.name:'Nenhum perfil aplicado.'} A produção mantém uma cópia das regras para evitar alterações inesperadas.</p>
 <div className="occ-profile-row"><select aria-label="Selecionar perfil" value={choice} disabled={disabled||!ready} onChange={e=>setChoice(e.target.value)}><option value="">Escolher perfil</option>{all.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><button className="occ-btn" disabled={disabled||!selected} onClick={()=>{if(selected)void onApply(profileSnapshot(selected));}}>Aplicar</button>{profile&&<button className="occ-btn" disabled={disabled} onClick={()=>void onApply(undefined)}>Remover</button>}</div>
 {profile&&<><button className="occ-btn" type="button" onClick={()=>setPreview(v=>!v)}>{preview?'Ocultar regras':'Ver regras aplicadas'}</button>{preview&&<pre>{profileInstructions(profile)}</pre>}</>}<small>{message||'Edite os perfis na tela inicial.'}</small></div>;
}
