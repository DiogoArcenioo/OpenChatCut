import type { Plugin } from 'vite';
import { saveVoiceAudio } from './voice-media.ts';
import { projectStoreHttpAuthorized } from '../project-store-http-auth.ts';
const endpoint='http://127.0.0.1:8765';
export function validNarrationRequest(v:unknown):v is {text:string;voiceId:string;speed:number;pauseMs:number}{
 if(!v||typeof v!=='object')return false;
 const x=v as Record<string,unknown>;
 return typeof x.text==='string'&&x.text.trim().length>0&&x.text.length<=12000&&typeof x.voiceId==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x.voiceId)&&typeof x.speed==='number'&&Number.isFinite(x.speed)&&x.speed>=0.7&&x.speed<=1.3&&typeof x.pauseMs==='number'&&Number.isInteger(x.pauseMs)&&x.pauseMs>=0&&x.pauseMs<=2000;
}
export function localNarrationPlugin():Plugin{
 return {name:'occ-local-narration',configureServer(server){
  server.middlewares.use('/api/local-narration',async(req,res)=>{
   const send=(status:number,body:unknown)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(body));};
   if(req.method==='GET'){
    try{const r=await fetch(endpoint+'/health',{signal:AbortSignal.timeout(3000)});send(200,{available:r.ok});}catch{send(200,{available:false});}return;
   }
   if(req.method!=='POST'){send(405,{error:'Método não permitido.'});return;}
   if(!projectStoreHttpAuthorized(req)){send(403,{error:'Origem não autorizada.'});return;}
   try{
    const chunks:Buffer[]=[];let size=0;
    for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>60000){send(413,{error:'Texto muito longo.'});return;}chunks.push(b);}
    let input:unknown;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{send(400,{error:'Dados inválidos.'});return;}
    if(!validNarrationRequest(input)){send(400,{error:'Parâmetros inválidos.'});return;}
    const r=await fetch(endpoint+'/synthesize',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...input,language:'pt-BR'}),signal:AbortSignal.timeout(180000)});
    if(!r.ok||!/^audio\/(wav|x-wav|wave)(;|$)/i.test(r.headers.get('content-type')??'')){send(502,{error:'O serviço local não retornou áudio WAV.'});return;}
    const reader=r.body?.getReader();if(!reader){send(502,{error:'Áudio vazio.'});return;}
    const parts:Buffer[]=[];let bytes=0;
    while(true){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>64*1024*1024){await reader.cancel();send(413,{error:'Áudio acima do limite.'});return;}parts.push(Buffer.from(part.value));}
    const wav=Buffer.concat(parts);if(wav.length<44||wav.toString('ascii',0,4)!=='RIFF'||wav.toString('ascii',8,12)!=='WAVE'){send(502,{error:'WAV inválido.'});return;}
    send(200,await saveVoiceAudio(wav,'wav',24000));
   }catch{send(502,{error:'Serviço de voz local indisponível ou falha na geração.'});}
  });
 }};
}
