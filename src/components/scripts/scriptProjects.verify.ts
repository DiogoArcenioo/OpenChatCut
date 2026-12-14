import assert from 'node:assert/strict';
import { narrationWords, scriptMarkdown, wordCount, type ScriptProject } from './scriptProjects';
const project: ScriptProject = {id:'test',title:'Meu vídeo',updatedAt:1,blocks:[{id:'a',kind:'chapter',text:'Introdução'},{id:'b',kind:'paragraph',text:'Uma história incrível.'}]};
assert.equal(wordCount('  um   dois\ntrês '),3);
assert.equal(narrationWords(project),3);
assert.equal(scriptMarkdown(project),'# Meu vídeo\n\n## Introdução\n\nUma história incrível.');
console.log('scriptProjects: formatting and narration count verified');
