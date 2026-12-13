import { ENGINES, ENGINE_ORDER } from './constants.js';
import { t } from './i18n.js';
import { svgIcon } from './icons.js';

export function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function hasEngineCredential(state, id) {
  const keyField = ENGINES[id]?.requiresKey;
  if (!keyField) return true;
  return keyField === 'geminiApiKey' ? Boolean(state?.hasGeminiKey) : Boolean(state?.hasTypesafeKey);
}

export function hasGreenEngine(state) {
  if (!state) return false;
  return ENGINE_ORDER.some((id) => {
    const hasKey = hasEngineCredential(state, id);
    const health = state.engineHealth?.[id];
    const isErr = health?.ok === false;
    const isWarn = !isErr && health?.warning === true;
    const enabled = Boolean(state.settings?.engines?.[id]) && !isErr;
    return hasKey && enabled && !isErr && !isWarn;
  });
}

export function formatQuickAnswer(consensus) {
  const breakdown = consensus?.optionBreakdown;
  if (!Array.isArray(breakdown) || breakdown.length === 0) return '';
  const nums = [];
  breakdown.forEach((opt, idx) => {
    if (opt?.isWinner) nums.push(String(idx + 1));
  });
  return nums.join(', ');
}

export function renderAnalyzeToolbar(
  containerEl,
  { state, isAnalyzing = false, lang = 'es', onAnalyze, onOpenSettings, onPicker, onClear }
) {
  if (!containerEl) return;

  const canAnalyze = hasGreenEngine(state);
  const primaryHtml = isAnalyzing
    ? `${svgIcon('refresh', 14, 'abde-spin')}<span>${escapeHtml(t(lang, 'analyzing'))}</span>`
    : !canAnalyze
      ? `${svgIcon('settings', 14)}<span>${escapeHtml(t(lang, 'tabSettings'))}</span>`
      : `${svgIcon('zap', 14)}<span>${escapeHtml(t(lang, 'analyzeF8'))}</span>`;

  containerEl.innerHTML = `
    <div class="abde-action-bar">
      <button type="button" class="abde-btn abde-btn-primary" data-abde-action="primary" ${isAnalyzing ? 'disabled' : ''}>
        ${primaryHtml}
      </button>
      <button type="button" class="abde-btn abde-btn-icon" data-abde-action="picker" title="${escapeHtml(t(lang, 'pickerTitle'))}">
        ${svgIcon('crosshair', 14)}
      </button>
      <button type="button" class="abde-btn abde-btn-secondary" data-abde-action="clear">
        ${svgIcon('trash', 14)}<span>${escapeHtml(t(lang, 'clear'))}</span>
      </button>
    </div>
  `;

  const primaryBtn = containerEl.querySelector('[data-abde-action="primary"]');
  const pickerBtn = containerEl.querySelector('[data-abde-action="picker"]');
  const clearBtn = containerEl.querySelector('[data-abde-action="clear"]');

  primaryBtn?.addEventListener('click', () => {
    if (isAnalyzing) return;
    if (!hasGreenEngine(state)) {
      onOpenSettings?.();
    } else {
      onAnalyze?.();
    }
  });
  pickerBtn?.addEventListener('click', () => {
    onPicker?.();
  });
  clearBtn?.addEventListener('click', () => {
    onClear?.();
  });
}
