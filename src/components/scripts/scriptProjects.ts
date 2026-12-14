import { kvGet, kvSet } from '../../persist/sharedKv';

export type BlockKind = 'paragraph' | 'chapter';
export interface ScriptBlock { id: string; kind: BlockKind; text: string }
export interface ScriptProject { id: string; title: string; blocks: ScriptBlock[]; updatedAt: number }
export interface ScriptRecord extends ScriptProject { deleted?: boolean }
const PREFIX = 'writing-project:';
const INDEX = 'writing-projects';
export function newId(): string { return globalThis.crypto.randomUUID(); }
export function newBlock(kind: BlockKind = 'paragraph', text = ''): ScriptBlock { return { id: newId(), kind, text }; }
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work, work);
  queue = result.catch(() => undefined);
  return result;
}
export async function readScript(id: string): Promise<ScriptProject | undefined> {
  const record = await kvGet<ScriptRecord>(PREFIX + id);
  return record && !record.deleted ? record : undefined;
}
export async function listScripts(): Promise<ScriptProject[]> {
  const ids = await kvGet<string[]>(INDEX) ?? [];
  const items = await Promise.all(ids.map(readScript));
  return items.filter((item): item is ScriptProject => Boolean(item)).sort((a,b) => b.updatedAt-a.updatedAt);
}
export function saveScript(project: ScriptProject): Promise<void> {
  const snapshot = structuredClone(project);
  return serial(async () => {
    const existing = await kvGet<ScriptRecord>(PREFIX + snapshot.id);
    if (existing?.deleted) throw new Error('Roteiro excluído.');
    await kvSet(PREFIX + snapshot.id, snapshot);
    const ids = await kvGet<string[]>(INDEX) ?? [];
    if (!ids.includes(snapshot.id)) await kvSet(INDEX, [...ids, snapshot.id]);
  });
}
export async function createScript(): Promise<ScriptProject> {
  const project = { id: newId(), title: 'Roteiro sem título', blocks: [newBlock()], updatedAt: Date.now() };
  await saveScript(project);
  return project;
}
export async function duplicateScript(project: ScriptProject): Promise<void> {
  await saveScript({ ...project, id: newId(), title: project.title + ' — cópia', updatedAt: Date.now(), blocks: project.blocks.map(b => ({ ...b, id: newId() })) });
}
export function deleteScript(project: ScriptProject): Promise<void> {
  return serial(async () => { await kvSet(PREFIX + project.id, { ...project, deleted: true }); });
}
export function wordCount(text: string): number { return text.trim().split(/\s+/u).filter(Boolean).length; }
export function scriptMarkdown(project: ScriptProject): string {
  return ['# ' + project.title, ...project.blocks.map(b => (b.kind === 'chapter' ? '## ' : '') + b.text)].join('\n\n');
}
export function narrationWords(project: ScriptProject): number {
  return project.blocks.filter(b => b.kind === 'paragraph').reduce((n,b) => n+wordCount(b.text),0);
}
