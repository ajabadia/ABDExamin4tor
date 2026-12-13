(() => {
  const ns = (globalThis.__ABDE__ = globalThis.__ABDE__ || {});
  const isTopFrame = window === window.top;
  const MAX_ACTIVE_ENGINES = 3;

  const ENGINE_META = [
    { id: 'geminiDecision', shortLabel: 'D1', fullLabel: 'Gemini Decision 1', color: '#5b8def', keyField: 'hasGeminiKey' },
    { id: 'typesafeJev', shortLabel: 'Jev', fullLabel: 'Jev TypeSafe AI', color: '#9b72cf', keyField: 'hasTypesafeKey' },
    { id: 'geminiHydrogen', shortLabel: 'H4', fullLabel: 'Gemini 4 Hydrogen', color: '#3ba99c', keyField: 'hasGeminiKey' },
    { id: 'chromeNano', shortLabel: 'Nano', fullLabel: 'Chrome Nano (Local)', color: '#7c9a6d', keyField: null },
    { id: 'ollamaLocal', shortLabel: 'Oll', fullLabel: 'Ollama (Local)', color: '#c48a5a', keyField: null },
    { id: 'lmStudio', shortLabel: 'LMS', fullLabel: 'LM Studio (Local)', color: '#8f87c8', keyField: null },
  ];

  const I18N = {
    es: {
      analyzeF8: 'Analizar (F8)',
      analyzing: 'Analizando...',
      clear: 'Limpiar',
      clearTitle: 'Limpiar resaltado (Esc)',
      pickerTitle: 'Selector Visual: señalar pregunta y opciones',
      includeShot: 'Incluir captura de pantalla',
      saveToDisk: 'Guardar preguntas en disco',
      noEngine: 'Pulsa el icono de ajustes arriba para configurar una API Key o activar un motor local gratuito.',
      readyPrompt: 'Selecciona hasta {max} motores arriba y pulsa <b>Analizar (F8)</b>.',
      failedTitle: 'No se pudo completar',
      unknownErr: 'Error desconocido',
      errorsTitle: 'Motores con error ({count})',
      inProgress: 'En curso: {names}',
      querying: 'Consultando motores: <b>{names}</b>...',
      openSettings: 'Abrir Ajustes en panel lateral',
      tabSettings: 'Ajustes',
      minimize: 'Minimizar',
      hide: 'Ocultar panel flotante',
      openWidget: 'Abrir ABDEXamin4tor',
      answerLabel: 'Respuesta',
      switchLang: 'Cambiar idioma a English',
      statusUnconfigured: 'Sin configurar / desactivado',
      statusOk: 'Correcto',
      statusWarning: 'Aviso',
      statusError: 'Error (falló prueba real)',
      maxLimitTip: 'Máximo {max} motores a la vez; desactiva uno primero',
    },
    en: {
      analyzeF8: 'Analyze (F8)',
      analyzing: 'Analyzing...',
      clear: 'Clear',
      clearTitle: 'Clear highlights (Esc)',
      pickerTitle: 'Visual Picker: select question and options',
      includeShot: 'Include screenshot',
      saveToDisk: 'Save questions to disk',
      noEngine: 'Click the settings icon above to add an API Key or enable a free local engine.',
      readyPrompt: 'Select up to {max} engines above and click <b>Analyze (F8)</b>.',
      failedTitle: 'Analysis failed',
      unknownErr: 'Unknown error',
      errorsTitle: 'Engines with errors ({count})',
      inProgress: 'Running: {names}',
      querying: 'Querying engines: <b>{names}</b>...',
      openSettings: 'Open Settings in Side Panel',
      tabSettings: 'Settings',
      minimize: 'Minimize',
      hide: 'Hide floating panel',
      openWidget: 'Open ABDEXamin4tor',
      answerLabel: 'Answer',
      switchLang: 'Switch language to Español',
      statusUnconfigured: 'Unconfigured / off',
      statusOk: 'Healthy',
      statusWarning: 'Warning',
      statusError: 'Error (failed live test)',
      maxLimitTip: 'Max {max} engines at once; disable one first',
    },
  };

  function tr(key, vars = {}) {
    const lang = publicState.settings?.language === 'en' ? 'en' : 'es';
    let str = I18N[lang][key] ?? I18N.es[key] ?? key;
    for (const [k, v] of Object.entries(vars)) {
      str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v ?? ''));
    }
    return str;
  }

  const ICON_PATHS = {
    zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    crosshair: '<circle cx="12" cy="12" r="9"/><line x1="22" y1="12" x2="18" y2="12"/><line x1="6" y1="12" x2="2" y2="12"/><line x1="12" y1="6" x2="12" y2="2"/><line x1="12" y1="22" x2="12" y2="18"/>',
    checkCircle: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
    alertTriangle: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    split: '<path d="M16 3h5v5"/><path d="M8 3H3v5"/><path d="M12 22v-8.3a4 4 0 0 0-1.172-2.872L3 3"/><path d="m15 9 6-6"/>',
    xCircle: '<circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>',
    bars: '<line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="16" y2="12"/><line x1="4" y1="17" x2="12" y2="17"/>',
    minus: '<line x1="5" y1="12" x2="19" y2="12"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  };

  function svgIcon(name, size = 14, extraClass = '') {
    const inner = ICON_PATHS[name] || ICON_PATHS.bars;
    const cls = extraClass ? `svg-icon ${extraClass}` : 'svg-icon';
    return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  }

  function flagSvg(lang) {
    if (lang === 'en') {
      return `<svg class="svg-icon" width="16" height="11" viewBox="0 0 16 11" aria-hidden="true"><rect width="16" height="11" rx="1.5" fill="#1d3c78"/><path d="M0 0L16 11M16 0L0 11" stroke="#ffffff" stroke-width="2"/><path d="M0 0L16 11M16 0L0 11" stroke="#c94040" stroke-width="1"/><path d="M8 0V11M0 5.5H16" stroke="#ffffff" stroke-width="3"/><path d="M8 0V11M0 5.5H16" stroke="#c94040" stroke-width="1.8"/></svg>`;
    }
    return `<svg class="svg-icon" width="16" height="11" viewBox="0 0 16 11" aria-hidden="true"><rect width="16" height="11" rx="1.5" fill="#c0392b"/><rect y="2.8" width="16" height="5.4" fill="#e6b83a"/></svg>`;
  }

  let publicState = {
    settings: {
      language: 'es',
      uiMode: 'both',
      floatingVisible: true,
      engines: {
        geminiDecision: true,
        typesafeJev: false,
        geminiHydrogen: false,
        chromeNano: false,
        ollamaLocal: false,
        lmStudio: false,
      },
      confidenceThreshold: 80,
      includeScreenshot: false,
      autoAnalyzeOnChange: false,
      saveToDisk: false,
    },
    hasGeminiKey: false,
    hasTypesafeKey: false,
    engineHealth: {},
    hostname: location.hostname,
    selectors: null,
    lastResult: null,
  };

  let stopObserverFn = null;
  let tempHidden = false;
  let minimized = false;
  let isAnalyzing = false;

  let hostEl = null;
  let shadow = null;

  // -------------------------------------------------------------------------
  // Message listeners (all frames handle highlights/picker)
  // -------------------------------------------------------------------------

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    (async () => {
      const type = message?.type;
      if (type === 'ABDE_APPLY_HIGHLIGHTS') {
        await ns.applyHighlights?.(message.highlightMap);
        sendResponse({ ok: true });
        return;
      }
      if (type === 'ABDE_CLEAR_FRAME_HIGHLIGHTS') {
        await ns.clearHighlights?.();
        if (isTopFrame) {
          publicState.lastResult = null;
          renderFloating();
        }
        sendResponse({ ok: true });
        return;
      }
      if (!isTopFrame) {
        sendResponse({ ok: true });
        return;
      }

      if (type === 'ABDE_ANALYSIS_RESULT') {
        isAnalyzing = false;
        publicState.lastResult = message.result;
        if (
          minimized &&
          (!message.result?.ok || (message.result?.consensus?.errors || []).length > 0)
        ) {
          minimized = false;
        }
        renderFloating();
        sendResponse({ ok: true });
        return;
      }

      if (type === 'ABDE_SETTINGS_UPDATED') {
        if (message.settings) publicState.settings = message.settings;
        if (typeof message.hasGeminiKey === 'boolean') publicState.hasGeminiKey = message.hasGeminiKey;
        if (typeof message.hasTypesafeKey === 'boolean') publicState.hasTypesafeKey = message.hasTypesafeKey;
        if (message.engineHealth) publicState.engineHealth = message.engineHealth;
        if ('selectors' in message && (!message.hostname || message.hostname === location.hostname)) {
          publicState.selectors = message.selectors;
          setupObserver();
        }
        updateFloatingVisibility();
        renderFloating();
        sendResponse({ ok: true });
        return;
      }

      if (type === 'ABDE_TOGGLE_FLOATING') {
        publicState.settings.floatingVisible = Boolean(message.visible);
        updateFloatingVisibility();
        sendResponse({ ok: true });
        return;
      }

      if (type === 'ABDE_SET_FLOATING_TEMP_HIDDEN') {
        tempHidden = Boolean(message.hidden);
        updateFloatingVisibility();
        sendResponse({ ok: true });
        return;
      }

      sendResponse({ ok: true });
    })();
    return true;
  });

  function setupObserver() {
    if (!isTopFrame) return;
    if (stopObserverFn) {
      stopObserverFn();
      stopObserverFn = null;
    }
    const containerSel = publicState.selectors?.containerSelector || '';
    stopObserverFn = ns.createQuestionObserver?.(containerSel, () => {
      chrome.runtime.sendMessage({ type: 'ABDE_SPA_QUESTION_CHANGED' }).catch(() => {});
    });
  }

  // -------------------------------------------------------------------------
  // Top-frame Shadow DOM Floating UI
  // -------------------------------------------------------------------------

  const FLOATING_CSS = `
    :host {
      all: initial;
      position: fixed;
      right: 18px;
      bottom: 18px;
      z-index: 2147483646;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #ececef;
    }
    * { box-sizing: border-box; }
    .hidden { display: none !important; }
    .svg-icon { flex-shrink: 0; vertical-align: middle; }
    @keyframes abde-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }
    .abde-spin { animation: abde-spin 0.9s linear infinite; }
    .pill {
      width: 40px;
      height: 40px;
      border-radius: 6px;
      background: #1c1c1f;
      border: 1px solid #3f3f46;
      color: #ececef;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
    }
    .pill.has-error { border-color: #d45b5b; color: #eab0b0; }
    .card {
      width: 336px;
      max-height: 78vh;
      display: flex;
      flex-direction: column;
      background: #141416;
      border: 1px solid #2e2e33;
      border-radius: 6px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
      overflow: hidden;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 10px;
      background: #1c1c1f;
      border-bottom: 1px solid #2e2e33;
      cursor: move;
      user-select: none;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 12.5px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .brand-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #3ca374;
    }
    .hdr-actions { display: flex; align-items: center; gap: 2px; }
    .icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: transparent;
      border: none;
      color: #8e8e98;
      cursor: pointer;
      border-radius: 4px;
      padding: 4px 5px;
    }
    .icon-btn:hover { background: #242429; color: #ececef; }
    .health-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 6px 10px;
      background: #18181b;
      border-bottom: 1px solid #2e2e33;
    }
    .health-list {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px;
    }
    .health-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 10px;
      font-weight: 600;
      padding: 2px 5px;
      border-radius: 3px;
      background: #141416;
      border: 1px solid #2e2e33;
      color: #8e8e98;
    }
    .health-pill.ok { color: #a7dfc3; border-color: rgba(60, 163, 116, 0.45); }
    .health-pill.warn { color: #e8c486; border-color: rgba(201, 144, 56, 0.45); }
    .health-pill.err { color: #eab0b0; border-color: rgba(212, 91, 91, 0.45); }
    .h-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #71717a;
    }
    .health-pill.ok .h-dot { background: #3ca374; }
    .health-pill.warn .h-dot { background: #c99038; }
    .health-pill.err .h-dot { background: #d45b5b; }
    .lang-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #242429;
      border: 1px solid #3f3f46;
      color: #ececef;
      border-radius: 4px;
      padding: 2px 6px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 10px;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
    }
    .lang-btn:hover { background: #2c2c33; }
    .body {
      padding: 10px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .actions-row {
      display: flex;
      gap: 6px;
    }
    .btn-primary {
      flex: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      background: #ececef;
      color: #111113;
      border: none;
      border-radius: 4px;
      padding: 7px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-primary:hover:not(:disabled) { background: #ffffff; }
    .btn-primary:disabled { opacity: 0.6; cursor: wait; }
    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      background: #242429;
      color: #ececef;
      border: 1px solid #3f3f46;
      border-radius: 4px;
      padding: 7px 9px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-secondary:hover { background: #2c2c33; }
    .quota-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      background: #1c1c1f;
      border: 1px solid #2e2e33;
      border-radius: 4px;
      padding: 5px 7px;
    }
    .engine-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    .engine-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #141416;
      border: 1px solid #2e2e33;
      color: #8e8e98;
      border-radius: 4px;
      padding: 3px 6px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .engine-chip.active { color: #ececef; }
    .engine-chip.missing { opacity: 0.5; }
    .engine-chip:disabled { opacity: 0.4; cursor: not-allowed; }
    .engine-chip.blocked { text-decoration: line-through; }
    .engine-dot { width: 6px; height: 6px; border-radius: 50%; }
    .quota-count {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-variant-numeric: tabular-nums;
      font-size: 10.5px;
      color: #8e8e98;
      font-weight: 600;
      white-space: nowrap;
    }
    .toggle-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      color: #c8c8d0;
      gap: 8px;
    }
    .status-banner {
      border-radius: 6px;
      padding: 8px 10px;
      font-size: 12px;
      line-height: 1.35;
      border: 1px solid transparent;
    }
    .status-high { background: rgba(60, 163, 116, 0.11); border-color: rgba(60, 163, 116, 0.42); color: #a7dfc3; }
    .status-weak { background: rgba(201, 144, 56, 0.11); border-color: rgba(201, 144, 56, 0.42); color: #e8c486; }
    .status-disagree { background: rgba(212, 91, 91, 0.11); border-color: rgba(212, 91, 91, 0.42); color: #eab0b0; }
    .status-title {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      margin-bottom: 2px;
    }
    .engine-errors-box {
      background: rgba(212, 91, 91, 0.1);
      border: 1px solid rgba(212, 91, 91, 0.45);
      border-radius: 6px;
      padding: 8px 10px;
      color: #f0baba;
      font-size: 11px;
      line-height: 1.35;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .engine-errors-title {
      display: flex;
      align-items: center;
      gap: 5px;
      font-weight: 700;
      color: #f4caca;
    }
    .engine-error-item { word-break: break-word; }
    .quick-answer-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 10px;
      border-radius: 6px;
      background: rgba(60, 163, 116, 0.16);
      border: 1px solid rgba(60, 163, 116, 0.55);
      color: #d6f5e3;
    }
    .quick-answer-box span {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    .quick-answer-box strong {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 19px;
      line-height: 1;
      color: #ffffff;
    }
    .opt-list { display: flex; flex-direction: column; gap: 7px; }
    .opt-card {
      background: #1c1c1f;
      border: 1px solid #2e2e33;
      border-radius: 6px;
      padding: 8px 9px;
    }
    .opt-card.winner {
      border-color: rgba(60, 163, 116, 0.65);
      background: rgba(60, 163, 116, 0.08);
    }
    .opt-text {
      font-size: 12px;
      color: #ececef;
      margin-bottom: 6px;
      line-height: 1.3;
      word-break: break-word;
    }
    .bars { display: flex; flex-direction: column; gap: 4px; }
    .bar-row {
      display: grid;
      grid-template-columns: 64px 1fr 36px;
      align-items: center;
      gap: 6px;
      font-size: 10.5px;
      color: #c8c8d0;
    }
    .bar-row > span:last-child {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-variant-numeric: tabular-nums;
    }
    .bar-track {
      height: 5px;
      background: #141416;
      border-radius: 2px;
      overflow: hidden;
    }
    .bar-fill { height: 100%; border-radius: 2px; transition: width 0.2s ease; }
    .reasoning-box {
      background: rgba(59, 169, 156, 0.09);
      border: 1px solid rgba(59, 169, 156, 0.35);
      border-radius: 6px;
      padding: 8px 10px;
      font-size: 11.5px;
      color: #bde6e1;
      line-height: 1.35;
    }
    .diag-row {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      font-size: 10.5px;
      color: #8e8e98;
    }
    .diag-chip {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-variant-numeric: tabular-nums;
      padding: 2px 6px;
      border-radius: 4px;
      background: #1c1c1f;
      border: 1px solid #2e2e33;
    }
    .diag-chip.err { border-color: rgba(212, 91, 91, 0.5); color: #eab0b0; }
    .note {
      font-size: 11px;
      color: #8e8e98;
      line-height: 1.35;
      background: #1c1c1f;
      border: 1px solid #2e2e33;
      padding: 7px 9px;
      border-radius: 4px;
    }
  `;

  function createShadowRoot() {
    if (hostEl) return;
    hostEl = document.createElement('div');
    hostEl.id = 'abde-floating-root';
    shadow = hostEl.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = FLOATING_CSS;
    shadow.appendChild(style);

    const container = document.createElement('div');
    container.id = 'abde-container';
    shadow.appendChild(container);

    document.documentElement.appendChild(hostEl);
    makeDraggable();
    updateFloatingVisibility();
    renderFloating();
  }

  function makeDraggable() {
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    shadow.addEventListener('mousedown', (e) => {
      const header = e.target.closest('.header');
      if (!header || e.target.closest('button')) return;
      dragging = true;
      const rect = hostEl.getBoundingClientRect();
      startX = e.clientX;
      startY = e.clientY;
      origLeft = rect.left;
      origTop = rect.top;
      hostEl.style.right = 'auto';
      hostEl.style.bottom = 'auto';
      hostEl.style.left = `${origLeft}px`;
      hostEl.style.top = `${origTop}px`;
      e.preventDefault();
    });

    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const maxX = Math.max(8, window.innerWidth - hostEl.offsetWidth - 8);
      const maxY = Math.max(8, window.innerHeight - hostEl.offsetHeight - 8);
      const nextX = Math.max(8, Math.min(maxX, origLeft + dx));
      const nextY = Math.max(8, Math.min(maxY, origTop + dy));
      hostEl.style.left = `${nextX}px`;
      hostEl.style.top = `${nextY}px`;
    });

    window.addEventListener('mouseup', () => {
      dragging = false;
    });
  }

  function shouldShowFloating() {
    if (!isTopFrame) return false;
    if (tempHidden) return false;
    const mode = publicState.settings?.uiMode || 'both';
    if (mode === 'sidepanel') return false;
    return publicState.settings?.floatingVisible !== false;
  }

  function updateFloatingVisibility() {
    if (!hostEl) return;
    hostEl.style.display = shouldShowFloating() ? 'block' : 'none';
  }

  function savePartialSettings(patch) {
    publicState.settings = {
      ...publicState.settings,
      ...patch,
      engines: {
        ...publicState.settings.engines,
        ...(patch.engines || {}),
      },
    };
    chrome.runtime.sendMessage({ type: 'ABDE_SAVE_SETTINGS', settings: publicState.settings }).catch(() => {});
    updateFloatingVisibility();
    renderFloating();
  }

  function hasGreenEngine() {
    return ENGINE_META.some((m) => {
      const hasKey = m.keyField ? Boolean(publicState[m.keyField]) : true;
      const health = publicState.engineHealth?.[m.id];
      const enabled = Boolean(publicState.settings?.engines?.[m.id]);
      return hasKey && enabled && health?.ok !== false && !health?.warning;
    });
  }

  async function triggerAnalyze() {
    if (!hasGreenEngine()) {
      chrome.runtime.sendMessage({ type: 'ABDE_OPEN_SIDEPANEL_SETTINGS' }).catch(() => {});
      return;
    }
    if (isAnalyzing) return;
    isAnalyzing = true;
    publicState.lastResult = null;
    renderFloating();
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'ABDE_ANALYZE_TAB',
        includeScreenshot: Boolean(publicState.settings?.includeScreenshot),
      });
      if (res) {
        publicState.lastResult = res;
      }
    } catch (err) {
      publicState.lastResult = {
        ok: false,
        error: err?.message || tr('unknownErr'),
      };
    } finally {
      isAnalyzing = false;
      renderFloating();
    }
  }

  async function triggerClear() {
    publicState.lastResult = null;
    await ns.clearHighlights?.();
    chrome.runtime.sendMessage({ type: 'ABDE_CLEAR_HIGHLIGHTS' }).catch(() => {});
    renderFloating();
  }

  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function statusMeta(consensus) {
    const st = consensus?.status;
    if (st === 'consensus_high' || st === 'single_high') {
      return { cls: 'status-high', icon: svgIcon('checkCircle', 14) };
    }
    if (st === 'consensus_weak' || st === 'single_weak') {
      return { cls: 'status-weak', icon: svgIcon('alertTriangle', 14) };
    }
    if (st === 'disagreement') {
      return { cls: 'status-disagree', icon: svgIcon('split', 14) };
    }
    return { cls: 'status-disagree', icon: svgIcon('xCircle', 14) };
  }

  function renderHealthStrip() {
    const lang = publicState.settings?.language === 'en' ? 'en' : 'es';
    const pills = ENGINE_META.map((m) => {
      const hasKey = m.keyField ? Boolean(publicState[m.keyField]) : true;
      const health = publicState.engineHealth?.[m.id];
      const enabled = Boolean(publicState.settings?.engines?.[m.id]);

      let stateCls = '';
      let stateTitle = tr('statusUnconfigured');

      if (health?.ok === false) {
        stateCls = 'err';
        stateTitle = `${tr('statusError')}: ${health.error || ''}`;
      } else if (health?.warning) {
        stateCls = 'warn';
        stateTitle = tr('statusWarning');
      } else if (enabled && hasKey) {
        stateCls = 'ok';
        stateTitle = tr('statusOk');
      } else if (m.keyField && !hasKey) {
        stateCls = '';
        stateTitle = tr('statusUnconfigured');
      }

      return `<span class="health-pill ${stateCls}" title="${escapeHtml(`${m.fullLabel} — ${stateTitle}`)}"><span class="h-dot"></span>${escapeHtml(m.shortLabel)}</span>`;
    }).join('');

    return `
      <div class="health-bar">
        <div class="health-list">${pills}</div>
        <button type="button" class="lang-btn" id="abde-lang-btn" title="${escapeHtml(tr('switchLang'))}">
          ${flagSvg(lang)}<span>${lang.toUpperCase()}</span>
        </button>
      </div>
    `;
  }

  function renderAnalysisBody() {
    const res = publicState.lastResult;
    const includeShot = Boolean(publicState.settings?.includeScreenshot);
    const hasAnyEngine =
      publicState.hasGeminiKey ||
      publicState.hasTypesafeKey ||
      ['chromeNano', 'ollamaLocal', 'lmStudio'].some((id) => publicState.settings?.engines?.[id]);

    const enabledCount = ENGINE_META.filter(
      (m) => Boolean(publicState.settings?.engines?.[m.id]) && publicState.engineHealth?.[m.id]?.ok !== false
    ).length;

    let readyCount = 0;
    const chipsHtml = ENGINE_META.map((m) => {
      const hasKey = m.keyField ? Boolean(publicState[m.keyField]) : true;
      const health = publicState.engineHealth?.[m.id];
      const blocked = health?.ok === false;
      const enabled = Boolean(publicState.settings?.engines?.[m.id]) && !blocked;
      const atLimit = !enabled && enabledCount >= MAX_ACTIVE_ENGINES;
      const active = hasKey && enabled;
      if (active) readyCount++;
      const style = active ? `border-color:${m.color};background:${m.color}22;` : '';
      const title = blocked
        ? `${tr('statusError')}: ${health.error || 'error'}`
        : atLimit
          ? tr('maxLimitTip', { max: MAX_ACTIVE_ENGINES })
          : m.fullLabel;
      return `<button type="button" class="engine-chip ${active ? 'active' : ''} ${!hasKey || blocked ? 'missing' : ''} ${blocked ? 'blocked' : ''}" data-toggle-engine="${m.id}" ${blocked || atLimit ? 'disabled' : ''} style="${style}" title="${escapeHtml(title)}">${`<span class="engine-dot" style="background:${active ? m.color : '#475569'}"></span>`}${escapeHtml(m.shortLabel)}</button>`;
    }).join('');

    let resultHtml = '';
    if (!hasAnyEngine) {
      resultHtml = `<div class="note">${tr('noEngine')}</div>`;
    } else if (!res) {
      resultHtml = `<div class="note">${tr('readyPrompt', { max: MAX_ACTIVE_ENGINES })}</div>`;
    } else if (!res.ok) {
      const errMsg =
        res.error ||
        res.consensus?.errors?.map((e) => `${e.label}: ${e.error}`).join(' | ') ||
        tr('unknownErr');
      resultHtml = `<div class="status-banner status-disagree"><div class="status-title">${svgIcon('xCircle', 14)}<span>${escapeHtml(tr('failedTitle'))}</span></div><div>${escapeHtml(errMsg)}</div></div>`;
    } else {
      const c = res.consensus;
      const meta = statusMeta(c);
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
            <div class="opt-card ${opt.isWinner ? 'winner' : ''}">
              <div class="opt-text">${escapeHtml(opt.text)}</div>
              <div class="bars">${barsHtml}</div>
            </div>
          `;
        })
        .join('');

      const reasoningHtml = (c.reasonings || [])
        .map(
          (r) => `
          <div class="reasoning-box">
            <strong>${escapeHtml(r.label)}:</strong> ${escapeHtml(r.text)}
          </div>
        `
        )
        .join('');

      const diagHtml = (c.diagnostics || [])
        .map((d) => {
          const ms = d.latencyMs != null ? `${d.latencyMs}ms` : '';
          return `<span class="diag-chip ${d.ok ? '' : 'err'}" title="${escapeHtml(d.error || '')}">${escapeHtml(d.shortLabel)} ${d.ok ? ms : 'Error'}</span>`;
        })
        .join('');

      const errorsHtml = (c.errors || []).length
        ? `
          <div class="engine-errors-box">
            <div class="engine-errors-title">${svgIcon('alertTriangle', 13)}<span>${escapeHtml(tr('errorsTitle', { count: c.errors.length }))}</span></div>
            ${(c.errors || [])
              .map(
                (e) =>
                  `<div class="engine-error-item"><strong>${escapeHtml(e.label)}:</strong> ${escapeHtml(e.error)}</div>`
              )
              .join('')}
          </div>
        `
        : '';

      const pendingNames = (res.pendingEngines || []).map(
        (id) => ENGINE_META.find((m) => m.id === id)?.shortLabel || id
      );
      const pendingChip = pendingNames.length
        ? `<span class="diag-chip">${svgIcon('refresh', 11, 'abde-spin')} ${escapeHtml(tr('inProgress', { names: pendingNames.join(', ') }))}</span>`
        : '';

      if (pendingNames.length > 0 && c.status === 'error') {
        resultHtml = `<div class="note">${svgIcon('refresh', 13, 'abde-spin')} ${tr('querying', { names: escapeHtml(pendingNames.join(', ')) })}</div>`;
      } else {
        const quickNums = [];
        (c.optionBreakdown || []).forEach((opt, idx) => {
          if (opt?.isWinner) quickNums.push(String(idx + 1));
        });
        const quickAns = quickNums.join(', ');
        const quickAnsHtml = quickAns
          ? `<div class="quick-answer-box"><span>${escapeHtml(tr('answerLabel'))}</span><strong>${escapeHtml(quickAns)}</strong></div>`
          : '';

        resultHtml = `
          <div class="status-banner ${meta.cls}">
            <div class="status-title">${meta.icon}<span>${escapeHtml(c.badgeText)}</span></div>
            <div>${escapeHtml(c.summaryText)}</div>
          </div>
          ${quickAnsHtml}
          ${errorsHtml}
          ${res.screenshotWarning ? `<div class="note">${escapeHtml(res.screenshotWarning)}</div>` : ''}
          <div class="opt-list">${optionsHtml}</div>
          ${reasoningHtml}
          <div class="diag-row">${diagHtml}${pendingChip}</div>
        `;
      }
    }

    const noGreenEngine = !hasGreenEngine();
    const saveToDisk = Boolean(publicState.settings?.saveToDisk);

    return `
      <div class="actions-row">
        <button class="btn-primary" id="abde-analyze-btn" ${isAnalyzing ? 'disabled' : ''}>
          ${
            isAnalyzing
              ? `${svgIcon('refresh', 14, 'abde-spin')}<span>${escapeHtml(tr('analyzing'))}</span>`
              : noGreenEngine
                ? `${svgIcon('settings', 14)}<span>${escapeHtml(tr('tabSettings'))}</span>`
                : `${svgIcon('zap', 14)}<span>${escapeHtml(tr('analyzeF8'))}</span>`
          }
        </button>
        <button class="btn-secondary" id="abde-analysis-picker-btn" title="${escapeHtml(tr('pickerTitle'))}">${svgIcon('crosshair', 13)}</button>
        <button class="btn-secondary" id="abde-clear-btn" title="${escapeHtml(tr('clearTitle'))}">${svgIcon('trash', 13)}<span>${escapeHtml(tr('clear'))}</span></button>
      </div>
      <div class="quota-strip">
        <div class="engine-chips">${chipsHtml}</div>
        <span class="quota-count">${readyCount}/${MAX_ACTIVE_ENGINES}</span>
      </div>
      <label class="toggle-row">
        <span>${escapeHtml(tr('includeShot'))}</span>
        <input type="checkbox" id="abde-shot-toggle" ${includeShot ? 'checked' : ''} />
      </label>
      <label class="toggle-row">
        <span>${escapeHtml(tr('saveToDisk'))}</span>
        <input type="checkbox" id="abde-save-disk-toggle" ${saveToDisk ? 'checked' : ''} />
      </label>
      ${resultHtml}
    `;
  }

  function renderFloating() {
    if (!shadow) return;
    const container = shadow.getElementById('abde-container');
    if (!container) return;

    const hasErr = Boolean(
      publicState.lastResult &&
        (!publicState.lastResult.ok || (publicState.lastResult.consensus?.errors || []).length > 0)
    );

    if (minimized) {
      container.innerHTML = `<button class="pill ${hasErr ? 'has-error' : ''}" id="abde-restore-btn" title="${escapeHtml(tr('openWidget'))}">${svgIcon('bars', 18)}</button>`;
      shadow.getElementById('abde-restore-btn')?.addEventListener('click', () => {
        minimized = false;
        renderFloating();
      });
      return;
    }

    container.innerHTML = `
      <div class="card">
        <div class="header">
          <div class="brand">
            <span class="brand-dot"></span>
            <span>ABDEXamin4tor</span>
          </div>
          <div class="hdr-actions">
            <button class="icon-btn" id="abde-open-settings-btn" title="${escapeHtml(tr('openSettings'))}">${svgIcon('settings', 14)}</button>
            <button class="icon-btn" id="abde-min-btn" title="${escapeHtml(tr('minimize'))}">${svgIcon('minus', 14)}</button>
            <button class="icon-btn" id="abde-hide-btn" title="${escapeHtml(tr('hide'))}">${svgIcon('x', 14)}</button>
          </div>
        </div>
        ${renderHealthStrip()}
        <div class="body">
          ${renderAnalysisBody()}
        </div>
      </div>
    `;

    bindFloatingEvents();
  }

  function bindFloatingEvents() {
    shadow.getElementById('abde-open-settings-btn')?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'ABDE_OPEN_SIDEPANEL_SETTINGS' }).catch(() => {});
    });
    shadow.getElementById('abde-min-btn')?.addEventListener('click', () => {
      minimized = true;
      renderFloating();
    });
    shadow.getElementById('abde-hide-btn')?.addEventListener('click', () => {
      savePartialSettings({ floatingVisible: false });
    });
    shadow.getElementById('abde-lang-btn')?.addEventListener('click', () => {
      const nextLang = publicState.settings?.language === 'en' ? 'es' : 'en';
      savePartialSettings({ language: nextLang });
    });
    shadow.getElementById('abde-analyze-btn')?.addEventListener('click', triggerAnalyze);
    shadow.getElementById('abde-analysis-picker-btn')?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'ABDE_START_PICKER' }).catch(() => {});
    });
    shadow.getElementById('abde-clear-btn')?.addEventListener('click', triggerClear);
    shadow.querySelectorAll('[data-toggle-engine]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.toggleEngine;
        savePartialSettings({
          engines: { [id]: !publicState.settings?.engines?.[id] },
        });
      });
    });
    shadow.getElementById('abde-shot-toggle')?.addEventListener('change', (e) => {
      savePartialSettings({ includeScreenshot: e.target.checked });
    });
    shadow.getElementById('abde-save-disk-toggle')?.addEventListener('change', (e) => {
      savePartialSettings({ saveToDisk: e.target.checked });
    });
  }

  // -------------------------------------------------------------------------
  // Keyboard shortcuts & initialization (top frame)
  // -------------------------------------------------------------------------

  if (isTopFrame) {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'F8') {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (['input', 'textarea'].includes(tag) && !['radio', 'checkbox'].includes(document.activeElement?.type)) {
          return;
        }
        e.preventDefault();
        triggerAnalyze();
      } else if (e.key === 'Escape' && !ns.isPickerActive?.()) {
        triggerClear();
      }
    });

    (async () => {
      try {
        const state = await chrome.runtime.sendMessage({ type: 'ABDE_GET_PUBLIC_STATE' });
        if (state) {
          publicState = { ...publicState, ...state };
        }
      } catch {
        // Extension context might be reloading
      }
      createShadowRoot();
      setupObserver();
    })();
  }
})();
