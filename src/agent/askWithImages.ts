// One question to whichever AI is connected, with a few frames for it to look at.
import { generateText } from 'ai';
import { isClaudeCodeEffort } from '../../shared/claude-code-agent';
import { runClaudeCodeWritingTurn } from './claude-code/client';
import { generateAgentText, getLanguageModel } from './client';
import { runCodexTurn } from './codex/client';
import { getActiveAgentModelChoice, type AgentModelChoice } from './model-selection';
import { resolveVisionModel } from './visionConfig';

export type SightedModel = { ready: true; name: string } | { ready: false; reason: string };

/** Whether the connected AI can look at frames, in words for the person. */
export function sightedModel(choice: AgentModelChoice | undefined = getActiveAgentModelChoice()): SightedModel {
  if (!choice) return { ready: false, reason: 'Nenhuma IA está conectada.' };
  if (choice.backend === 'copilot') return { ready: false, reason: 'O Copilot não consegue ver imagens aqui. Escolha outro modelo.' };
  const name = choice.displayName ?? choice.model;
  if (choice.backend === 'api' && !choice.capabilities.supportsImages.value && !resolveVisionModel(choice)) {
    return { ready: false, reason: `O modelo ${name} não consegue ver imagens. Escolha outro ou configure um modelo de visão.` };
  }
  return { ready: true, name };
}

export async function askWithImages(options: {
  system: string; prompt: string; images: readonly string[]; signal: AbortSignal; maxOutputTokens?: number;
}): Promise<string> {
  const { system, prompt, images, signal, maxOutputTokens = 4_000 } = options;
  const choice = getActiveAgentModelChoice();
  if (!choice || choice.backend === 'copilot') throw new Error('Nenhuma IA conectada consegue responder.');

  if (choice.backend === 'api') {
    const messages = [{ role: 'user' as const, content: [
      ...images.map((data) => ({ type: 'file' as const, data: { type: 'data' as const, data }, mediaType: 'image/jpeg' })),
      { type: 'text' as const, text: prompt },
    ] }];
    const vision = images.length ? resolveVisionModel(choice) : null;
    if (!vision) return images.length
      ? generateAgentText({ system, messages, maxOutputTokens, modelChoice: choice, signal })
      : generateAgentText({ system, prompt, maxOutputTokens, modelChoice: choice, signal });
    const { text } = await generateText({
      model: await getLanguageModel(vision.provider, vision.model, vision.openAiApiMode), system, messages, maxOutputTokens, abortSignal: signal,
    });
    return text;
  }

  let text = '';
  let completed = false;
  const receive = (event: { type: string; delta?: string; startsMessage?: boolean; message?: string }) => {
    if (event.type === 'text-delta' && event.delta) text += (event.startsMessage && text ? '\n\n' : '') + event.delta;
    else if (event.type === 'error') throw new Error(event.message || 'A IA não conseguiu responder.');
    else if (event.type === 'done') completed = true;
  };
  const request = {
    requestId: crypto.randomUUID(), projectId: 'edit-study', system, prompt, model: choice.requestModel ?? choice.model,
    ...(images.length ? { images } : {}),
  };
  if (choice.backend === 'codex') {
    await runCodexTurn({ ...request, reasoningEffort: choice.reasoningEffort || null, askOnly: true, tools: [] }, receive, signal);
  } else {
    await runClaudeCodeWritingTurn({ ...request, ...(isClaudeCodeEffort(choice.reasoningEffort) ? { reasoningEffort: choice.reasoningEffort } : {}) }, receive, signal);
  }
  if (!completed) throw new Error('A conexão com a IA foi interrompida.');
  return text;
}
