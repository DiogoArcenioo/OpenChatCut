import {useEffect,useRef,useState,type CSSProperties} from 'react';
import {theme} from '../../theme';
import {PRESETS,SOURCES,MOTION_MODES,freshProfile,loadProfiles,saveProfile,removeProfile,profileSnapshot,profileInstructions,validateProfile,type EditingProfile} from './profileModel';
import './profiles.css';
const btn:CSSProperties={border:'1px solid '+theme.border,background:theme.panel,color:theme.text,borderRadius:6,padding:'8px 12px',cursor:'pointer'};
function useProfiles(){
 const [profiles,setProfiles]=useState<EditingProfile[]>([]);const [ready,setReady]=useState(false);const [message,setMessage]=useState('');
 useEffect(()=>{let alive=true;void loadProfiles().then(items=>{if(alive){setProfiles(items);setReady(true);}}).catch(()=>{if(alive)setMessage('Não foi possível carregar os perfis.');});return()=>{alive=false;};},[]);
 return {profiles,setProfiles,ready,message,setMessage};
}
export function ProfileManager(){
 const {profiles,setProfiles,ready,message,setMessage}=useProfiles();const [expanded,setExpanded]=useState(false);const [draft,setDraft]=useState<EditingProfile>();const [busy,setBusy]=useState(false);const pending=useRef(false);
 async function run(work:()=>Promise<EditingProfile[]>){if(pending.current||!ready)return;pending.current=true;setBusy(true);setMessage('');try{setProfiles(await work());setDraft(undefined);setMessage('Perfis atualizados.');}catch(e){setMessage(e instanceof Error?e.message:'Falha ao salvar.');}finally{pending.current=false;setBusy(false);}}
 return <section className="occ-profiles" style={{color:theme.text}}><div className="occ-profile-row"><h2>Perfis de edição</h2><button style={btn} onClick={()=>setExpanded(v=>!v)}>{expanded?'Recolher':'Gerenciar perfis'}</button></div>{expanded&&<>
 <p>Salve um estilo por canal e reutilize suas preferências em diferentes produções.</p><button style={btn} disabled={!ready||busy} onClick={()=>setDraft(freshProfile())}>＋ Criar perfil</button>
 <div className="occ-profile-grid">{[...PRESETS,...profiles].map(p=><article key={p.id} style={{background:theme.panel,borderColor:theme.border}}><strong>{p.name}</strong><small>{p.channel|| (p.id.startsWith('preset-')?'Modelo inicial':'Perfil personalizado')}</small><p>{p.visualStyle}</p><div className="occ-profile-row"><button style={btn} disabled={!ready||busy} onClick={()=>setDraft(freshProfile(p))}>Usar como modelo</button>{!p.id.startsWith('preset-')&&<><button style={btn} disabled={busy} onClick={()=>setDraft(profileSnapshot(p))}>Editar</button><button style={btn} disabled={busy} onClick={()=>{if(confirm('Excluir este perfil? Produções existentes manterão sua cópia.'))void run(()=>removeProfile(p.id));}}>Excluir</button></>}</div></article>)}</div>
 {draft&&<ProfileForm profile={draft} busy={busy} onChange={setDraft} onCancel={()=>setDraft(undefined)} onSave={()=>void run(()=>saveProfile(draft))}/>}
 </>}<p role="status">{message}</p></section>;
}
function ProfileForm({profile:p,busy,onChange,onCancel,onSave}:{profile:EditingProfile;busy:boolean;onChange:(p:EditingProfile)=>void;onCancel:()=>void;onSave:()=>void}){
 function patch<K extends keyof EditingProfile>(key:K,value:EditingProfile[K]){onChange({...p,[key]:value});}
 const textFields:[keyof Pick<EditingProfile,'name'|'channel'|'font'|'colors'>,string][]=[['name','Nome do perfil'],['channel','Canal'],['font','Fonte preferida'],['colors','Paleta de cores']];
 const longFields:[keyof Pick<EditingProfile,'visualStyle'|'pacing'|'transitions'|'motionStyle'|'musicStyle'|'sfxStyle'|'instructions'>,string][]=[['visualStyle','Estilo visual'],['pacing','Ritmo da edição'],['transitions','Transições'],['motionStyle','Estilo de motion graphics'],['musicStyle','Trilha sonora'],['sfxStyle','Efeitos sonoros'],['instructions','Instruções permanentes para a IA']];
 return <form className="occ-profile-form" style={{background:theme.panel,borderColor:theme.border}} onSubmit={e=>{e.preventDefault();onSave();}}><h3>Personalizar perfil</h3><fieldset disabled={busy}><div className="occ-profile-fields">{textFields.map(([key,label])=><label key={key}>{label}<input value={p[key]} maxLength={240} required={key==='name'} onChange={e=>patch(key,e.target.value)}/></label>)}
 <label>Duração média de cena (s)<input type="number" min={1} max={60} value={p.sceneSeconds} onChange={e=>patch('sceneSeconds',Number(e.target.value))}/></label>
 <label>Frequência de motion graphics<select value={p.motionFrequency} onChange={e=>patch('motionFrequency',e.target.value as EditingProfile['motionFrequency'])}><option value="low">Baixa</option><option value="medium">Média</option><option value="high">Alta</option></select></label>
 <label>Liberdade criativa dos motions<select value={p.motionCreationMode??'creative'} onChange={e=>patch('motionCreationMode',e.target.value as EditingProfile['motionCreationMode'])}>{MOTION_MODES.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select><small>{MOTION_MODES.find(m=>m.id===(p.motionCreationMode??'creative'))?.instruction}</small></label>
 <label>Preferência de mídia<select value={p.mediaPolicy} onChange={e=>patch('mediaPolicy',e.target.value as EditingProfile['mediaPolicy'])}><option value="real">Registros reais</option><option value="mixed">Reais e geradas</option><option value="generated">Priorizar geradas</option></select></label>
 {([['musicVolume','Volume da música'],['sfxVolume','Volume dos efeitos']] as const).map(([key,label])=><label key={key}>{label} ({p[key]}%)<input type="range" min={0} max={100} value={p[key]} onChange={e=>patch(key,Number(e.target.value))}/></label>)}</div>
 <div className="occ-profile-fields">{longFields.map(([key,label])=><label key={key}>{label}<textarea rows={3} value={p[key]} maxLength={6000} onChange={e=>patch(key,e.target.value)}/></label>)}</div>
 <strong>Fontes preferenciais</strong><div className="occ-profile-row">{SOURCES.map(s=><label key={s.id}><input type="checkbox" checked={p.sources.includes(s.id)} onChange={e=>patch('sources',e.target.checked?[...p.sources,s.id]:p.sources.filter(id=>id!==s.id))}/>{s.label}</label>)}</div>
 <p>Volumes são preferências relativas para a futura automação, não valores de mixagem já aplicados.</p><div className="occ-profile-row"><button style={btn} type="submit" disabled={!!validateProfile(p)}>Salvar perfil</button><button style={btn} type="button" onClick={onCancel}>Cancelar</button></div></fieldset></form>;
}
export function ProfileSelection({profile,disabled,onApply}:{profile?:EditingProfile;disabled:boolean;onApply:(profile:EditingProfile|undefined)=>Promise<void>}){
 const {profiles,ready,message}=useProfiles();const [choice,setChoice]=useState('');const [preview,setPreview]=useState(false);
 const all=[...PRESETS,...profiles];const selected=all.find(p=>p.id===choice);
 return <div className="occ-profile-selection"><strong>Perfil de edição</strong><p>{profile?'Aplicado: '+profile.name:'Nenhum perfil aplicado.'} A produção mantém uma cópia das regras para evitar alterações inesperadas.</p>
 <div className="occ-profile-row"><select aria-label="Selecionar perfil" value={choice} disabled={disabled||!ready} onChange={e=>setChoice(e.target.value)}><option value="">Escolher perfil</option>{all.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><button style={btn} disabled={disabled||!selected} onClick={()=>{if(selected)void onApply(profileSnapshot(selected));}}>Aplicar</button>{profile&&<button style={btn} disabled={disabled} onClick={()=>void onApply(undefined)}>Remover</button>}</div>
 {profile&&<><button style={btn} type="button" onClick={()=>setPreview(v=>!v)}>{preview?'Ocultar regras':'Ver regras aplicadas'}</button>{preview&&<pre>{profileInstructions(profile)}</pre>}</>}<small>{message||'Configure perfis personalizados na tela inicial. A aplicação automática na timeline será integrada posteriormente.'}</small></div>;
}
