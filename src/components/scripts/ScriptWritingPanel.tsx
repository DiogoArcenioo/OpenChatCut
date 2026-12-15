import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { getAgentModelSnapshot, subscribeAgentModels } from '../../agent/model-selection';
import type { ModelReasoningOverride } from '../../agent/model-selection';
import { isRetiredModel } from '../../../shared/model-retirements';
import { Icon } from '../icons';
import { modelConnection, modelDisplayName, modelProviderName, ModelProviderMark, ModelSelector } from '../ai/ModelSelector';
import { ModelReasoningPicker } from '../ai/ModelReasoningPicker';
import { suggestScriptText, type WritingAction, type WritingTarget } from './scriptWriting';
import type { ScriptProject } from './scriptProjects';

const ACTIONS: { id: WritingAction; label: string; placeholder: string }[] = [
  { id: 'continue', label: 'Continuar', placeholder: 'Ex.: Crie uma transição para o próximo capítulo' },
  { id: 'rewrite', label: 'Reescrever', placeholder: 'Ex.: Deixe a narração mais direta e envolvente' },
  { id: 'custom', label: 'Novo trecho', placeholder: 'Ex.: Escreva uma abertura de 30 segundos com suspense' },
];

interface Suggestion {
  text: string;
  target: WritingTarget | null;
}

export function ScriptWritingPanel({ readProject, readTarget, canRewrite, applySuggestion, onClose }: {
  readProject: () => ScriptProject;
  readTarget: () => WritingTarget | null;
  canRewrite: boolean;
  applySuggestion: (suggestion: Suggestion) => boolean;
  onClose: () => void;
}) {
  const modelState = useSyncExternalStore(subscribeAgentModels, getAgentModelSnapshot, getAgentModelSnapshot);
  const models = modelState.choices.filter((choice) => choice.backend !== 'copilot' && !isRetiredModel(choice.model));
  const [modelId, setModelId] = useState('');
  const [reasoningOverride, setReasoningOverride] = useState<ModelReasoningOverride>();
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const modelPickerId = useId();
  const modelButton = useRef<HTMLButtonElement>(null);
  const model = models.find((choice) => choice.id === modelId)
    ?? models.find((choice) => choice.id === modelState.activeId)
    ?? models[0];
  const [action, setAction] = useState<WritingAction>('continue');
  const [instruction, setInstruction] = useState('');
  const [suggestion, setSuggestion] = useState<Suggestion>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function generate() {
    if (!model || pending.current) return;
    const target = action === 'rewrite' ? readTarget() : null;
    if (action === 'rewrite' && !target) {
      setError('Selecione um trecho ou clique em um parágrafo que você quer reescrever.');
      return;
    }
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]);
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const text = await suggestScriptText(readProject(), action, instruction, target, model, signal, reasoningOverride);
      if (!controller.signal.aborted) setSuggestion({ text, target });
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(signal.aborted
          ? 'O modelo demorou demais. Tente novamente ou escolha outro modelo.'
          : cause instanceof Error ? cause.message : 'Não foi possível gerar a sugestão.');
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }

  function cancel() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
  }

  function apply() {
    if (!suggestion) return;
    if (applySuggestion(suggestion)) {
      setSuggestion(undefined);
      setError('');
    } else {
      setError('O trecho original mudou. Selecione o trecho atualizado e gere outra sugestão.');
    }
  }

  return <section className="occ-writing-ai" id="occ-script-ai" aria-labelledby="occ-script-ai-title">
    <header>
      <h2 id="occ-script-ai-title"><Icon name="sparkles" size={17}/> Escrever com IA</h2>
      <button type="button" className="occ-icon-btn" aria-label="Fechar assistente de escrita" onClick={onClose}>
        <Icon name="x" size={16}/>
      </button>
    </header>
    <form onSubmit={(event) => { event.preventDefault(); void generate(); }}>
      <div className="occ-writing-ai-model">
        <button type="button" className="cc-model-summary" ref={modelButton} disabled={busy}
          aria-label={model ? `Escolher modelo · ${modelProviderName(model)} · ${modelDisplayName(model)}` : 'Escolher modelo'}
          aria-expanded={modelPickerOpen && !busy} aria-controls={modelPickerOpen && !busy ? modelPickerId : undefined}
          onClick={() => setModelPickerOpen((open) => !open)}>
          {model ? <ModelProviderMark choice={model} size={22}/> : <Icon name="cloud" size={18}/>}
          <span className="cc-model-summary-text">
            <small>{model ? [modelProviderName(model), modelConnection(model)].filter(Boolean).join(' · ') : 'Modelo'}</small>
            <span>{model ? modelDisplayName(model) : modelState.loaded ? 'Nenhum modelo configurado' : 'Carregando modelos…'}</span>
          </span>
          <Icon name="chevronDown" size={13}/>
        </button>
        {modelPickerOpen && !busy && <div id={modelPickerId} className="occ-writing-ai-model-options" onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setModelPickerOpen(false);
            modelButton.current?.focus();
          }
        }}>
          <ModelSelector choices={models} selected={model} loaded={modelState.loaded}
            onSelect={(choice) => {
              setModelId(choice.id);
              setModelPickerOpen(false);
              modelButton.current?.focus();
            }}/>
        </div>}
      </div>
      <ModelReasoningPicker model={model} override={reasoningOverride} onChange={setReasoningOverride} disabled={busy}/>
      <div role="group" aria-label="Ação de escrita" className="occ-writing-ai-actions">
        {ACTIONS.map((option) => <button
          type="button" className="occ-tool" aria-pressed={action === option.id}
          disabled={busy} key={option.id}
          onClick={() => { setAction(option.id); setError(''); }}
        >{option.label}</button>)}
      </div>
      {action === 'rewrite' && <p className="occ-writing-ai-hint">Selecione um trecho ou clique no parágrafo que quer reescrever.</p>}
      <label>
        {action === 'custom' ? 'O que você quer escrever?' : 'Instrução (opcional)'}
        <textarea value={instruction} onChange={(event) => setInstruction(event.target.value)} rows={3}
          placeholder={ACTIONS.find((option) => option.id === action)?.placeholder}
          required={action === 'custom'} maxLength={2_000} disabled={busy}/>
      </label>
      {busy
        ? <div className="occ-writing-ai-progress"><span role="status">Escrevendo…</span><button type="button" className="occ-btn" onClick={cancel}>Cancelar</button></div>
        : <button type="submit" className="occ-btn occ-btn--primary"
          disabled={!model || (action === 'custom' && !instruction.trim()) || (action === 'rewrite' && !canRewrite)}>
          <Icon name="sparkles" size={14}/> Gerar sugestão
        </button>}
    </form>
    {error && <p className="occ-writing-ai-error" role="alert">{error}</p>}
    {suggestion && <section className="occ-writing-ai-result" aria-label="Prévia da sugestão">
      <h3>Sugestão</h3>
      <div className="occ-writing-ai-preview" tabIndex={0}>{suggestion.text}</div>
      <div className="occ-writing-ai-actions">
        <button type="button" className="occ-btn occ-btn--primary" disabled={busy} onClick={apply}>
          {suggestion.target ? 'Substituir trecho' : 'Inserir no final'}
        </button>
        <button type="button" className="occ-btn" disabled={busy} onClick={() => { setSuggestion(undefined); setError(''); }}>Descartar</button>
      </div>
    </section>}
  </section>;
}
