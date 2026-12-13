import {
  ENGINES,
  ENGINE_ORDER,
  GEMINI_REASONING_MODELS,
  JEV_PROVIDERS,
  MAX_ACTIVE_ENGINES,
  MSG,
  OLLAMA_SUGGESTED_MODELS,
  SIDEPANEL_TAB_KEY,
} from '../shared/constants.js';
import { svgIcon } from '../shared/icons.js';
import { normalizeLang, t } from '../shared/i18n.js';
import {
  clearDirectoryHandle,
  ensureDirectoryPermission,
  pickWorkingDirectory,
  saveAnalysisToDisk,
} from '../shared/disk-saver.js';
import {
  escapeHtml,
  formatQuickAnswer,
  hasEngineCredential,
  hasGreenEngine,
  renderAnalyzeToolbar,
} from '../shared/ui-components.js';

let fullState = null;
let isAnalyzing = false;
let lastSavedKey = '';
let pastedShot = null;
const manuallyToggledSections = new Set();
let settingsAutoApplied = false;
let localModelsAutoChecked = false;

function getLang(state = fullState) {
  return normalizeLang(state?.settings?.language);
}

function getEnabledEngineIds(state) {
  return ENGINE_ORDER.filter(
    (id) => Boolean(state.settings?.engines?.[id]) && state.engineHealth?.[id]?.ok !== false
  );
}

function getReadyEngineIds(state) {
  return getEnabledEngineIds(state).filter((id) => hasEngineCredential(state, id));
}

function applyTranslations(lang) {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (key) {
      el.textContent = t(lang, key);
    }
  });

  renderAnalyzeToolbar(document.getElementById('sp-analyze-toolbar'), {
    state: fullState,
    isAnalyzing,
    lang,
    onAnalyze: triggerAnalyze,
    onOpenSettings: () => switchTab('settings'),
    onPicker: () => chrome.runtime.sendMessage({ type: MSG.START_PICKER }),
    onClear: triggerClear,
  });

  const pickerBtn = document.getElementById('sp-picker-btn');
  if (pickerBtn) {
    pickerBtn.innerHTML = `${svgIcon('crosshair', 14)}<span>${escapeHtml(t(lang, 'pickerBtn'))}</span>`;
  }
  const resetBtn = document.getElementById('sp-reset-sel-btn');
  if (resetBtn) {
    resetBtn.textContent = t(lang, 'resetBtn');
  }

  document.querySelectorAll('.eye-btn').forEach((btn) => {
    const input = document.getElementById(btn.dataset.target);
    const showing = input?.type === 'text';
    btn.innerHTML = svgIcon(showing ? 'eyeOff' : 'eye', 14);
    btn.title = t(lang, showing ? 'hide' : 'show');
  });

  document.querySelectorAll('.card-chevron').forEach((el) => {
    el.innerHTML = svgIcon('chevronDown', 14);
  });

  for (const detectId of ['sp-detect-ollama-btn', 'sp-detect-lmstudio-btn']) {
    const btn = document.getElementById(detectId);
    if (btn) {
      if (!btn.disabled) {
        btn.innerHTML = svgIcon('refresh', 13);
      }
      btn.title = t(lang, 'detectModelsTip');
    }
  }

  for (const id of [
    'sp-test-gemini-btn',
    'sp-test-jev-btn',
    'sp-test-nano-btn',
    'sp-test-ollama-btn',
    'sp-test-lmstudio-btn',
  ]) {
    const btn = document.getElementById(id);
    if (btn && !btn.disabled) {
      btn.textContent = t(lang, 'testBtn');
    }
  }
}

function populateModelSelect(
  selectEl,
  models,
  currentValue,
  { allowEmpty = false, emptyLabel = '', preserveMissing = true } = {}
) {
  if (!selectEl) return;
  const list = [...new Set((models || []).filter(Boolean))];
  if (preserveMissing && currentValue && !list.includes(currentValue)) {
    list.unshift(currentValue);
  }

  selectEl.innerHTML = '';
  if (allowEmpty) {
    const emptyOpt = document.createElement('option');
    emptyOpt.value = '';
    emptyOpt.textContent = emptyLabel;
    selectEl.appendChild(emptyOpt);
  }
  for (const modelId of list) {
    const opt = document.createElement('option');
    opt.value = modelId;
    opt.textContent = modelId;
    selectEl.appendChild(opt);
  }

  if (currentValue && list.includes(currentValue)) {
    selectEl.value = currentValue;
  } else if (allowEmpty && !currentValue && list.length === 0) {
    selectEl.value = '';
  } else if (list.length > 0) {
    selectEl.value = list[0];
  } else if (allowEmpty) {
    selectEl.value = '';
  }
}

function renderStaticIcons() {
  applyTranslations(getLang());

  const dl = document.getElementById('sp-reasoning-models');
  if (dl && dl.children.length === 0) {
    for (const modelId of GEMINI_REASONING_MODELS) {
      const opt = document.createElement('option');
      opt.value = modelId;
      dl.appendChild(opt);
    }
  }

  const ollamaSel = document.getElementById('sp-ollama-model');
  if (ollamaSel && ollamaSel.options.length === 0) {
    populateModelSelect(ollamaSel, OLLAMA_SUGGESTED_MODELS, OLLAMA_SUGGESTED_MODELS[0]);
  }

  const lmsSel = document.getElementById('sp-lmstudio-model');
  if (lmsSel && lmsSel.options.length === 0) {
    const lang = getLang();
    populateModelSelect(lmsSel, [], '', {
      allowEmpty: true,
      emptyLabel: lang === 'en' ? '(Loaded model)' : '(Modelo cargado)',
    });
  }

  const jevSel = document.getElementById('sp-jev-provider');
  if (jevSel && jevSel.children.length === 0) {
    for (const prov of Object.values(JEV_PROVIDERS)) {
      const opt = document.createElement('option');
      opt.value = prov.id;
      opt.textContent = prov.label;
      jevSel.appendChild(opt);
    }
  }
}

function renderHeader(state) {
  const lang = getLang(state);
  document.getElementById('sp-host').textContent = state.hostname || t(lang, 'activeTab');
  const legend = document.getElementById('sp-engine-legend');
  legend.innerHTML = '';

  for (const id of ENGINE_ORDER) {
    const meta = ENGINES[id];
    const hasKey = hasEngineCredential(state, id);
    const blocked = state.engineHealth?.[id]?.ok === false;
    const enabled = Boolean(state.settings?.engines?.[id]) && !blocked;
    const ready = hasKey && enabled;
    if (!ready) continue;

    const chip = document.createElement('span');
    chip.className = 'legend-chip ready';
    chip.textContent = meta.shortLabel;
    chip.style.borderColor = meta.color;
    chip.style.background = `${meta.color}26`;
    legend.appendChild(chip);
  }
}

function renderQuickEngineSelector(state) {
  const lang = getLang(state);
  const grid = document.getElementById('sp-engine-selector');
  const badge = document.getElementById('sp-quota-badge');
  const warn = document.getElementById('sp-quota-warn');
  grid.innerHTML = '';

  const enabledCount = getEnabledEngineIds(state).length;
  const readyCount = getReadyEngineIds(state).length;
  const shot = Boolean(state.settings?.includeScreenshot);
  const reqUnit = lang === 'en' ? 'req.' : 'pet.';
  badge.textContent = `${readyCount}/${MAX_ACTIVE_ENGINES} ${reqUnit}${shot ? ' + img' : ''}`;

  for (const id of ENGINE_ORDER) {
    const meta = ENGINES[id];
    const hasKey = hasEngineCredential(state, id);
    const health = state.engineHealth?.[id];
    const blocked = health?.ok === false;
    const enabled = Boolean(state.settings?.engines?.[id]) && !blocked;
    const atLimit = !enabled && enabledCount >= MAX_ACTIVE_ENGINES;
    const active = enabled && hasKey;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.disabled = blocked || atLimit;
    btn.className = `engine-chip ${active ? 'active' : ''} ${!hasKey || blocked ? 'missing-key' : ''} ${blocked ? 'blocked' : ''}`;
    btn.title = blocked
      ? t(lang, 'chipBlockedTip', { error: health.error || 'error' })
      : atLimit
        ? t(lang, 'chipMaxTip', { max: MAX_ACTIVE_ENGINES })
        : hasKey
          ? t(lang, 'chipToggleTip', {
              label: meta.label,
              action: t(lang, enabled ? 'actionDeactivate' : 'actionActivate'),
            })
          : t(lang, 'chipMissingKeyTip', { label: meta.label });
    if (active) {
      btn.style.borderColor = meta.color;
      btn.style.background = `${meta.color}22`;
    }
    btn.innerHTML = `<span class="engine-dot" style="background:${active ? meta.color : '#475569'}"></span><span>${escapeHtml(meta.shortLabel)}</span>`;
    btn.addEventListener('click', () => {
      if (blocked || atLimit) return;
      saveSettingsPatch({
        engines: { ...fullState.settings.engines, [id]: !enabled },
      });
    });
    grid.appendChild(btn);
  }

  const spaAuto = Boolean(state.settings?.autoAnalyzeOnChange);
  if (spaAuto && (readyCount >= 2 || shot)) {
    warn.classList.remove('hidden');
    warn.innerHTML = `${svgIcon('alertTriangle', 13)}<span>${escapeHtml(
      t(lang, 'spaQuotaWarn', { count: readyCount, img: shot ? ' + img' : '' })
    )}</span>`;
  } else {
    warn.classList.add('hidden');
    warn.innerHTML = '';
  }
}

function renderMetaStrip(state) {
  const lang = getLang(state);
  const strip = document.getElementById('sp-meta-strip');
  const res = state.lastResult;
  const pills = [];

  if (res?.mode) {
    pills.push(t(lang, res.mode === 'noul' ? 'modeNoul' : 'modeChoice'));
  }
  if (state.selectors?.optionSelector) {
    pills.push(t(lang, 'domainSelectorsActive'));
  } else {
    pills.push(t(lang, 'autoDetection'));
  }
  if (res?.includedScreenshot) {
    pills.push(t(lang, 'withScreenshot'));
  }

  strip.innerHTML = pills.map((p) => `<span class="meta-pill">${escapeHtml(p)}</span>`).join('');
}

function bannerMeta(status) {
  if (status === 'consensus_high' || status === 'single_high') {
    return { cls: 'high', icon: svgIcon('checkCircle', 15) };
  }
  if (status === 'consensus_weak' || status === 'single_weak') {
    return { cls: 'weak', icon: svgIcon('alertTriangle', 15) };
  }
  if (status === 'disagreement') {
    return { cls: 'disagree', icon: svgIcon('split', 15) };
  }
  return { cls: 'disagree', icon: svgIcon('xCircle', 15) };
}

function renderResults(state) {
  const lang = getLang(state);
  const area = document.getElementById('sp-results-area');
  const res = state.lastResult;
  const hasAnyEngine =
    state.hasGeminiKey ||
    state.hasTypesafeKey ||
    ['chromeNano', 'ollamaLocal', 'lmStudio'].some((id) => state.settings?.engines?.[id]);

  if (!hasAnyEngine) {
    area.innerHTML = `<div class="empty-box">${t(lang, 'noEngineConfigured')}</div>`;
    return;
  }

  if (!res) {
    area.innerHTML = `<div class="empty-box">${t(lang, 'readyPrompt', { max: MAX_ACTIVE_ENGINES })}</div>`;
    return;
  }

  if (!res.ok) {
    const errMsg =
      res.error ||
      res.consensus?.errors?.map((e) => `${e.label}: ${e.error}`).join(' | ') ||
      t(lang, 'unknownError');
    area.innerHTML = `
      <div class="banner disagree">
        <div class="banner-title">${svgIcon('xCircle', 15)}<span>${escapeHtml(t(lang, 'cannotAnalyze'))}</span></div>
        <div>${escapeHtml(errMsg)}</div>
      </div>
    `;
    return;
  }

  const c = res.consensus;
  const bm = bannerMeta(c.status);

  const optionsHtml = (c.optionBreakdown || [])
    .map((opt) => {
      const barsHtml = (opt.bars || [])
        .map(
          (b) => `
          <div class="bar-row">
            <span>${escapeHtml(b.shortLabel)}</span>
            <div class="bar-track"><div class="bar-fill" style="width:${b.pct}%;background:${b.color};"></div></div>
            <span style="text-align:right;font-weight:${b.isSelected ? '700' : '400'};">${b.pct}%</span>
          </div>
        `
        )
        .join('');
      return `
        <div class="option-card ${opt.isWinner ? 'winner' : ''}">
          <div class="option-head">
            <span>${escapeHtml(opt.text)}</span>
            ${opt.isWinner ? `<span class="winner-tag">${escapeHtml(t(lang, 'recommended'))}</span>` : ''}
          </div>
          <div class="bars">${barsHtml}</div>
        </div>
      `;
    })
    .join('');

  const reasoningsHtml = (c.reasonings || [])
    .map(
      (r) => `
      <details class="reasoning-card" open>
        <summary style="cursor:pointer;font-weight:700;margin-bottom:4px;">${escapeHtml(t(lang, 'reasoningPrefix'))} — ${escapeHtml(r.label)}</summary>
        <div>${escapeHtml(r.text)}</div>
      </details>
    `
    )
    .join('');

  const diagHtml = (c.diagnostics || [])
    .map((d) => {
      const detail = d.ok ? `${d.latencyMs ?? 0}ms · ${Math.round((d.confidence ?? 0) * 100)}%` : 'Error';
      return `<span class="diag-chip ${d.ok ? '' : 'err'}" title="${escapeHtml(d.error || detail)}">${escapeHtml(d.shortLabel)}: ${escapeHtml(detail)}</span>`;
    })
    .join('');

  const errorsHtml = (c.errors || []).length
    ? `
      <div class="engine-errors-box">
        <div class="engine-errors-title">${svgIcon('alertTriangle', 14)}<span>${escapeHtml(t(lang, 'enginesWithError', { count: c.errors.length }))}</span></div>
        ${(c.errors || [])
          .map(
            (e) =>
              `<div class="engine-error-item"><strong>${escapeHtml(e.label)}:</strong> ${escapeHtml(e.error)}</div>`
          )
          .join('')}
      </div>
    `
    : '';

  const pendingNames = (res.pendingEngines || []).map((id) => ENGINES[id]?.shortLabel || id);
  const pendingChipHtml = pendingNames.length
    ? `<span class="diag-chip">${svgIcon('refresh', 11, 'abde-spin')} ${escapeHtml(t(lang, 'inProgress', { names: pendingNames.join(', ') }))}</span>`
    : '';

  if (pendingNames.length > 0 && c.status === 'error') {
    area.innerHTML = `
      <div class="empty-box">${svgIcon('refresh', 14, 'abde-spin')} ${t(lang, 'queryingEngines', { names: escapeHtml(pendingNames.join(', ')) })}</div>
    `;
    return;
  }

  const quickAns = formatQuickAnswer(c);
  const quickAnsHtml = quickAns
    ? `<div class="quick-answer-box"><span>${escapeHtml(t(lang, 'answerLabel'))}</span><strong>${escapeHtml(quickAns)}</strong></div>`
    : '';

  area.innerHTML = `
    <div class="banner ${bm.cls}">
      <div class="banner-title">${bm.icon}<span>${escapeHtml(c.badgeText)}</span></div>
      <div>${escapeHtml(c.summaryText)}</div>
    </div>
    ${quickAnsHtml}
    ${errorsHtml}
    ${res.screenshotWarning ? `<div class="empty-box">${escapeHtml(res.screenshotWarning)}</div>` : ''}
    ${res.questionText ? `<div class="question-preview">${escapeHtml(res.questionText)}</div>` : ''}
    ${optionsHtml}
    ${reasoningsHtml}
    <div class="diag-strip">${diagHtml}${pendingChipHtml}</div>
  `;
}

function renderSettings(state) {
  const lang = getLang(state);
  const s = state.settings;
  document.getElementById('sp-shot-toggle').checked = Boolean(s.includeScreenshot);
  document.getElementById('sp-save-disk-toggle').checked = Boolean(s.saveToDisk);
  document.getElementById('sp-save-format').value = s.saveFormat === 'json' ? 'json' : 'md';
  document.getElementById('sp-save-dir-info').textContent = s.saveDirName
    ? t(lang, 'saveDirCustom', { name: s.saveDirName })
    : t(lang, 'saveDirDefault');
  const geminiEl = document.getElementById('sp-gemini-key');
  const savedGemini = state.secrets?.geminiApiKey || '';
  if (document.activeElement !== geminiEl && (savedGemini || !geminiEl.value.trim())) {
    geminiEl.value = savedGemini;
  }
  const typesafeEl = document.getElementById('sp-typesafe-key');
  const savedTypesafe = state.secrets?.typesafeApiKey || '';
  if (document.activeElement !== typesafeEl && (savedTypesafe || !typesafeEl.value.trim())) {
    typesafeEl.value = savedTypesafe;
  }
  document.getElementById('sp-jev-provider').value = s.jevProvider || 'auto';
  document.getElementById('sp-jev-model').value = s.jevModel || '';
  document.getElementById('sp-typesafe-url').value = s.typesafeEndpoint || '';
  document.getElementById('sp-reasoning-model').value = s.geminiReasoningModel || 'gemini-4-hydrogen';
  document.getElementById('sp-ollama-url').value = s.ollamaUrl || 'http://localhost:11434';
  const ollamaSel = document.getElementById('sp-ollama-model');
  const ollamaVal = s.ollamaModel || 'gemma3:4b';
  if (ollamaSel && ![...ollamaSel.options].some((o) => o.value === ollamaVal)) {
    const existing = [...ollamaSel.options].map((o) => o.value).filter(Boolean);
    populateModelSelect(ollamaSel, existing, ollamaVal, { preserveMissing: true });
  } else if (ollamaSel) {
    ollamaSel.value = ollamaVal;
  }

  document.getElementById('sp-lmstudio-url').value = s.lmStudioUrl || 'http://localhost:1234';
  const lmsSel = document.getElementById('sp-lmstudio-model');
  const lmsVal = s.lmStudioModel || '';
  if (lmsSel && ![...lmsSel.options].some((o) => o.value === lmsVal)) {
    const existing = [...lmsSel.options].map((o) => o.value).filter(Boolean);
    populateModelSelect(lmsSel, existing, lmsVal, {
      allowEmpty: true,
      emptyLabel: lang === 'en' ? '(Loaded model)' : '(Modelo cargado)',
      preserveMissing: true,
    });
  } else if (lmsSel) {
    lmsSel.value = lmsVal;
  }

  const jevProvider = s.jevProvider || 'auto';
  const showDirectUrl = jevProvider === 'auto' || jevProvider === 'typesafe';
  document.getElementById('sp-typesafe-url-wrap').classList.toggle('hidden', !showDirectUrl);

  const enabledCount = getEnabledEngineIds(state).length;
  const engCheckMap = [
    ['geminiDecision', 'sp-eng-d1', 'key-badge-d1'],
    ['typesafeJev', 'sp-eng-jev', 'key-badge-jev'],
    ['geminiHydrogen', 'sp-eng-h4', 'key-badge-h4'],
    ['chromeNano', 'sp-eng-nano', 'key-badge-nano'],
    ['ollamaLocal', 'sp-eng-ollama', 'key-badge-ollama'],
    ['lmStudio', 'sp-eng-lmstudio', 'key-badge-lmstudio'],
  ];

  for (const [engId, checkId, badgeId] of engCheckMap) {
    const blocked = state.engineHealth?.[engId]?.ok === false;
    const checked = Boolean(s.engines?.[engId]) && !blocked;
    const atLimit = !checked && enabledCount >= MAX_ACTIVE_ENGINES;
    const el = document.getElementById(checkId);
    el.checked = checked;
    el.disabled = blocked || atLimit;

    const hasCred = hasEngineCredential(state, engId);
    document.getElementById(badgeId).textContent = blocked
      ? t(lang, 'badgeFailedLive')
      : atLimit
        ? t(lang, 'badgeLimit')
        : hasCred
          ? ENGINES[engId]?.isLocal
            ? t(lang, 'badgeLocalFree')
            : t(lang, 'badgeReady')
          : t(lang, 'badgeMissingKey');
  }

  document.getElementById('sp-language').value = lang;
  document.getElementById('sp-ui-mode').value = s.uiMode || 'both';
  document.getElementById('sp-thresh-range').value = s.confidenceThreshold ?? 80;
  document.getElementById('sp-thresh-label').textContent = `${s.confidenceThreshold ?? 80}%`;
  document.getElementById('sp-spa-toggle').checked = Boolean(s.autoAnalyzeOnChange);

  const infoEl = document.getElementById('sp-selector-info');
  if (state.selectors?.optionSelector) {
    infoEl.innerHTML = t(lang, 'selectorDomainSaved', {
      host: escapeHtml(state.hostname),
      container: escapeHtml(state.selectors.containerSelector || '(body)'),
      option: escapeHtml(state.selectors.optionSelector),
    });
  } else {
    infoEl.textContent = t(lang, 'selectorDomainEmpty', {
      host: state.hostname || (lang === 'en' ? 'current' : 'actual'),
    });
  }
}

function renderShotZone() {
  const zone = document.getElementById('sp-shot-zone');
  const badge = document.getElementById('sp-shot-badge');
  const clearBtn = document.getElementById('sp-shot-clear-btn');
  const emptyEl = document.getElementById('sp-shot-empty');
  const previewEl = document.getElementById('sp-shot-preview');
  if (!zone) return;

  const lang = getLang();
  const shotEnabled = Boolean(
    document.getElementById('sp-shot-toggle')?.checked || fullState?.settings?.includeScreenshot
  );
  const resShot = fullState?.lastResult?.screenshotBase64
    ? {
        dataUrl: `data:${fullState.lastResult.screenshotMimeType || 'image/jpeg'};base64,${fullState.lastResult.screenshotBase64}`,
        isPasted: false,
      }
    : null;
  const displayShot = pastedShot ? { dataUrl: pastedShot.dataUrl, isPasted: true } : resShot;

  const visible = shotEnabled || Boolean(displayShot);
  zone.classList.toggle('hidden', !visible);
  if (!visible) return;

  if (displayShot) {
    badge.textContent = t(lang, displayShot.isPasted ? 'shotZonePasted' : 'shotZoneAuto');
    clearBtn.classList.toggle('hidden', !pastedShot);
    emptyEl.classList.add('hidden');
    previewEl.src = displayShot.dataUrl;
    previewEl.classList.remove('hidden');
  } else {
    badge.textContent = t(lang, 'includeScreenshot');
    clearBtn.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    previewEl.classList.add('hidden');
    previewEl.removeAttribute('src');
  }
}

function applySettingsCollapseState(state) {
  if (!state) return;
  const s = state.settings || {};
  const anyLocalEnabled = ['chromeNano', 'ollamaLocal', 'lmStudio'].some((id) => Boolean(s.engines?.[id]));
  const localBroken = ['chromeNano', 'ollamaLocal', 'lmStudio'].some(
    (id) => Boolean(s.engines?.[id]) && state.engineHealth?.[id]?.ok === false
  );

  const pendingMap = {
    'api-keys': !state.hasGeminiKey && !state.hasTypesafeKey && !anyLocalEnabled,
    'local-engines': localBroken,
    'analysis-engines': !hasGreenEngine(state),
    'ui-behavior': false,
    'disk-save': Boolean(s.saveToDisk) && !s.saveDirName,
    'visual-picker': false,
  };

  document.querySelectorAll('#tab-settings details.collapsible-card').forEach((detailsEl) => {
    const sec = detailsEl.dataset.section;
    if (!sec || manuallyToggledSections.has(sec)) return;
    detailsEl.open = Boolean(pendingMap[sec]);
  });
}

function renderAll() {
  if (!fullState) return;
  applyTranslations(getLang());
  renderHeader(fullState);
  renderQuickEngineSelector(fullState);
  renderMetaStrip(fullState);
  renderResults(fullState);
  renderSettings(fullState);
  if (!settingsAutoApplied) {
    applySettingsCollapseState(fullState);
    settingsAutoApplied = true;
  }
  renderShotZone();
}

async function refreshState() {
  const state = await chrome.runtime.sendMessage({ type: MSG.GET_FULL_SETTINGS });
  if (state?.ok) {
    fullState = state;
    renderAll();
  }
}

async function saveSettingsPatch(patch, secretsPatch = null) {
  const payload = { type: MSG.SAVE_SETTINGS, settings: patch };
  if (secretsPatch) payload.secrets = secretsPatch;
  const res = await chrome.runtime.sendMessage(payload);
  if (res?.ok && fullState) {
    fullState.settings = res.settings;
    fullState.hasGeminiKey = res.hasGeminiKey;
    fullState.hasTypesafeKey = res.hasTypesafeKey;
    if (res.engineHealth) fullState.engineHealth = res.engineHealth;
    if (secretsPatch) {
      fullState.secrets = { ...fullState.secrets, ...secretsPatch };
    }
    renderAll();
  }
  return res;
}

function switchTab(name) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === name);
  });
  document.getElementById('tab-analysis').classList.toggle('hidden', name !== 'analysis');
  document.getElementById('tab-settings').classList.toggle('hidden', name !== 'settings');
  if (name === 'settings' && fullState) {
    applySettingsCollapseState(fullState);
  }
}

async function maybeSaveResultToDisk(result) {
  if (!result?.ok) return;
  if (Array.isArray(result.pendingEngines) && result.pendingEngines.length > 0) return;
  if (!fullState?.settings?.saveToDisk) return;

  const key = `${result.timestamp || ''}:${result.hostname || ''}`;
  if (key && key === lastSavedKey) return;
  lastSavedKey = key;

  const statusEl = document.getElementById('sp-disk-status');
  const lang = getLang();
  const res = await saveAnalysisToDisk(result, fullState.settings);
  if (!statusEl) return;
  statusEl.classList.remove('hidden');
  if (res.ok) {
    statusEl.textContent = t(lang, 'savedToDisk', { file: res.filename });
  } else {
    statusEl.textContent = t(lang, 'saveDiskErr', { error: res.error || 'error' });
  }
}

async function ensureSaveFolderOnGesture() {
  const perm = await ensureDirectoryPermission().catch(() => ({ ok: false }));
  if (perm.ok) return true;
  if (perm.noHandle) {
    const picked = await pickWorkingDirectory();
    if (picked.ok) {
      await saveSettingsPatch({ saveDirName: picked.name });
      return true;
    }
  }
  return false;
}

async function triggerAnalyze() {
  if (fullState && !hasGreenEngine(fullState)) {
    switchTab('settings');
    return;
  }
  if (isAnalyzing) return;
  if (fullState?.settings?.saveToDisk) {
    await ensureSaveFolderOnGesture();
  }
  isAnalyzing = true;
  if (fullState) {
    fullState.lastResult = null;
    renderResults(fullState);
  }
  applyTranslations(getLang());
  try {
    const result = await chrome.runtime.sendMessage({
      type: MSG.ANALYZE_TAB,
      includeScreenshot: document.getElementById('sp-shot-toggle')?.checked || Boolean(pastedShot),
      customScreenshotBase64: pastedShot?.base64 || null,
      customScreenshotMimeType: pastedShot?.mimeType || null,
    });
    if (fullState && result) {
      fullState.lastResult = result;
      renderAll();
      await maybeSaveResultToDisk(result);
    }
  } finally {
    isAnalyzing = false;
    applyTranslations(getLang());
  }
}

async function triggerClear() {
  pastedShot = null;
  await chrome.runtime.sendMessage({ type: MSG.CLEAR_HIGHLIGHTS });
  if (fullState) {
    fullState.lastResult = null;
    renderAll();
  }
}

async function normalizeClipboardImage(blob) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = dataUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const jpegUrl = canvas.toDataURL('image/jpeg', 0.92);
    return {
      dataUrl: jpegUrl,
      base64: jpegUrl.replace(/^data:image\/\w+;base64,/, ''),
      mimeType: 'image/jpeg',
    };
  } catch {
    const mimeMatch = String(dataUrl).match(/^data:(image\/[\w+-]+);base64,/);
    return {
      dataUrl,
      base64: String(dataUrl).replace(/^data:[^;]+;base64,/, ''),
      mimeType: mimeMatch?.[1] || blob.type || 'image/png',
    };
  }
}

async function init() {
  renderStaticIcons();
  await refreshState();

  try {
    const stored = await chrome.storage.local.get(SIDEPANEL_TAB_KEY);
    if (stored?.[SIDEPANEL_TAB_KEY] === 'settings') {
      await chrome.storage.local.remove(SIDEPANEL_TAB_KEY);
      switchTab('settings');
    }
  } catch {
    // Ignore storage read failure
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll('#tab-settings details.collapsible-card .card-summary').forEach((summary) => {
    summary.addEventListener('click', () => {
      const details = summary.closest('details.collapsible-card');
      const sec = details?.dataset.section;
      if (sec) manuallyToggledSections.add(sec);
    });
  });

  const localDetails = document.querySelector('#tab-settings details[data-section="local-engines"]');
  if (localDetails) {
    localDetails.addEventListener('toggle', () => {
      if (localDetails.open && !localModelsAutoChecked) {
        localModelsAutoChecked = true;
        detectLocalModels('ollama', { silentIfOffline: false });
        detectLocalModels('lmStudio', { silentIfOffline: false });
      }
    });
    if (localDetails.open && !localModelsAutoChecked) {
      localModelsAutoChecked = true;
      detectLocalModels('ollama', { silentIfOffline: false });
      detectLocalModels('lmStudio', { silentIfOffline: false });
    }
  }

  document.getElementById('sp-shot-toggle').addEventListener('change', (e) => {
    saveSettingsPatch({ includeScreenshot: e.target.checked });
  });

  document.getElementById('sp-shot-clear-btn').addEventListener('click', () => {
    pastedShot = null;
    renderShotZone();
  });

  document.addEventListener('paste', async (e) => {
    const items = [...(e.clipboardData?.items || [])];
    const imgItem = items.find((it) => it.type?.startsWith('image/'));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    pastedShot = await normalizeClipboardImage(file);
    if (fullState?.settings && !fullState.settings.includeScreenshot) {
      await saveSettingsPatch({ includeScreenshot: true });
    } else {
      renderShotZone();
    }
  });

  document.getElementById('sp-save-disk-toggle').addEventListener('change', async (e) => {
    const checked = e.target.checked;
    if (checked) {
      const ok = await ensureSaveFolderOnGesture();
      if (!ok) {
        const statusEl = document.getElementById('sp-disk-status');
        if (statusEl) {
          statusEl.classList.remove('hidden');
          statusEl.textContent = t(getLang(), 'pickDirNoPromptHint');
        }
      }
    }
    await saveSettingsPatch({ saveToDisk: checked });
  });

  document.getElementById('sp-save-format').addEventListener('change', (e) => {
    saveSettingsPatch({ saveFormat: e.target.value === 'json' ? 'json' : 'md' });
  });

  document.getElementById('sp-pick-dir-btn').addEventListener('click', async () => {
    const fb = document.getElementById('sp-disk-feedback');
    const lang = getLang();
    const res = await pickWorkingDirectory();
    if (res.ok) {
      await saveSettingsPatch({ saveDirName: res.name });
      fb.innerHTML = `${svgIcon('check', 13)}<span>${escapeHtml(t(lang, 'saved'))}</span>`;
      setTimeout(() => {
        fb.innerHTML = '';
      }, 2200);
    } else if (!res.aborted && res.error) {
      fb.textContent = res.error;
    }
  });

  document.getElementById('sp-clear-dir-btn').addEventListener('click', async () => {
    await clearDirectoryHandle().catch(() => {});
    await saveSettingsPatch({ saveDirName: '' });
  });

  document.querySelectorAll('.eye-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      const isPass = input.type === 'password';
      input.type = isPass ? 'text' : 'password';
      btn.innerHTML = svgIcon(isPass ? 'eyeOff' : 'eye', 14);
      btn.title = t(getLang(), isPass ? 'hide' : 'show');
    });
  });

  document.getElementById('sp-save-keys-btn').addEventListener('click', async () => {
    const geminiApiKey = document.getElementById('sp-gemini-key').value.trim();
    const typesafeApiKey = document.getElementById('sp-typesafe-key').value.trim();
    const typesafeEndpoint = document.getElementById('sp-typesafe-url').value.trim();
    const jevProvider = document.getElementById('sp-jev-provider').value;
    const jevModel = document.getElementById('sp-jev-model').value.trim();
    const res = await saveSettingsPatch(
      {
        jevProvider,
        jevModel,
        typesafeEndpoint: typesafeEndpoint || 'https://api.typesafe.ai/v1/systemone',
      },
      { geminiApiKey, typesafeApiKey }
    );
    const lang = getLang();
    const fb = document.getElementById('sp-keys-feedback');
    fb.innerHTML = res?.ok
      ? `${svgIcon('check', 13)}<span>${escapeHtml(t(lang, 'saved'))}</span>`
      : escapeHtml(t(lang, 'saveError'));
    setTimeout(() => {
      fb.innerHTML = '';
    }, 2200);
  });

  async function runKeyTest(provider, btnId, statusId, getPayload) {
    const lang = getLang();
    const btn = document.getElementById(btnId);
    const statusEl = document.getElementById(statusId);
    btn.disabled = true;
    btn.textContent = '...';
    statusEl.className = 'key-test-status';
    statusEl.classList.remove('hidden');
    statusEl.innerHTML = `${svgIcon('refresh', 13, 'abde-spin')}<span>${escapeHtml(t(lang, 'testing'))}</span>`;

    try {
      const mode = document.getElementById('sp-test-mode')?.value || 'key';
      const res = await chrome.runtime.sendMessage({
        type: MSG.TEST_API_KEY,
        provider,
        mode,
        ...getPayload(),
      });
      const cls = !res?.ok ? 'err' : res.warning ? 'warn' : 'ok';
      const icon = !res?.ok ? 'xCircle' : res.warning ? 'alertTriangle' : 'checkCircle';
      statusEl.className = `key-test-status ${cls}`;
      statusEl.innerHTML = `${svgIcon(icon, 13)}<span>${escapeHtml(res?.message || t(getLang(), 'noResponse'))}</span>`;
    } catch (err) {
      statusEl.className = 'key-test-status err';
      statusEl.innerHTML = `${svgIcon('xCircle', 13)}<span>${escapeHtml(err?.message || 'Error')}</span>`;
    } finally {
      btn.disabled = false;
      btn.textContent = t(getLang(), 'testBtn');
    }
  }

  document.getElementById('sp-test-gemini-btn').addEventListener('click', () => {
    runKeyTest('gemini', 'sp-test-gemini-btn', 'sp-gemini-test-status', () => ({
      apiKey: document.getElementById('sp-gemini-key').value.trim(),
      settingsOverride: {
        geminiReasoningModel: document.getElementById('sp-reasoning-model').value.trim() || 'gemini-4-hydrogen',
      },
    }));
  });

  document.getElementById('sp-test-jev-btn').addEventListener('click', () => {
    runKeyTest('jev', 'sp-test-jev-btn', 'sp-jev-test-status', () => ({
      apiKey: document.getElementById('sp-typesafe-key').value.trim(),
      settingsOverride: {
        jevProvider: document.getElementById('sp-jev-provider').value,
        jevModel: document.getElementById('sp-jev-model').value.trim(),
        typesafeEndpoint: document.getElementById('sp-typesafe-url').value.trim(),
      },
    }));
  });

  document.getElementById('sp-test-nano-btn').addEventListener('click', () => {
    runKeyTest('chromeNano', 'sp-test-nano-btn', 'sp-nano-test-status', () => ({}));
  });

  async function detectLocalModels(provider, { silentIfOffline = false } = {}) {
    const lang = getLang();
    const isOllama = provider === 'ollama';
    const btn = document.getElementById(isOllama ? 'sp-detect-ollama-btn' : 'sp-detect-lmstudio-btn');
    const statusEl = document.getElementById(
      isOllama ? 'sp-ollama-test-status' : 'sp-lmstudio-test-status'
    );
    const selectEl = document.getElementById(isOllama ? 'sp-ollama-model' : 'sp-lmstudio-model');
    const url = document.getElementById(isOllama ? 'sp-ollama-url' : 'sp-lmstudio-url').value.trim();

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = svgIcon('refresh', 13, 'abde-spin');
    }
    try {
      const res = await chrome.runtime.sendMessage({
        type: MSG.LIST_LOCAL_MODELS,
        provider,
        settingsOverride: isOllama
          ? { ollamaUrl: url || 'http://localhost:11434' }
          : { lmStudioUrl: url || 'http://localhost:1234' },
      });

      if (res?.ok && res.running) {
        const models = res.models || [];
        const prevValue = selectEl?.value || '';
        if (selectEl) {
          populateModelSelect(selectEl, models, prevValue, {
            allowEmpty: !isOllama,
            emptyLabel: lang === 'en' ? '(Loaded model)' : '(Modelo cargado)',
            preserveMissing: models.length === 0,
          });
          if (models.length > 0 && !models.includes(prevValue)) {
            selectEl.value = models[0];
            if (isOllama) {
              await saveSettingsPatch({ ollamaModel: models[0] });
            } else {
              await saveSettingsPatch({ lmStudioModel: models[0] });
            }
          }
        }
        if (statusEl) {
          const emptyWarn = models.length === 0;
          statusEl.className = `key-test-status ${emptyWarn ? 'warn' : 'ok'}`;
          statusEl.classList.remove('hidden');
          const msg = emptyWarn
            ? t(lang, 'serverOnlineEmpty')
            : t(lang, 'serverOnline', { count: models.length });
          statusEl.innerHTML = `${svgIcon(emptyWarn ? 'alertTriangle' : 'checkCircle', 13)}<span>${escapeHtml(msg)}</span>`;
        }
      } else if (!silentIfOffline && statusEl) {
        statusEl.className = 'key-test-status err';
        statusEl.classList.remove('hidden');
        const msg = isOllama
          ? t(lang, 'serverOfflineOllama', { url: url || 'http://localhost:11434' })
          : t(lang, 'serverOfflineLmStudio');
        statusEl.innerHTML = `${svgIcon('xCircle', 13)}<span>${escapeHtml(msg)}</span>`;
      }
    } catch {
      // Ignore transient message error
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = svgIcon('refresh', 13);
      }
    }
  }

  document.getElementById('sp-ollama-model').addEventListener('change', (e) => {
    saveSettingsPatch({ ollamaModel: e.target.value });
  });

  document.getElementById('sp-lmstudio-model').addEventListener('change', (e) => {
    saveSettingsPatch({ lmStudioModel: e.target.value });
  });

  document.getElementById('sp-detect-ollama-btn').addEventListener('click', () => {
    detectLocalModels('ollama');
  });

  document.getElementById('sp-detect-lmstudio-btn').addEventListener('click', () => {
    detectLocalModels('lmStudio');
  });

  document.getElementById('sp-test-ollama-btn').addEventListener('click', () => {
    runKeyTest('ollama', 'sp-test-ollama-btn', 'sp-ollama-test-status', () => ({
      settingsOverride: {
        ollamaUrl: document.getElementById('sp-ollama-url').value.trim() || 'http://localhost:11434',
        ollamaModel: document.getElementById('sp-ollama-model').value.trim() || 'gemma3:4b',
      },
    }));
  });

  document.getElementById('sp-test-lmstudio-btn').addEventListener('click', () => {
    runKeyTest('lmStudio', 'sp-test-lmstudio-btn', 'sp-lmstudio-test-status', () => ({
      settingsOverride: {
        lmStudioUrl: document.getElementById('sp-lmstudio-url').value.trim() || 'http://localhost:1234',
        lmStudioModel: document.getElementById('sp-lmstudio-model').value.trim(),
      },
    }));
  });

  document.getElementById('sp-save-local-btn').addEventListener('click', async () => {
    const res = await saveSettingsPatch({
      ollamaUrl: document.getElementById('sp-ollama-url').value.trim() || 'http://localhost:11434',
      ollamaModel: document.getElementById('sp-ollama-model').value.trim() || 'gemma3:4b',
      lmStudioUrl: document.getElementById('sp-lmstudio-url').value.trim() || 'http://localhost:1234',
      lmStudioModel: document.getElementById('sp-lmstudio-model').value.trim(),
    });
    const lang = getLang();
    const fb = document.getElementById('sp-local-feedback');
    fb.innerHTML = res?.ok
      ? `${svgIcon('check', 13)}<span>${escapeHtml(t(lang, 'saved'))}</span>`
      : escapeHtml(t(lang, 'saveError'));
    setTimeout(() => {
      fb.innerHTML = '';
    }, 2200);
  });

  document.getElementById('sp-jev-provider').addEventListener('change', (e) => {
    saveSettingsPatch({ jevProvider: e.target.value });
  });

  document.getElementById('sp-jev-model').addEventListener('change', (e) => {
    saveSettingsPatch({ jevModel: e.target.value.trim() });
  });

  const engineCheckboxIds = [
    ['sp-eng-d1', 'geminiDecision'],
    ['sp-eng-jev', 'typesafeJev'],
    ['sp-eng-h4', 'geminiHydrogen'],
    ['sp-eng-nano', 'chromeNano'],
    ['sp-eng-ollama', 'ollamaLocal'],
    ['sp-eng-lmstudio', 'lmStudio'],
  ];
  for (const [elId, engineId] of engineCheckboxIds) {
    document.getElementById(elId).addEventListener('change', (e) => {
      saveSettingsPatch({
        engines: { ...fullState.settings.engines, [engineId]: e.target.checked },
      });
    });
  }

  document.getElementById('sp-reasoning-model').addEventListener('change', (e) => {
    const model = e.target.value.trim() || 'gemini-4-hydrogen';
    saveSettingsPatch({ geminiReasoningModel: model });
  });

  document.getElementById('sp-language').addEventListener('change', (e) => {
    saveSettingsPatch({ language: normalizeLang(e.target.value) });
  });

  document.getElementById('sp-ui-mode').addEventListener('change', (e) => {
    saveSettingsPatch({ uiMode: e.target.value });
  });

  const range = document.getElementById('sp-thresh-range');
  range.addEventListener('input', (e) => {
    document.getElementById('sp-thresh-label').textContent = `${e.target.value}%`;
  });
  range.addEventListener('change', (e) => {
    saveSettingsPatch({ confidenceThreshold: Number(e.target.value) });
  });

  document.getElementById('sp-spa-toggle').addEventListener('change', (e) => {
    saveSettingsPatch({ autoAnalyzeOnChange: e.target.checked });
  });

  document.getElementById('sp-picker-btn').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: MSG.START_PICKER });
  });

  document.getElementById('sp-reset-sel-btn').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({
      type: MSG.RESET_SELECTORS,
      hostname: fullState?.hostname,
    });
    await refreshState();
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === MSG.ANALYSIS_RESULT && fullState) {
      fullState.lastResult = message.result;
      renderAll();
      maybeSaveResultToDisk(message.result);
    } else if (message?.type === MSG.CLEAR_FRAME_HIGHLIGHTS && fullState) {
      pastedShot = null;
      fullState.lastResult = null;
      renderAll();
    } else if (message?.type === MSG.SWITCH_SIDEPANEL_TAB && message.tab) {
      switchTab(message.tab);
      chrome.storage.local.remove(SIDEPANEL_TAB_KEY).catch(() => {});
    } else if (message?.type === MSG.SETTINGS_UPDATED) {
      refreshState();
    }
  });

  chrome.tabs.onActivated.addListener(() => {
    refreshState();
  });

  chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
    if (changeInfo.status === 'complete') {
      refreshState();
    }
  });
}

init();
