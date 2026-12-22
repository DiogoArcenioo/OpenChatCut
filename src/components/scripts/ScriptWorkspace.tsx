import { useEffect, useRef, useState } from 'react';
import { ModeToggle } from '../settings/ModeToggle';
import { GuidedHelp } from '../help/GuidedHelp';
import { navigateTo } from '../../app/appShell';
import { Icon } from '../icons';
import { ScriptWritingPanel } from './ScriptWritingPanel';
import type { WritingTarget } from './scriptWriting';
import { createScript, deleteScript, duplicateScript, listScripts, newBlock, narrationWords, readScript, saveScript, scriptMarkdown, type ScriptProject, type ScriptBlock } from './scriptProjects';
import './scriptWorkspace.css';

function fitTextarea(input: HTMLTextAreaElement) {
  input.style.height = 'auto';
  input.style.height = input.scrollHeight + 'px';
}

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
  return <section className="occ-writing-list">
    <div className="occ-writing-header"><h2 className="occ-section-title">Meus roteiros</h2><label className="occ-search"><Icon name="search" size={13}/><input aria-label="Pesquisar roteiros" placeholder="Pesquisar roteiros" value={query} onChange={e=>setQuery(e.target.value)} /></label><button className="occ-btn occ-btn--primary" disabled={busy} onClick={()=>void run(async()=>{const p=await createScript(); navigateTo('#/script/'+p.id);})}><Icon name="plus" size={14}/> Novo roteiro</button></div>
    {error && <p role="alert">{error}</p>}
    <div className="occ-writing-grid">{items.filter(p=>p.title.toLocaleLowerCase().includes(query.toLocaleLowerCase())).map(p=><article key={p.id}>
      <button className="occ-writing-open" onClick={()=>navigateTo('#/script/'+p.id)}><span className="occ-writing-sheet" aria-hidden="true"><i/><i/><i/><i/></span><strong>{p.title || 'Sem título'}</strong><small>{narrationWords(p)} palavras · {new Date(p.updatedAt).toLocaleDateString('pt-BR')}</small></button>
      <div className="occ-writing-actions"><button className="occ-btn occ-btn--accent-ghost" onClick={()=>navigateTo('#/production/'+p.id)}><Icon name="film" size={13}/> Produzir vídeo</button><span className="occ-spacer"/><button className="occ-icon-btn" title="Duplicar" aria-label="Duplicar" disabled={busy} onClick={()=>void run(()=>duplicateScript(p))}><Icon name="copy" size={14}/></button><button className="occ-icon-btn" title="Exportar" aria-label="Exportar" onClick={()=>download(p,true)}><Icon name="download" size={14}/></button><button className="occ-icon-btn occ-icon-btn--danger" title="Excluir" aria-label="Excluir" disabled={busy} onClick={()=>{if(window.confirm('Excluir este roteiro?'))void run(()=>deleteScript(p));}}><Icon name="trash" size={14}/></button></div>
    </article>)}</div>
    {items.length===0 && <div className="occ-empty"><span className="occ-empty-mark" aria-hidden="true"/><strong>Nenhum roteiro ainda</strong><p>Crie um roteiro para começar a escrever.</p></div>}
  </section>;
}
export function ScriptRoute({id}:{id:string}) {
  const [project,setProject] = useState<ScriptProject>();
  const [error,setError] = useState('');
  useEffect(()=>{let alive=true; void readScript(id).then(p=>{if(alive){setProject(p);if(!p)setError('Roteiro não encontrado.');}}).catch(()=>{if(alive)setError('Não foi possível abrir o roteiro.');});return()=>{alive=false;};},[id]);
  if(!project)return <main className="occ-loading-screen"><button className="occ-btn" onClick={()=>navigateTo('#/')}>Voltar</button><p role="status">{error || 'Carregando roteiro…'}</p></main>;
  return <ScriptEditor initial={project}/>;
}
function ScriptEditor({initial}:{initial:ScriptProject}) {
  const [project,setProject] = useState(initial);
  const current = useRef(initial);
  const saved = useRef(initial);
  const [status,setStatus] = useState('Salvo');
  const [outline,setOutline] = useState(true);
  const [writing, setWriting] = useState(false);
  const [active,setActive] = useState(initial.blocks[0]?.id ?? '');
  const [revision,setRevision] = useState(0);
  const undo = useRef<ScriptProject[]>([]);
  const redo = useRef<ScriptProject[]>([]);
  const refs = useRef(new Map<string, HTMLTextAreaElement>());
  const paper = useRef<HTMLElement>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const writingButton = useRef<HTMLButtonElement>(null);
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
  useEffect(() => {
    if (!paper.current) return;
    let width = -1;
    let frame = 0;
    const observer = new ResizeObserver(([entry]) => {
      const nextWidth = entry.contentRect.width;
      if (nextWidth === width) return;
      width = nextWidth;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (title.current) fitTextarea(title.current);
        for (const input of refs.current.values()) fitTextarea(input);
      });
    });
    observer.observe(paper.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  useEffect(() => {
    if (title.current) fitTextarea(title.current);
  }, [project.title]);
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
  function readWritingTarget(): WritingTarget | null {
    const block = current.current.blocks.find((item) => item.id === active);
    if (!block?.text.trim()) return null;
    const input = refs.current.get(block.id);
    const hasSelection = input && input.selectionStart !== input.selectionEnd;
    const start = hasSelection ? input.selectionStart : 0;
    const end = hasSelection ? input.selectionEnd : block.text.length;
    return block.text.slice(start, end).trim() ? { id: block.id, original: block.text, start, end } : null;
  }
  function applyWritingSuggestion({ text, target }: { text: string; target: WritingTarget | null }): boolean {
    if (target) {
      const block = current.current.blocks.find((item) => item.id === target.id);
      if (!block || block.text !== target.original) return false;
      const replacement = block.kind === 'chapter' ? text.replace(/\s*\r?\n\s*/g, ' ') : text;
      updateBlock(block.id, { text: block.text.slice(0, target.start) + replacement + block.text.slice(target.end) });
      return true;
    }

    const blocks = [...current.current.blocks];
    const paragraphs = text.split(/\r?\n[\t ]*\r?\n(?:[\t ]*\r?\n)*/).map((part) => part.trim()).filter(Boolean);
    const first = paragraphs.shift();
    if (!first) return false;
    const last = blocks.at(-1);
    if (last?.kind === 'paragraph' && !last.text.trim()) {
      blocks[blocks.length - 1] = { ...last, text: first };
    } else {
      blocks.push(newBlock('paragraph', first));
    }
    blocks.push(...paragraphs.map((part) => newBlock('paragraph', part)));
    apply({ ...current.current, blocks });
    return true;
  }
  const words=narrationWords(project);const seconds=Math.round(words/145*60);
  const duration=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  return <main className="occ-script-workspace" data-revision={revision}>
    <header className="occ-script-bar occ-appbar"><button className="occ-icon-btn" title="Projetos" aria-label="Voltar para projetos" onClick={async()=>{try{await flush();navigateTo('#/');}catch{/* stay on page */}}}><Icon name="home" size={15}/></button><span className="occ-appbar-divider"/><span className="occ-appbar-title"><small>Editor de roteiros</small><strong>{project.title||'Sem título'}</strong></span><ModeToggle /><GuidedHelp screen="script" label="Tutorial"/><span role="status" className="occ-save-state" data-state={status==='Salvo'?'saved':status.startsWith('Falha')?'error':'saving'}>{status}</span><button className="occ-btn" onClick={()=>void flush().catch(()=>undefined)}>Salvar</button><button className="occ-btn occ-btn--primary" disabled={!narrationWords(project)} onClick={async()=>{try{await flush();navigateTo('#/production/'+current.current.id);}catch{/* preserve unsaved script */}}}><Icon name="film" size={14}/> Produzir vídeo</button></header>
    <div className="occ-script-tools">
      <div className="occ-tool-group"><button className="occ-tool" title="Desfazer" disabled={!undo.current.length} onClick={()=>step(true)}><Icon name="undo" size={14}/><span>Desfazer</span></button><button className="occ-tool" title="Refazer" disabled={!redo.current.length} onClick={()=>step(false)}><Icon name="redo" size={14}/><span>Refazer</span></button></div>
      <div className="occ-tool-group"><button className="occ-tool" onClick={()=>{if(active)updateBlock(active,{kind:'chapter'});else insert('chapter');}}><Icon name="text" size={14}/><span>Título de capítulo</span></button>
      <button className="occ-tool" onClick={()=>{if(active)updateBlock(active,{kind:'paragraph'});else insert('paragraph');}}><Icon name="list" size={14}/><span>Texto normal</span></button></div>
      <div className="occ-tool-group"><button className="occ-tool" onClick={()=>insert('chapter')}><Icon name="bookmark" size={14}/><span>Capítulo</span></button><button className="occ-tool" onClick={()=>insert('paragraph')}><Icon name="plus" size={14}/><span>Parágrafo</span></button>
      <button className="occ-tool occ-tool--danger" onClick={()=>{const blocks=current.current.blocks.filter(b=>b.id!==active);const next=blocks.length?blocks:[newBlock()];apply({...current.current,blocks:next});focus(next[0]!.id);}}><Icon name="trash" size={14}/><span>Excluir trecho</span></button></div>
      <div className="occ-tool-group">
        <button type="button" ref={writingButton} className="occ-tool occ-writing-ai-toggle"
          aria-expanded={writing} aria-controls={writing ? 'occ-script-ai' : undefined}
          onClick={() => setWriting((open) => !open)}><Icon name="sparkles" size={15}/> Escrever com IA</button>
      </div>
      <span className="occ-spacer"/>
      <div className="occ-tool-group"><button className="occ-tool" aria-pressed={outline} onClick={()=>setOutline(v=>!v)}><Icon name="layoutPanel" size={14}/><span>Capítulos</span></button><button className="occ-tool" onClick={()=>download(current.current,false)}><Icon name="download" size={14}/><span>TXT</span></button><button className="occ-tool" onClick={()=>download(current.current,true)}><Icon name="download" size={14}/><span>Markdown</span></button></div>
    </div>
    <div className="occ-script-body">
      {writing && <ScriptWritingPanel
        readProject={() => current.current}
        readTarget={readWritingTarget}
        canRewrite={Boolean(project.blocks.find((block) => block.id === active)?.text.trim())}
        applySuggestion={applyWritingSuggestion}
        onClose={() => { setWriting(false); writingButton.current?.focus(); }}
      />}
      {outline&&<aside className="occ-outline"><span className="occ-panel-label">Capítulos</span>{project.blocks.filter(b=>b.kind==='chapter').map((b,i)=><button key={b.id} className="occ-outline-item" data-active={b.id===active||undefined} onClick={()=>focus(b.id)}><span>{String(i+1).padStart(2,'0')}</span>{b.text||'Capítulo '+(i+1)}</button>)}{!project.blocks.some(b=>b.kind==='chapter')&&<p className="occ-outline-empty">Use “Capítulo” para dividir o roteiro.</p>}</aside>}
      <div className="occ-script-scroll"><article className="occ-script-paper" ref={paper}>
        <textarea ref={title} className="occ-script-title" rows={1} aria-label="Título do vídeo" placeholder="Título do vídeo" value={project.title} onChange={e=>apply({...current.current,title:e.target.value})}/>
        {project.blocks.map(b=><AutoBlock key={b.id} block={b} register={el=>{if(el)refs.current.set(b.id,el);else refs.current.delete(b.id);}} onFocus={()=>setActive(b.id)} onChange={text=>updateBlock(b.id,{text})} onEnter={(before,after)=>{const blocks=[...current.current.blocks];const at=blocks.findIndex(x=>x.id===b.id);if(at<0)return;const next=newBlock('paragraph',after);blocks[at]={...b,text:before};blocks.splice(at+1,0,next);apply({...current.current,blocks});focus(next.id);}}/>)}
      </article></div>
    </div>
    <footer className="occ-script-bar occ-statusbar"><span><b>{words}</b> palavras</span><span><b>{project.blocks.filter(b=>b.kind==='chapter').length}</b> capítulos</span><span className="occ-spacer"/><span>Narração estimada <b className="occ-tc">~{duration}</b> · 145 palavras/min</span></footer>
  </main>;
}
function AutoBlock({block,register,onFocus,onChange,onEnter}:{block:ScriptBlock;register:(el:HTMLTextAreaElement|null)=>void;onFocus:()=>void;onChange:(text:string)=>void;onEnter:(before:string,after:string)=>void}) {
  const ref=useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (ref.current) fitTextarea(ref.current); }, [block.text, block.kind]);
  useEffect(()=>{register(ref.current);return()=>register(null);},[block.id]);
  return <textarea ref={ref} rows={1} className={'occ-script-block '+(block.kind==='chapter'?'occ-script-chapter':'')} aria-label={block.kind==='chapter'?'Título de capítulo':'Texto do roteiro'} placeholder={block.kind==='chapter'?'Título do capítulo':'Escreva seu roteiro…'} value={block.text} onFocus={onFocus} onChange={e=>onChange(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();const el=e.currentTarget;onEnter(el.value.slice(0,el.selectionStart),el.value.slice(el.selectionEnd));}}}/>;
}
