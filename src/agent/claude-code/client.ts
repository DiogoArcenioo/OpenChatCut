import type {
  ClaudeCodeAgentModelsResponse,
  ClaudeCodeAgentStatus,
  ClaudeCodeTurnRequest,
  ClaudeCodeTurnStreamEvent,
} from '../../../shared/claude-code-agent';
import { consumeNdjson } from '../codex/client';

async function responseError(response: Response): Promise<Error> {
  let message = '';
  try {
    const body = await response.json() as { error?: unknown };
    if (typeof body.error === 'string') message = body.error.trim();
  } catch {
    // The status text below remains useful when an upstream proxy returns HTML.
  }
  return new Error(message || `${response.status} ${response.statusText || 'Request failed'}`);
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (!response.ok) throw await responseError(response);
  try {
    return await response.json() as T;
  } catch {
    throw new Error(`Invalid JSON response from ${path}.`);
  }
}

export function fetchClaudeCodeStatus(): Promise<ClaudeCodeAgentStatus> {
  return requestJson<ClaudeCodeAgentStatus>('/api/claude-code/status');
}

export function fetchClaudeCodeModels(): Promise<ClaudeCodeAgentModelsResponse> {
  return requestJson<ClaudeCodeAgentModelsResponse>('/api/claude-code/models');
}

export async function runClaudeCodeWritingTurn(
  request: ClaudeCodeTurnRequest,
  onEvent: (event: ClaudeCodeTurnStreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch('/api/claude-code/write', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok) throw await responseError(response);
  if (!response.body) throw new Error('O Claude Code não retornou uma resposta.');
  await consumeNdjson(
    response.body,
    (line) => JSON.parse(line) as ClaudeCodeTurnStreamEvent,
    onEvent,
  );
}
