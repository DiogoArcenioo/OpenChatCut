import {useEffect,useId,useRef,useState} from 'react';
import {GUIDES,type GuideId} from './guideContent';
import './guidedHelp.css';
export function GuidedHelp({screen,label='Tutorial'}:{screen:GuideId;label?:string}){
 const [index,setIndex]=useState(0);const [open,setOpen]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null);const trigger=useRef<HTMLButtonElement>(null);const title=useId();const steps=GUIDES[screen];const step=steps[index]??steps[0]!;
 useEffect(()=>{if(open&&!dialog.current?.open)dialog.current?.showModal();},[open]);
 useEffect(()=>{setIndex(0);},[screen]);
 function close(){dialog.current?.close();setOpen(false);trigger.current?.focus();}
 return <><button ref={trigger} className="occ-help-trigger" type="button" onClick={()=>{setIndex(0);setOpen(true);}} aria-label="Abrir tutorial desta tela" data-compact={label==='?'||undefined}><span className="occ-help-glyph" aria-hidden="true">?</span>{label!=='?'&&<span>{label}</span>}</button>{open&&<dialog ref={dialog} className="occ-help-dialog" aria-labelledby={title} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget)close();}}><div className="occ-help-body"><header><span className="occ-kicker">Tutorial · {String(index+1).padStart(2,'0')} / {String(steps.length).padStart(2,'0')}</span><button type="button" className="occ-help-close" onClick={close} aria-label="Fechar tutorial">×</button></header><div className="occ-help-progress" aria-hidden="true">{steps.map((_,i)=><span key={i} data-done={i<=index}/>)}</div><h2 id={title}>{step.title}</h2><p>{step.text}</p><footer><button type="button" disabled={index===0} onClick={()=>setIndex(i=>i-1)}>Anterior</button><button className="occ-help-primary" type="button" onClick={()=>index+1===steps.length?close():setIndex(i=>i+1)}>{index+1===steps.length?'Entendi':'Próximo'}</button></footer></div></dialog>}</>;
}
