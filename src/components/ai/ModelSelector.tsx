import { useState } from 'react';
import type { AgentModelChoice } from '../../agent/model-selection';
import { isRetiredModel, retirementFor } from '../../../shared/model-retirements';
import { useT } from '../../i18n/locale';
import { Icon } from '../icons';
import { VendorIcon, type VendorId } from '../settings/vendorIcons';
import './modelSelector.css';

type ModelProvider = Pick<AgentModelChoice, 'provider' | 'providerLabel' | 'backend'>;

function providerId(choice: ModelProvider): VendorId {
  return choice.backend === 'copilot' ? 'copilot' : choice.provider;
}

export function modelProviderName(choice: ModelProvider): string {
  const provider = providerId(choice);
  if (provider === 'openai') return 'OpenAI';
  if (provider === 'anthropic') return 'Claude';
  return choice.providerLabel;
}

export function ModelProviderMark({ choice, size = 18 }: { choice: ModelProvider; size?: number }) {
  return <VendorIcon vendor={providerId(choice)} size={size}/>;
}

export function modelDisplayName(choice: Pick<AgentModelChoice, 'model' | 'displayName'>): string {
  return choice.displayName?.trim() || choice.model;
}

export function modelConnection(choice: ModelProvider): string {
  if (choice.backend === 'codex') return 'Codex';
  if (choice.backend === 'claude-code') return 'Claude Code';
  if (choice.backend === 'copilot') return 'Copilot';
  if (choice.provider === 'ollama' || choice.provider === 'lmstudio') return '';
  return choice.provider === 'xai-oauth' ? 'Grok' : 'API';
}

export function ModelSelector({ choices, selected, loaded, onSelect }: {
  choices: readonly AgentModelChoice[];
  selected: AgentModelChoice | undefined;
  loaded: boolean;
  onSelect: (choice: AgentModelChoice) => void;
}) {
  const t = useT();
  const [browsingProvider, setBrowsingProvider] = useState<VendorId>();
  const groups = new Map<VendorId, AgentModelChoice[]>();
  for (const choice of choices) {
    const id = providerId(choice);
    const group = groups.get(id);
    if (group) group.push(choice);
    else groups.set(id, [choice]);
  }
  const activeProvider = browsingProvider && groups.has(browsingProvider)
    ? browsingProvider
    : selected && groups.has(providerId(selected)) ? providerId(selected) : groups.keys().next().value;
  const models = activeProvider ? groups.get(activeProvider) : undefined;
  if (!models) {
    return <p className="cc-model-select-empty" role="status">
      {loaded ? t('请先在设置中配置一个模型厂商。') : t('正在读取模型配置…')}
    </p>;
  }

  return <div className="cc-model-select">
    <div role="group" aria-label={t('模型厂商')}>
      <div className="cc-model-select-label">{t('模型厂商')}</div>
      <div className="cc-model-providers">
        {[...groups].map(([id, [choice]]) => <button
          type="button"
          className="cc-model-provider"
          key={id}
          aria-pressed={id === activeProvider}
          autoFocus={id === activeProvider}
          onClick={() => setBrowsingProvider(id)}
        >
          <ModelProviderMark choice={choice} size={17}/>
          <span title={modelProviderName(choice)}>{modelProviderName(choice)}</span>
        </button>)}
      </div>
    </div>
    <div role="group" aria-label={t('模型')}>
      <div className="cc-model-select-label">{t('模型')}</div>
      <div className="cc-model-options" key={activeProvider}>
        {models.map((choice) => {
          const active = choice.id === selected?.id;
          const retirement = retirementFor(choice.model);
          const connection = modelConnection(choice);
          return <button
            type="button"
            className="cc-model-option"
            key={choice.id}
            aria-pressed={active}
            title={choice.model}
            onClick={() => onSelect(choice)}
          >
            <span className="cc-model-option-name">
              <strong>{modelDisplayName(choice)}</strong>
              {retirement && <small className="cc-model-retirement">
                {isRetiredModel(choice.model)
                  ? t('该模型已于 {date} 停用', { date: retirement.retiredAt })
                  : t('该模型将于 {date} 停用', { date: retirement.retiredAt })}
              </small>}
            </span>
            {connection && <small className="cc-model-connection">{connection}</small>}
            {active && <span className="cc-model-check"><Icon name="check" size={14}/></span>}
          </button>;
        })}
      </div>
    </div>
  </div>;
}
