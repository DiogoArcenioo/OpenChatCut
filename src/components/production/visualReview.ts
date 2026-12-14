export interface VisualReview {mediaId:string;source:string;revision:string;description:string;relevance:number;quality:number;verdict:'use'|'maybe'|'avoid';issues:string[];sampledSeconds:number[];createdAt:number}
export function validateVisualReview(value:unknown):Pick<VisualReview,'description'|'relevance'|'quality'|'verdict'|'issues'>{
 if(!value||typeof value!=='object')throw Error('Avaliação inválida.');
 const v=value as VisualReview;
 if(typeof v.description!=='string'||!v.description.trim()||v.description.length>1500||![v.relevance,v.quality].every(n=>Number.isInteger(n)&&n>=0&&n<=5)||!['use','maybe','avoid'].includes(v.verdict)||!Array.isArray(v.issues)||v.issues.length>12||v.issues.some(x=>typeof x!=='string'||x.length>240))throw Error('Avaliação inválida.');
 return {description:v.description.trim(),relevance:v.relevance,quality:v.quality,verdict:v.verdict,issues:v.issues};
}
