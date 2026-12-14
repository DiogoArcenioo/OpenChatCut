import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { GuidedHelp } from '../help/GuidedHelp';
import { theme } from '../../theme';
import { navigateTo } from '../../app/appShell';
import { createScript, deleteScript, duplicateScript, listScripts, newBlock, narrationWords, readScript, saveScript, scriptMarkdown, type ScriptProject, type ScriptBlock } from './scriptProjects';
import './scriptWorkspace.css';

const button: CSSProperties = { border: '1px solid '+theme.border, background: theme.panel, color: theme.text, padding: '8px 12px', borderRadius: 6, cursor: 'pointer' };
function download(project: ScriptProject, markdown: boolean) {
  const text = markdown ? scriptMarkdown(project) : [project.title, ...project.blocks.map(b => b.text)].join('\n\n');
  const url = URL.createObjectURL(new Blob([text], {type:'text/plain;charset=utf-8'}));
  const a = document.createElement('a'); a.href=url; a.download=(project.title.replace(/[^\p{L}\p{N} _-]/gu,'').trim() || 'roteiro')+(markdown?'.md':'.txt'); a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function ScriptProjects() {
  const [items,setItems] = useState<ScriptProject[]>([]);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [query,setQuery] = useState('');
  async function refresh() { setItems(await listScripts()); }
  useEffect(()=>{ void refresh().catch(()=>setError('Não foi possível carregar os roteiros.')); },[]);
  async function run(work:()=>Promise<void>) {
    setBusy(true); setError('');
    try { await work(); await refresh(); } catch { setError('Não foi possível concluir a operação. Tente novamente.'); } finally { setBusy(false); }
  }
  return <section className="occ-writing-list" style={{color:theme.text}}>
    <div className="occ-writing-header"><h2>Meus roteiros</h2><input aria-label="Pesquisar roteiros" placeholder="Pesquisar roteiros" value={query} onChange={e=>setQuery(e.target.value)} /><button style={button} disabled={busy} onClick={()=>void run(async()=>{const p=await createScript(); navigateTo('#/script/'+p.id);})}>＋ Novo roteiro</button></div>
    {error && <p role="alert">{error}</p>}
    <div className="occ-writing-grid">{items.filter(p=>p.title.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(p=><article key={p.id} style={{background:theme.panel,border:'1px solid '+theme.border}}>
      <button className="occ-writing-open" style={{color:theme.text}} onClick={()=>navigateTo('#/script/'+p.id)}>▤ <strong>{p.title || 'Sem título'}</strong><small>{narrationWords(p)} palavras · {new Date(p.updatedAt).toLocaleDateString('pt-BR')}</small></button>
      <div className="occ-writing-actions"><button style={button} disabled={busy} onClick={()=>void run(()=>duplicateScript(p))}>Duplicar</button><button style={button} onClick={()=>navigateTo('#/production/'+p.id)}>Produzir vídeo</button><button style={button} onClick={()=>download(p,true)}>Exportar</button><button style={button} disabled={busy} onClick={()=>{if(window.confirm('Excluir este roteiro?'))void run(()=>deleteScript(p));}}>Excluir</button></div>
    </article>)}</div>
    {items.length===0 && <p style={{color:theme.textDim}}>Crie um roteiro para começar a escrever.</p>}
  </section>;
}
export function ScriptRoute({id}:{id:string}) {
  const [project,setProject] = useState<ScriptProject>();
  const [error,setError] = useState('');
  useEffect(()=>{let alive=true; void readScript(id).then(p=>{if(alive){setProject(p);if(!p)setError('Roteiro não encontrado.');}}).catch(()=>{if(alive)setError('Não foi possível abrir o roteiro.');});return()=>{alive=false;};},[id]);
  if(!project)return <main style={{padding:24,color:theme.text,background:theme.bg,minHeight:'100vh'}}><button style={button} onClick={()=>navigateTo('#/')}>Voltar</button><p role="status">{error || 'Carregando roteiro…'}</p></main>;
  return <ScriptEditor initial={project}/>;
}
function ScriptEditor({initial}:{initial:ScriptProject}) {
  const [project,setProject] = useState(initial);
  const current = useRef(initial);
  const saved = useRef(initial);
  const [status,setStatus] = useState('Salvo');
  const [outline,setOutline] = useState(true);
  const [active,setActive] = useState(initial.blocks[0]?.id ?? '');
  const [revision,setRevision] = useState(0);
  const undo = useRef<ScriptProject[]>([]);
  const redo = useRef<ScriptProject[]>([]);
  const refs = useRef(new Map<string, HTMLTextAreaElement>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inFlight = useRef<Promise<void>>(Promise.resolve());
  const alive = useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;clearTimeout(timer.current);if(current.current!==saved.current)void flush();};},[]);
  function flush(): Promise<void> {
    clearTimeout(timer.current);
    const snapshot=current.current;
    const task=inFlight.current.catch(()=>undefined).then(async()=>{
      if(saved.current===snapshot)return;
      await saveScript(snapshot); saved.current=snapshot;
    });
    inFlight.current=task;
    void task.then(()=>{if(alive.current&&current.current===snapshot)setStatus('Salvo');},()=>{if(alive.current)setStatus('Falha ao salvar — tente novamente');});
    return task;
  }
  useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(current.current!==saved.current){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[]);
  function apply(next:ScriptProject, record=true) {
    if(record){undo.current.push(current.current);if(undo.current.length>100)undo.current.shift();redo.current=[];}
    const snapshot={...next,updatedAt:Date.now()};current.current=snapshot;setProject(snapshot);setStatus('Salvando…');setRevision(v=>v+1);
    clearTimeout(timer.current);timer.current=setTimeout(()=>{void flush().catch(()=>undefined);},350);
  }
  function updateBlock(id:string, patch:Partial<ScriptBlock>){apply({...current.current,blocks:current.current.blocks.map(b=>b.id===id?{...b,...patch}:b)});}
  function focus(id:string){setActive(id);requestAnimationFrame(()=>{const el=refs.current.get(id);el?.focus();el?.scrollIntoView({block:'nearest',behavior:'smooth'});});}
  function insert(kind:ScriptBlock['kind']) {
    const blocks=[...current.current.blocks];const at=blocks.findIndex(b=>b.id===active);const block=newBlock(kind);blocks.splice(at<0?blocks.length:at+1,0,block);apply({...current.current,blocks});focus(block.id);
  }
  function step(back:boolean){const from=back?undo.current:redo.current;const to=back?redo.current:undo.current;const next=from.pop();if(next){to.push(current.current);apply(next,false);}}
  const words=narrationWords(project);const seconds=Math.round(words/145*60);
  const duration=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  return <main className="occ-script-workspace" style={{background:theme.bg,color:theme.text}} data-revision={revision}>
    <header className="occ-script-bar"><button style={button} onClick={async()=>{try{await flush();navigateTo('#/');}catch{/* stay on page */}}}>← Projetos</button><strong>Editor de roteiros</strong><GuidedHelp screen="script"/><span role="status">{status}</span><button style={button} onClick={()=>void flush().catch(()=>undefined)}>Salvar</button><button style={{...button,background:theme.accent,color:theme.onAccent}} disabled={!narrationWords(project)} onClick={async()=>{try{await flush();navigateTo('#/production/'+current.current.id);}catch{/* preserve unsaved script */}}}>Produzir vídeo</button></header>
    <div className="occ-script-tools">
      <button style={button} disabled={!undo.current.length} onClick={()=>step(true)}>Desfazer</button><button style={button} disabled={!redo.current.length} onClick={()=>step(false)}>Refazer</button>
      <button style={button} onClick={()=>{if(active)updateBlock(active,{kind:'chapter'});else insert('chapter');}}>Título de capítulo</button>
      <button style={button} onClick={()=>{if(active)updateBlock(active,{kind:'paragraph'});else insert('paragraph');}}>Texto normal</button>
      <button style={button} onClick={()=>insert('chapter')}>＋ Capítulo</button><button style={button} onClick={()=>insert('paragraph')}>＋ Parágrafo</button>
      <button style={button} onClick={()=>{const blocks=current.current.blocks.filter(b=>b.id!==active);const next=blocks.length?blocks:[newBlock()];apply({...current.current,blocks:next});focus(next[0]!.id);}}>Excluir trecho</button>
      <button style={button} onClick={()=>setOutline(v=>!v)}>Capítulos</button><button style={button} onClick={()=>download(current.current,false)}>TXT</button><button style={button} onClick={()=>download(current.current,true)}>Markdown</button>
    </div>
    <div className="occ-script-body">
      {outline&&<aside style={{background:theme.panel}}><strong>Capítulos</strong>{project.blocks.filter(b=>b.kind==='chapter').map((b,i)=><button key={b.id} style={button} onClick={()=>focus(b.id)}>{b.text||'Capítulo '+(i+1)}</button>)}</aside>}
      <div className="occ-script-scroll"><article className="occ-script-paper">
        <textarea className="occ-script-title" rows={1} aria-label="Título do vídeo" placeholder="Título do vídeo" value={project.title} onChange={e=>apply({...current.current,title:e.target.value})} onInput={e=>{e.currentTarget.style.height='auto';e.currentTarget.style.height=e.currentTarget.scrollHeight+'px';}}/>
        {project.blocks.map(b=><AutoBlock key={b.id} block={b} register={el=>{if(el)refs.current.set(b.id,el);else refs.current.delete(b.id);}} onFocus={()=>setActive(b.id)} onChange={text=>updateBlock(b.id,{text})} onEnter={(before,after)=>{const blocks=[...current.current.blocks];const at=blocks.findIndex(x=>x.id===b.id);if(at<0)return;const next=newBlock('paragraph',after);blocks[at]={...b,text:before};blocks.splice(at+1,0,next);apply({...current.current,blocks});focus(next.id);}}/>)}
      </article></div>
    </div>
    <footer className="occ-script-bar"><span>{words} palavras · {project.blocks.filter(b=>b.kind==='chapter').length} capítulos</span><span>~{duration} de narração (145 palavras/min)</span></footer>
  </main>;
}
function AutoBlock({block,register,onFocus,onChange,onEnter}:{block:ScriptBlock;register:(el:HTMLTextAreaElement|null)=>void;onFocus:()=>void;onChange:(text:string)=>void;onEnter:(before:string,after:string)=>void}) {
  const ref=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{const el=ref.current;if(el){el.style.height='auto';el.style.height=el.scrollHeight+'px';}},[block.text,block.kind]);
  useEffect(()=>{register(ref.current);return()=>register(null);},[block.id]);
  return <textarea ref={ref} rows={1} className={'occ-script-block '+(block.kind==='chapter'?'occ-script-chapter':'')} aria-label={block.kind==='chapter'?'Título de capítulo':'Texto do roteiro'} placeholder={block.kind==='chapter'?'Título do capítulo':'Escreva seu roteiro…'} value={block.text} onFocus={onFocus} onChange={e=>onChange(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();const el=e.currentTarget;onEnter(el.value.slice(0,el.selectionStart),el.value.slice(el.selectionEnd));}}}/>;
}
