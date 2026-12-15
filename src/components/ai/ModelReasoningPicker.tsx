import { useT } from '../../i18n/locale';
import { modelReasoningOverrideFor, type AgentModelChoice, type ModelReasoningOverride } from '../../agent/model-selection';
import './modelSelector.css';

export function ModelReasoningPicker({ model, override, onChange, disabled }: {
  readonly model: AgentModelChoice | undefined;
  readonly override?: ModelReasoningOverride;
  readonly onChange: (value: ModelReasoningOverride | undefined) => void;
  readonly disabled?: boolean;
}) {
  const t = useT();
  if ((model?.backend !== 'codex' && model?.backend !== 'claude-code') || !model.reasoningEfforts?.length) return null;
  const effort = modelReasoningOverrideFor(model, override);
  return (
    <label className="cc-model-effort">
      <span>{t('推理强度')}</span>
      <select
        value={effort === undefined && model.reasoningEffort ? '' : effort == null ? 'default' : `effort:${effort}`}
        disabled={disabled}
        onChange={(event) => {
          const value = event.target.value;
          onChange(value ? { modelId: model.id, effort: value === 'default' ? null : value.slice('effort:'.length) } : undefined);
        }}
      >
        {model.reasoningEffort && <option value="">{t('沿用设置（{name}）', { name: model.reasoningEffort })}</option>}
        <option value="default">{t('模型默认')}</option>
        {model.reasoningEfforts.map((value) => <option key={value} value={`effort:${value}`}>{value}</option>)}
      </select>
    </label>
  );
}
