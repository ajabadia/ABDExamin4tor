(() => {
  const ns = (globalThis.__ABDE__ = globalThis.__ABDE__ || {});
  const isTopFrame = window === window.top;

  const ENGINE_META = [
    { id: 'geminiDecision', shortLabel: 'D1', fullLabel: 'Gemini Decision 1', color: '#5b8def', keyField: 'hasGeminiKey' },
    { id: 'typesafeJev', shortLabel: 'Jev', fullLabel: 'Jev TypeSafe AI', color: '#9b72cf', keyField: 'hasTypesafeKey' },
    { id: 'geminiHydrogen', shortLabel: 'H4', fullLabel: 'Gemini 4 Hydrogen', color: '#3ba99c', keyField: 'hasGeminiKey' },
  ];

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
  };

  function svgIcon(name, size = 14) {
    const inner = ICON_PATHS[name] || ICON_PATHS.bars;
    return `<svg class="svg-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  }

  let publicState = {
    settings: {
      uiMode: 'both',
      floatingVisible: true,
      engines: { geminiDecision: true, typesafeJev: false, geminiHydrogen: false },
      geminiReasoningModel: 'gemini-4-hydrogen',
      confidenceThreshold: 80,
      includeScreenshot: false,
      autoAnalyzeOnChange: false,
    },
    hasGeminiKey: false,
    hasTypesafeKey: false,
    hostname: location.hostname,
    selectors: null,
    lastResult: null,
  };

  let stopObserverFn = null;
  let tempHidden = false;
  let minimized = false;
  let activeTab = 'analysis'; // 'analysis' | 'settings'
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
        renderFloating();
        sendResponse({ ok: true });
        return;
      }

      if (type === 'ABDE_SETTINGS_UPDATED') {
        if (message.settings) publicState.settings = message.settings;
        if (typeof message.hasGeminiKey === 'boolean') publicState.hasGeminiKey = message.hasGeminiKey;
        if (typeof message.hasTypesafeKey === 'boolean') publicState.hasTypesafeKey = message.hasTypesafeKey;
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
    .card {
      width: 332px;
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
      padding: 9px 11px;
      background: #1c1c1f;
      border-bottom: 1px solid #2e2e33;
      cursor: move;
      user-select: none;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .brand-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #3ca374;
    }
    .hdr-actions { display: flex; align-items: center; gap: 3px; }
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
    .tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      background: #1c1c1f;
      border-bottom: 1px solid #2e2e33;
    }
    .tab-btn {
      background: transparent;
      border: none;
      color: #8e8e98;
      font-size: 12px;
      font-weight: 600;
      padding: 8px;
      cursor: pointer;
      border-bottom: 2px solid transparent;
    }
    .tab-btn.active {
      color: #ececef;
      border-bottom-color: #ececef;
      background: #242429;
    }
    .body {
      padding: 11px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .actions-row {
      display: flex;
      gap: 7px;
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
      padding: 7px 10px;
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
    .field-group { display: flex; flex-direction: column; gap: 5px; }
    .field-label { font-size: 11px; font-weight: 600; color: #8e8e98; }
    select, input[type="range"] {
      width: 100%;
      accent-color: #8e8e98;
    }
    select {
      background: #1c1c1f;
      color: #ececef;
      border: 1px solid #2e2e33;
      border-radius: 4px;
      padding: 6px 8px;
      font-size: 12px;
    }
    .note {
      font-size: 11px;
      color: #8e8e98;
      line-height: 1.35;
      background: #1c1c1f;
      border: 1px solid #2e2e33;
      padding: 7px 9px;
      border-radius: 4px;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      color: #c8c8d0;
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

  async function triggerAnalyze() {
    if (isAnalyzing) return;
    isAnalyzing = true;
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
        error: err?.message || 'Error al analizar la pestaña.',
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

  function renderAnalysisBody() {
    const res = publicState.lastResult;
    const includeShot = Boolean(publicState.settings?.includeScreenshot);
    const hasAnyKey = publicState.hasGeminiKey || publicState.hasTypesafeKey;

    let readyCount = 0;
    const chipsHtml = ENGINE_META.map((m) => {
      const hasKey = Boolean(publicState[m.keyField]);
      const enabled = Boolean(publicState.settings?.engines?.[m.id]);
      const active = hasKey && enabled;
      if (active) readyCount++;
      const style = active ? `border-color:${m.color};background:${m.color}22;` : '';
      return `<button type="button" class="engine-chip ${active ? 'active' : ''} ${hasKey ? '' : 'missing'}" data-toggle-engine="${m.id}" style="${style}" title="${escapeHtml(m.fullLabel)}">${`<span class="engine-dot" style="background:${active ? m.color : '#475569'}"></span>`}${escapeHtml(m.shortLabel)}</button>`;
    }).join('');

    let resultHtml = '';
    if (!hasAnyKey) {
      resultHtml = `<div class="note">Configura tu API Key en el popup de la extensión o en el Side Panel para empezar a analizar.</div>`;
    } else if (!res) {
      resultHtml = `<div class="note">Selecciona los motores arriba y pulsa <b>Analizar (F8)</b> para evaluar la pregunta visible.</div>`;
    } else if (!res.ok) {
      const errMsg =
        res.error ||
        res.consensus?.errors?.map((e) => `${e.label}: ${e.error}`).join(' | ') ||
        'Error desconocido';
      resultHtml = `<div class="status-banner status-disagree"><div class="status-title">${svgIcon('xCircle', 14)}<span>No se pudo completar</span></div><div>${escapeHtml(errMsg)}</div></div>`;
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
            <div class="engine-errors-title">${svgIcon('alertTriangle', 13)}<span>Motores con error (${c.errors.length})</span></div>
            ${(c.errors || [])
              .map(
                (e) =>
                  `<div class="engine-error-item"><strong>${escapeHtml(e.label)}:</strong> ${escapeHtml(e.error)}</div>`
              )
              .join('')}
          </div>
        `
        : '';

      resultHtml = `
        <div class="status-banner ${meta.cls}">
          <div class="status-title">${meta.icon}<span>${escapeHtml(c.badgeText)}</span></div>
          <div>${escapeHtml(c.summaryText)}</div>
        </div>
        ${errorsHtml}
        ${res.screenshotWarning ? `<div class="note">${escapeHtml(res.screenshotWarning)}</div>` : ''}
        <div class="opt-list">${optionsHtml}</div>
        ${reasoningHtml}
        <div class="diag-row">${diagHtml}</div>
      `;
    }

    return `
      <div class="actions-row">
        <button class="btn-primary" id="abde-analyze-btn" ${isAnalyzing ? 'disabled' : ''}>
          ${isAnalyzing ? `${svgIcon('refresh', 14)}<span>Analizando...</span>` : `${svgIcon('zap', 14)}<span>Analizar (F8)</span>`}
        </button>
        <button class="btn-secondary" id="abde-clear-btn" title="Limpiar resaltado (Esc)">${svgIcon('trash', 13)}<span>Limpiar</span></button>
      </div>
      <div class="quota-strip">
        <div class="engine-chips">${chipsHtml}</div>
        <span class="quota-count">${readyCount} ${readyCount === 1 ? 'pet.' : 'pet.'}/análisis</span>
      </div>
      <label class="toggle-row">
        <span>Incluir captura de pantalla</span>
        <input type="checkbox" id="abde-shot-toggle" ${includeShot ? 'checked' : ''} />
      </label>
      ${resultHtml}
    `;
  }

  function renderSettingsBody() {
    const s = publicState.settings;
    const sel = publicState.selectors;
    const modelId = s.geminiReasoningModel || 'gemini-4-hydrogen';
    return `
      <div class="field-group">
        <span class="field-label">Modo de interfaz</span>
        <select id="abde-ui-mode">
          <option value="both" ${s.uiMode === 'both' ? 'selected' : ''}>Ambos (Flotante + Side Panel)</option>
          <option value="floating" ${s.uiMode === 'floating' ? 'selected' : ''}>Solo panel flotante</option>
          <option value="sidepanel" ${s.uiMode === 'sidepanel' ? 'selected' : ''}>Solo Side Panel</option>
        </select>
      </div>
      <div class="field-group">
        <span class="field-label">Motores activos</span>
        <label class="toggle-row">
          <span>Gemini Decision 1 ${publicState.hasGeminiKey ? '' : '(sin key)'}</span>
          <input type="checkbox" data-engine="geminiDecision" ${s.engines?.geminiDecision ? 'checked' : ''} />
        </label>
        <label class="toggle-row">
          <span>Jev TypeSafe AI ${publicState.hasTypesafeKey ? '' : '(sin key)'}</span>
          <input type="checkbox" data-engine="typesafeJev" ${s.engines?.typesafeJev ? 'checked' : ''} />
        </label>
        <label class="toggle-row">
          <span>Gemini 4 Hydrogen ${publicState.hasGeminiKey ? '' : '(sin key)'}</span>
          <input type="checkbox" data-engine="geminiHydrogen" ${s.engines?.geminiHydrogen ? 'checked' : ''} />
        </label>
        <div class="note">Modelo razonamiento: <code>${escapeHtml(modelId)}</code> (editable en Side Panel → Ajustes).</div>
      </div>
      <div class="field-group">
        <span class="field-label">Umbral de confianza: <b id="abde-thresh-val">${s.confidenceThreshold}%</b></span>
        <input type="range" id="abde-thresh-range" min="50" max="99" value="${s.confidenceThreshold}" />
      </div>
      <label class="toggle-row">
        <span>Re-analizar al cambiar pregunta (SPA)</span>
        <input type="checkbox" id="abde-spa-toggle" ${s.autoAnalyzeOnChange ? 'checked' : ''} />
      </label>
      ${s.autoAnalyzeOnChange ? '<div class="note">Aviso de cuota: el re-análisis SPA lanza peticiones en cada cambio de pregunta.</div>' : ''}
      <div class="field-group">
        <span class="field-label">Selector visual (${escapeHtml(location.hostname)})</span>
        <div class="actions-row">
          <button class="btn-secondary" id="abde-picker-btn" style="flex:1;">${svgIcon('crosshair', 13)}<span>Selector Visual</span></button>
          <button class="btn-secondary" id="abde-reset-sel-btn">Reset</button>
        </div>
        <div class="note">${
          sel?.optionSelector
            ? `Guardado: <code>${escapeHtml(sel.optionSelector)}</code>`
            : 'Sin selectores manuales (usando detección automática).'
        }</div>
      </div>
      <div class="note">Por seguridad, las API Keys se editan únicamente en el Popup o Side Panel de la extensión.</div>
    `;
  }

  function renderFloating() {
    if (!shadow) return;
    const container = shadow.getElementById('abde-container');
    if (!container) return;

    if (minimized) {
      container.innerHTML = `<button class="pill" id="abde-restore-btn" title="Abrir ABDEXamin4tor">${svgIcon('bars', 20)}</button>`;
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
            <button class="icon-btn" id="abde-min-btn" title="Minimizar">${svgIcon('minus', 14)}</button>
            <button class="icon-btn" id="abde-hide-btn" title="Ocultar panel flotante">${svgIcon('x', 14)}</button>
          </div>
        </div>
        <div class="tabs">
          <button class="tab-btn ${activeTab === 'analysis' ? 'active' : ''}" data-tab="analysis">Análisis</button>
          <button class="tab-btn ${activeTab === 'settings' ? 'active' : ''}" data-tab="settings">Ajustes</button>
        </div>
        <div class="body">
          ${activeTab === 'analysis' ? renderAnalysisBody() : renderSettingsBody()}
        </div>
      </div>
    `;

    bindFloatingEvents();
  }

  function bindFloatingEvents() {
    shadow.getElementById('abde-min-btn')?.addEventListener('click', () => {
      minimized = true;
      renderFloating();
    });
    shadow.getElementById('abde-hide-btn')?.addEventListener('click', () => {
      savePartialSettings({ floatingVisible: false });
    });
    shadow.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        renderFloating();
      });
    });

    if (activeTab === 'analysis') {
      shadow.getElementById('abde-analyze-btn')?.addEventListener('click', triggerAnalyze);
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
    } else {
      shadow.getElementById('abde-ui-mode')?.addEventListener('change', (e) => {
        savePartialSettings({ uiMode: e.target.value });
      });
      shadow.querySelectorAll('input[data-engine]').forEach((chk) => {
        chk.addEventListener('change', (e) => {
          savePartialSettings({ engines: { [chk.dataset.engine]: e.target.checked } });
        });
      });
      const range = shadow.getElementById('abde-thresh-range');
      range?.addEventListener('input', (e) => {
        const valEl = shadow.getElementById('abde-thresh-val');
        if (valEl) valEl.textContent = `${e.target.value}%`;
      });
      range?.addEventListener('change', (e) => {
        savePartialSettings({ confidenceThreshold: Number(e.target.value) });
      });
      shadow.getElementById('abde-spa-toggle')?.addEventListener('change', (e) => {
        savePartialSettings({ autoAnalyzeOnChange: e.target.checked });
      });
      shadow.getElementById('abde-picker-btn')?.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'ABDE_START_PICKER' }).catch(() => {});
      });
      shadow.getElementById('abde-reset-sel-btn')?.addEventListener('click', () => {
        chrome.runtime
          .sendMessage({ type: 'ABDE_RESET_SELECTORS', hostname: location.hostname })
          .catch(() => {});
      });
    }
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
