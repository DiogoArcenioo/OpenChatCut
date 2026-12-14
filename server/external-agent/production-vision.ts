import {createHash} from 'node:crypto';
import {stat,realpath} from 'node:fs/promises';
import {extname} from 'node:path';
import {resolveOrHydrateUploadFile,uploadNameOfSource} from '../media-dir.ts';
import {ffmpegBin,ffprobeBin} from '../media-binaries.ts';
import {spawnMediaProcess} from '../media-process.ts';
import type {SavedMedia} from '../../src/components/production/productionMediaModel.ts';
const ALLOWED=new Set(['.jpg','.jpeg','.png','.webp','.bmp','.gif','.tif','.tiff','.avif','.mp4','.mov','.webm','.mkv','.m4v','.avi','.mpeg','.mpg']);
let active=0;
async function capture(bin:string,args:string[],max:number):Promise<Buffer>{
 return new Promise((resolve,reject)=>{
  const child=spawnMediaProcess(bin,args,{stdio:['ignore','pipe','ignore']});
  const chunks:Buffer[]=[];let size=0;let finished=false;
  const finish=(error?:Error)=>{if(finished)return;finished=true;clearTimeout(timer);if(error){child.kill('SIGKILL');reject(error);}else resolve(Buffer.concat(chunks));};
  const timer=setTimeout(()=>finish(Error('Tempo limite da inspeção excedido.')),20000);
  child.stdout?.on('data',(b:Buffer)=>{size+=b.length;if(size>max)finish(Error('Resultado visual acima do limite.'));else if(!finished)chunks.push(b);});
  child.once('error',()=>finish(Error('Não foi possível iniciar o FFmpeg.')));
  child.once('close',code=>code===0?finish():finish(Error('Não foi possível decodificar a mídia.')));
 });
}
export function sampleVisualTimes(duration:number,count:number):number[]{
 if(!Number.isFinite(duration)||duration<=0)throw Error('Duração do vídeo indisponível.');
 if(!Number.isInteger(count)||count<1||count>6)throw Error('Escolha entre 1 e 6 frames.');
 return Array.from({length:count},(_,i)=>Math.round(duration*(i+.5)/count*1000)/1000);
}
export async function inspectProductionMedia(media:SavedMedia,count:number,seconds?:number[]){
 if(active>=2)throw Error('Inspeção visual ocupada; tente novamente.');
 if(!media.approved||!media.rightsNote.trim()||!media.localSrc||!['image','video'].includes(media.kind))throw Error('Mídia não autorizada ou não baixada.');
 if(!Number.isInteger(count)||count<1||count>6)throw Error('Escolha entre 1 e 6 frames.');
 const name=uploadNameOfSource(media.localSrc);
 if(!name||!ALLOWED.has(extname(name).toLowerCase()))throw Error('Formato visual não suportado.');
 active++;
 try{
 const resolved=await resolveOrHydrateUploadFile(name,undefined,AbortSignal.timeout(20000));
 if(!resolved)throw Error('Arquivo local indisponível.');
 const path=await realpath(resolved.file);const before=await stat(path);
 if(!before.isFile())throw Error('Arquivo visual inválido.');
 // Restrict FFmpeg protocols and force a known demuxer to exclude playlist/concat inputs.
 const ext=extname(name).toLowerCase();
 const demuxer=media.kind==='image'?({'.jpg':'image2','.jpeg':'image2','.png':'image2','.webp':'webp_pipe','.bmp':'image2','.gif':'gif','.tif':'image2','.tiff':'image2','.avif':'mov'} as Record<string,string>)[ext]:({'.mp4':'mov','.mov':'mov','.m4v':'mov','.webm':'matroska','.mkv':'matroska','.avi':'avi','.mpeg':'mpeg','.mpg':'mpeg'} as Record<string,string>)[ext];
 if(!demuxer)throw Error('Formato incompatível com o tipo de mídia.');
 const input=['-protocol_whitelist','file,pipe','-f',demuxer,'-i',path];
 let times=[0];let duration:number|undefined;
 if(media.kind==='video'){
  const raw=await capture(ffprobeBin(),['-v','error','-protocol_whitelist','file,pipe','-f',demuxer,'-show_entries','format=duration','-of','default=nw=1:nk=1',path],2048);
  duration=Number(raw.toString().trim());
  times=sampleVisualTimes(duration,count);
  if(seconds!==undefined){if(!Array.isArray(seconds)||seconds.length<1||seconds.length>6||seconds.some(t=>typeof t!=='number'||!Number.isFinite(t)||t<0||t>=duration!))throw Error('Tempos fora da duração do vídeo.');times=seconds;}
 }
 const images=[];
 for(const t of times){
  const jpeg=await capture(ffmpegBin(),['-nostdin','-v','error','-threads','2',...(media.kind==='video'?['-ss',String(t)]:[]),...input,'-map','0:v:0','-an','-sn','-dn','-vf','scale=768:768:force_original_aspect_ratio=decrease:force_divisible_by=2','-frames:v','1','-c:v','mjpeg','-q:v','5','-f','image2pipe','pipe:1'],750000);
  if(jpeg.length<4||jpeg[0]!==255||jpeg[1]!==216)throw Error('Frame não decodificado.');
  images.push({base64:jpeg.toString('base64'),mimeType:'image/jpeg'});
 }
 const after=await stat(path);if(before.size!==after.size||before.mtimeMs!==after.mtimeMs)throw Error('Mídia mudou durante a inspeção.');
 const revision=createHash('sha256').update(JSON.stringify([media.id,media.localSrc,after.size,after.mtimeMs])).digest('hex');
 return {mediaId:media.id,source:media.localSrc,revision,kind:media.kind,durationSeconds:duration,sampledSeconds:times,__images:images,notice:'Observe only the supplied pixels. Samples are not a continuous video, audio analysis, identity verification or license verification.'};
 }finally{active--;}
}
export async function visualRevision(media:SavedMedia):Promise<string>{
 const name=media.localSrc&&uploadNameOfSource(media.localSrc);if(!name)throw Error('Arquivo inválido.');
 const resolved=await resolveOrHydrateUploadFile(name,undefined,AbortSignal.timeout(20000));if(!resolved)throw Error('Arquivo indisponível.');
 const info=await stat(resolved.file);
 return createHash('sha256').update(JSON.stringify([media.id,media.localSrc,info.size,info.mtimeMs])).digest('hex');
}
