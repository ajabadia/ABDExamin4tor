import {
  ENGINES,
  ENGINE_ORDER,
  GEMINI_REASONING_MODELS,
  JEV_PROVIDERS,
  MSG,
} from '../shared/constants.js';
import { svgIcon } from '../shared/icons.js';

let fullState = null;
let isAnalyzing = false;

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getReadyEngineIds(state) {
  return ENGINE_ORDER.filter((id) => {
    const meta = ENGINES[id];
    const hasKey =
      meta.requiresKey === 'geminiApiKey' ? state.hasGeminiKey : state.hasTypesafeKey;
    return hasKey && Boolean(state.settings?.engines?.[id]);
  });
}

function renderStaticIcons() {
  document.getElementById('sp-analyze-btn').innerHTML = `${svgIcon('zap', 14)}<span>Analizar (F8)</span>`;
  document.getElementById('sp-clear-btn').innerHTML = `${svgIcon('trash', 14)}<span>Limpiar</span>`;
  document.getElementById('sp-picker-btn').innerHTML = `${svgIcon('crosshair', 14)}<span>Selector Visual</span>`;

  document.querySelectorAll('.eye-btn').forEach((btn) => {
    const input = document.getElementById(btn.dataset.target);
    const showing = input?.type === 'text';
    btn.innerHTML = svgIcon(showing ? 'eyeOff' : 'eye', 14);
    btn.title = showing ? 'Ocultar' : 'Mostrar';
  });

  const dl = document.getElementById('sp-reasoning-models');
  if (dl && dl.children.length === 0) {
    for (const modelId of GEMINI_REASONING_MODELS) {
      const opt = document.createElement('option');
      opt.value = modelId;
      dl.appendChild(opt);
    }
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
  document.getElementById('sp-host').textContent = state.hostname || 'Pestaña activa';
  const legend = document.getElementById('sp-engine-legend');
  legend.innerHTML = '';

  for (const id of ENGINE_ORDER) {
    const meta = ENGINES[id];
    const hasKey =
      meta.requiresKey === 'geminiApiKey' ? state.hasGeminiKey : state.hasTypesafeKey;
    const enabled = Boolean(state.settings?.engines?.[id]);
    const ready = hasKey && enabled;
    const chip = document.createElement('span');
    chip.className = `legend-chip ${ready ? 'ready' : ''}`;
    chip.textContent = meta.shortLabel;
    if (ready) {
      chip.style.borderColor = meta.color;
      chip.style.background = `${meta.color}26`;
    }
    legend.appendChild(chip);
  }
}

function renderQuickEngineSelector(state) {
  const grid = document.getElementById('sp-engine-selector');
  const badge = document.getElementById('sp-quota-badge');
  const warn = document.getElementById('sp-quota-warn');
  grid.innerHTML = '';

  const readyCount = getReadyEngineIds(state).length;
  const shot = Boolean(state.settings?.includeScreenshot);
  badge.textContent = `${readyCount} ${readyCount === 1 ? 'petición' : 'peticiones'} / análisis${shot ? ' + img' : ''}`;

  for (const id of ENGINE_ORDER) {
    const meta = ENGINES[id];
    const hasKey =
      meta.requiresKey === 'geminiApiKey' ? state.hasGeminiKey : state.hasTypesafeKey;
    const enabled = Boolean(state.settings?.engines?.[id]);
    const active = enabled && hasKey;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `engine-chip ${active ? 'active' : ''} ${hasKey ? '' : 'missing-key'}`;
    btn.title = hasKey
      ? `${meta.label}: clic para ${enabled ? 'desactivar' : 'activar'}`
      : `${meta.label}: falta API Key en Ajustes`;
    if (active) {
      btn.style.borderColor = meta.color;
      btn.style.background = `${meta.color}22`;
    }
    btn.innerHTML = `<span class="engine-dot" style="background:${active ? meta.color : '#475569'}"></span><span>${escapeHtml(meta.shortLabel)}</span>`;
    btn.addEventListener('click', () => {
      saveSettingsPatch({
        engines: { ...fullState.settings.engines, [id]: !enabled },
      });
    });
    grid.appendChild(btn);
  }

  const spaAuto = Boolean(state.settings?.autoAnalyzeOnChange);
  if (spaAuto && (readyCount >= 2 || shot)) {
    warn.classList.remove('hidden');
    warn.innerHTML = `${svgIcon('alertTriangle', 13)}<span>Re-análisis SPA activo con ${readyCount} motores${shot ? ' y captura' : ''}: vigila tu límite RPM en capa gratuita.</span>`;
  } else {
    warn.classList.add('hidden');
    warn.innerHTML = '';
  }
}

function renderMetaStrip(state) {
  const strip = document.getElementById('sp-meta-strip');
  const res = state.lastResult;
  const pills = [];

  if (res?.mode) {
    pills.push(res.mode === 'noul' ? 'Multirrespuesta (noul)' : 'Opción única (choice)');
  }
  if (state.selectors?.optionSelector) {
    pills.push('Selectores del dominio activos');
  } else {
    pills.push('Detección automática');
  }
  if (res?.includedScreenshot) {
    pills.push('Con captura');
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
  const area = document.getElementById('sp-results-area');
  const res = state.lastResult;
  const hasAnyKey = state.hasGeminiKey || state.hasTypesafeKey;

  if (!hasAnyKey) {
    area.innerHTML = `<div class="empty-box">Ve a la pestaña <b>Ajustes</b> y guarda tu <code>GEMINI_API_KEY</code> (y opcionalmente <code>TYPESAFE_API_KEY</code> para Jev).</div>`;
    return;
  }

  if (!res) {
    area.innerHTML = `<div class="empty-box">Elige los motores arriba y pulsa <b>Analizar (F8)</b> para evaluar la pregunta actual.</div>`;
    return;
  }

  if (!res.ok) {
    const errMsg =
      res.error ||
      res.consensus?.errors?.map((e) => `${e.label}: ${e.error}`).join(' | ') ||
      'Error desconocido';
    area.innerHTML = `
      <div class="banner disagree">
        <div class="banner-title">${svgIcon('xCircle', 15)}<span>No se pudo analizar</span></div>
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
            ${opt.isWinner ? '<span class="winner-tag">Recomendada</span>' : ''}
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
        <summary style="cursor:pointer;font-weight:700;margin-bottom:4px;">Razonamiento — ${escapeHtml(r.label)}</summary>
        <div>${escapeHtml(r.text)}</div>
      </details>
    `
    )
    .join('');

  const diagHtml = (c.diagnostics || [])
    .map((d) => {
      const detail = d.ok ? `${d.latencyMs ?? 0}ms · conf ${Math.round((d.confidence ?? 0) * 100)}%` : `Error`;
      return `<span class="diag-chip ${d.ok ? '' : 'err'}" title="${escapeHtml(d.error || detail)}">${escapeHtml(d.shortLabel)}: ${escapeHtml(detail)}</span>`;
    })
    .join('');

  const errorsHtml = (c.errors || []).length
    ? `
      <div class="engine-errors-box">
        <div class="engine-errors-title">${svgIcon('alertTriangle', 14)}<span>Motores con error (${c.errors.length})</span></div>
        ${(c.errors || [])
          .map(
            (e) =>
              `<div class="engine-error-item"><strong>${escapeHtml(e.label)}:</strong> ${escapeHtml(e.error)}</div>`
          )
          .join('')}
      </div>
    `
    : '';

  area.innerHTML = `
    <div class="banner ${bm.cls}">
      <div class="banner-title">${bm.icon}<span>${escapeHtml(c.badgeText)}</span></div>
      <div>${escapeHtml(c.summaryText)}</div>
    </div>
    ${errorsHtml}
    ${res.screenshotWarning ? `<div class="empty-box">${escapeHtml(res.screenshotWarning)}</div>` : ''}
    ${res.questionText ? `<div class="question-preview">${escapeHtml(res.questionText)}</div>` : ''}
    ${optionsHtml}
    ${reasoningsHtml}
    <div class="diag-strip">${diagHtml}</div>
  `;
}

function renderSettings(state) {
  const s = state.settings;
  document.getElementById('sp-shot-toggle').checked = Boolean(s.includeScreenshot);
  document.getElementById('sp-gemini-key').value = state.secrets?.geminiApiKey || '';
  document.getElementById('sp-typesafe-key').value = state.secrets?.typesafeApiKey || '';
  document.getElementById('sp-jev-provider').value = s.jevProvider || 'auto';
  document.getElementById('sp-jev-model').value = s.jevModel || '';
  document.getElementById('sp-typesafe-url').value = s.typesafeEndpoint || '';
  document.getElementById('sp-reasoning-model').value = s.geminiReasoningModel || 'gemini-4-hydrogen';

  const jevProvider = s.jevProvider || 'auto';
  const showDirectUrl = jevProvider === 'auto' || jevProvider === 'typesafe';
  document.getElementById('sp-typesafe-url-wrap').classList.toggle('hidden', !showDirectUrl);

  document.getElementById('sp-eng-d1').checked = Boolean(s.engines?.geminiDecision);
  document.getElementById('sp-eng-jev').checked = Boolean(s.engines?.typesafeJev);
  document.getElementById('sp-eng-h4').checked = Boolean(s.engines?.geminiHydrogen);

  document.getElementById('key-badge-d1').textContent = state.hasGeminiKey ? '(listo)' : '(falta Gemini key)';
  document.getElementById('key-badge-jev').textContent = state.hasTypesafeKey ? '(listo)' : '(falta TypeSafe key)';
  document.getElementById('key-badge-h4').textContent = state.hasGeminiKey ? '(listo)' : '(falta Gemini key)';

  document.getElementById('sp-ui-mode').value = s.uiMode || 'both';
  document.getElementById('sp-thresh-range').value = s.confidenceThreshold ?? 80;
  document.getElementById('sp-thresh-label').textContent = `${s.confidenceThreshold ?? 80}%`;
  document.getElementById('sp-spa-toggle').checked = Boolean(s.autoAnalyzeOnChange);

  const infoEl = document.getElementById('sp-selector-info');
  if (state.selectors?.optionSelector) {
    infoEl.innerHTML = `Dominio <b>${escapeHtml(state.hostname)}</b>:<br/>Contenedor: <code>${escapeHtml(state.selectors.containerSelector || '(body)')}</code><br/>Opciones: <code>${escapeHtml(state.selectors.optionSelector)}</code>`;
  } else {
    infoEl.textContent = `Dominio ${state.hostname || 'actual'}: sin selectores manuales (usando detección automática).`;
  }
}

function renderAll() {
  if (!fullState) return;
  renderHeader(fullState);
  renderQuickEngineSelector(fullState);
  renderMetaStrip(fullState);
  renderResults(fullState);
  renderSettings(fullState);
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
}

async function init() {
  renderStaticIcons();
  await refreshState();

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('sp-analyze-btn').addEventListener('click', async () => {
    if (isAnalyzing) return;
    isAnalyzing = true;
    const btn = document.getElementById('sp-analyze-btn');
    btn.disabled = true;
    btn.innerHTML = `${svgIcon('refresh', 14)}<span>Analizando...</span>`;
    try {
      const result = await chrome.runtime.sendMessage({
        type: MSG.ANALYZE_TAB,
        includeScreenshot: document.getElementById('sp-shot-toggle').checked,
      });
      if (fullState && result) {
        fullState.lastResult = result;
        renderAll();
      }
    } finally {
      isAnalyzing = false;
      btn.disabled = false;
      btn.innerHTML = `${svgIcon('zap', 14)}<span>Analizar (F8)</span>`;
    }
  });

  document.getElementById('sp-clear-btn').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: MSG.CLEAR_HIGHLIGHTS });
    if (fullState) {
      fullState.lastResult = null;
      renderAll();
    }
  });

  document.getElementById('sp-shot-toggle').addEventListener('change', (e) => {
    saveSettingsPatch({ includeScreenshot: e.target.checked });
  });

  document.querySelectorAll('.eye-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      const isPass = input.type === 'password';
      input.type = isPass ? 'text' : 'password';
      btn.innerHTML = svgIcon(isPass ? 'eyeOff' : 'eye', 14);
      btn.title = isPass ? 'Ocultar' : 'Mostrar';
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
    const fb = document.getElementById('sp-keys-feedback');
    fb.innerHTML = res?.ok ? `${svgIcon('check', 13)}<span>Guardado</span>` : 'Error al guardar';
    setTimeout(() => {
      fb.innerHTML = '';
    }, 2200);
  });

  async function runKeyTest(provider, btnId, statusId, getPayload) {
    const btn = document.getElementById(btnId);
    const statusEl = document.getElementById(statusId);
    btn.disabled = true;
    btn.textContent = '...';
    statusEl.className = 'key-test-status';
    statusEl.classList.remove('hidden');
    statusEl.innerHTML = `${svgIcon('refresh', 13)}<span>Comprobando clave...</span>`;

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
      statusEl.innerHTML = `${svgIcon(icon, 13)}<span>${escapeHtml(res?.message || 'Sin respuesta')}</span>`;
    } catch (err) {
      statusEl.className = 'key-test-status err';
      statusEl.innerHTML = `${svgIcon('xCircle', 13)}<span>${escapeHtml(err?.message || 'Error')}</span>`;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Probar';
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

  document.getElementById('sp-jev-provider').addEventListener('change', (e) => {
    saveSettingsPatch({ jevProvider: e.target.value });
  });

  document.getElementById('sp-jev-model').addEventListener('change', (e) => {
    saveSettingsPatch({ jevModel: e.target.value.trim() });
  });

  document.getElementById('sp-eng-d1').addEventListener('change', (e) => {
    saveSettingsPatch({
      engines: { ...fullState.settings.engines, geminiDecision: e.target.checked },
    });
  });
  document.getElementById('sp-eng-jev').addEventListener('change', (e) => {
    saveSettingsPatch({
      engines: { ...fullState.settings.engines, typesafeJev: e.target.checked },
    });
  });
  document.getElementById('sp-eng-h4').addEventListener('change', (e) => {
    saveSettingsPatch({
      engines: { ...fullState.settings.engines, geminiHydrogen: e.target.checked },
    });
  });

  document.getElementById('sp-reasoning-model').addEventListener('change', (e) => {
    const model = e.target.value.trim() || 'gemini-4-hydrogen';
    saveSettingsPatch({ geminiReasoningModel: model });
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
    } else if (message?.type === MSG.CLEAR_FRAME_HIGHLIGHTS && fullState) {
      fullState.lastResult = null;
      renderAll();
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
