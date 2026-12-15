import { useT } from '../../i18n/locale';
import { theme } from '../../theme';
import {
  selectAgentModel, type ModelReasoningOverride,
} from '../../agent/model-selection';
import { isRetiredModel } from '../../../shared/model-retirements';
import { ModelSelector } from '../ai/ModelSelector';
import { ModelReasoningPicker } from '../ai/ModelReasoningPicker';
import { ComposerPopover } from './ComposerPopover';
import type { ComposerModelView } from './useComposerModelView';

export function ComposerModelPicker({
  anchor, onClose, view, modelReasoningOverride, onModelReasoningOverrideChange,
}: {
  readonly anchor: HTMLElement | null;
  readonly onClose: () => void;
  readonly view: ComposerModelView;
  readonly modelReasoningOverride?: ModelReasoningOverride;
  readonly onModelReasoningOverrideChange: (value: ModelReasoningOverride | undefined) => void;
}) {
  const t = useT();
  // Retired models leave the picker; the active one stays so a saved selection
  // is never blanked — it is annotated instead.
  const choices = view.modelState.choices.filter((choice) => (
    choice.id === view.modelState.activeId || !isRetiredModel(choice.model)
  ));
  return (
    <ComposerPopover width={316} anchor={anchor} onClose={onClose} role="dialog" ariaLabel={t('本条对话使用的模型')}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 10.5, color: theme.textDim, padding: '4px 8px 6px' }}>
        <span>{t('本条对话使用的模型')}</span>
        <span title={view.contextTitle} style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{view.contextLabel}</span>
      </div>
      <ModelSelector choices={choices} selected={view.activeModel} loaded={view.modelState.loaded}
        onSelect={(choice) => { selectAgentModel(choice.id); onClose(); anchor?.focus(); }}/>
      <ModelReasoningPicker
        model={view.activeModel}
        override={modelReasoningOverride}
        onChange={onModelReasoningOverrideChange}
      />
    </ComposerPopover>
  );
}
