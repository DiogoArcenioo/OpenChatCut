import type { Plugin } from 'vite';
interface BraveHit { title?:string; url?:string; thumbnail?:{src?:string}; properties?:{url?:string;width?:number;height?:number} }
function http(value:unknown):value is string { if(typeof value!=='string')return false;try{return ['https:','http:'].includes(new URL(value).protocol);}catch{return false;} }
export function parseBraveImages(body: {results?:BraveHit[]}) {
  return (Array.isArray(body.results)?body.results:[]).flatMap(hit=>{
    const original=hit.properties?.url;const preview=hit.thumbnail?.src;
    if(!http(original)||!http(preview)||!http(hit.url))return [];
    return [{platform:'brave',kind:'image',title:hit.title,sourceUrl:hit.url,previewUrl:preview,importUrl:original,width:hit.properties?.width,height:hit.properties?.height}];
  });
}
export function braveImagesPlugin(key:()=>string):Plugin {
  return {name:'occ-brave-images',configureServer(server){
    server.middlewares.use('/api/brave-images',async(req,res)=>{
      const reply=(status:number,data:unknown)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data));};
      if(req.method!=='GET'){reply(405,{error:'Método não permitido'});return;}
      const q=new URL(req.url??'','http://localhost').searchParams.get('query')?.trim()??'';
      if(!q||q.length>400||q.split(/\s+/).length>50){reply(400,{error:'Pesquisa inválida (até 400 caracteres e 50 palavras).'});return;}
      const token=key();if(!token){reply(400,{error:'Configure a chave Brave Search.'});return;}
      try{
        const params=new URLSearchParams({q,count:'20',safesearch:'strict'});
        const result=await fetch('https://api.search.brave.com/res/v1/images/search?'+params,{headers:{Accept:'application/json','X-Subscription-Token':token},signal:AbortSignal.timeout(20000)});
        if(!result.ok){reply(result.status===429?429:502,{error:'Brave Search: HTTP '+result.status});return;}
        reply(200,{results:parseBraveImages(await result.json() as {results?:BraveHit[]})});
      }catch{reply(502,{error:'Não foi possível consultar o Brave Search.'});}
    });
  }};
}
