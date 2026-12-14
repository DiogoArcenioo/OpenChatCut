import assert from 'node:assert/strict';
import {chapterQueries,buildTasks,eligibleDownload} from './automaticMedia';
const chapter={id:'a',title:'Capítulo 1 — Amazônia',text:'A floresta amazônica abriga muitos animais. A floresta é extensa.',words:10};
assert.ok(chapterQueries(chapter).length);
const tasks=buildTasks([chapter],['brave','pexels'],'both',2);
assert.ok(tasks.length);assert.ok(tasks.every(t=>t.provider!=='brave'||t.kind==='image'));
assert.ok(tasks.every(t=>t.chapterId==='a'));
const media={id:'a',chapterId:'a',query:'x',platform:'pexels',kind:'image' as const,previewUrl:'https://example.com/a.jpg',importUrl:'https://example.com/a.jpg',rightsNote:'',approved:false};
assert.equal(eligibleDownload(media),false);assert.equal(eligibleDownload({...media,approved:true,rightsNote:'licença conferida'}),true);assert.equal(eligibleDownload({...media,approved:true,rightsNote:'ok',localSrc:'/media/uploads/a.jpg'}),false);
