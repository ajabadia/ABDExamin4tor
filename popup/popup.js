import { ENGINES, ENGINE_ORDER, MSG, SIDEPANEL_TAB_KEY } from '../shared/constants.js';
import { flagSvg, svgIcon } from '../shared/icons.js';
import { normalizeLang, t } from '../shared/i18n.js';
import {
  escapeHtml,
  formatQuickAnswer,
  hasEngineCredential,
  renderAnalyzeToolbar,
} from '../shared/ui-components.js';

let currentState = null;
let isAnalyzing = false;

function getLang(state = currentState) {
  return normalizeLang(state?.settings?.language);
}

async function openSidePanelSettings() {
  const setTabPromise = chrome.storage.local.set({ [SIDEPANEL_TAB_KEY]: 'settings' });
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.windowId != null) {
    await chrome.sidePanel.open({ windowId: tab.windowId });
  }
  await setTabPromise;
  await chrome.runtime.sendMessage({ type: MSG.SWITCH_SIDEPANEL_TAB, tab: 'settings' }).catch(() => {});
  window.close();
}

async function triggerAnalyze() {
  if (isAnalyzing) return;
  isAnalyzing = true;
  if (currentState) {
    currentState.lastResult = null;
    renderNotice(currentState);
  }
  applyTranslations(getLang());
  try {
    const result = await chrome.runtime.sendMessage({ type: MSG.ANALYZE_TAB });
    if (currentState && result) {
      currentState.lastResult = result;
      renderNotice(currentState);
    }
  } finally {
    isAnalyzing = false;
    applyTranslations(getLang());
  }
}

async function triggerPicker() {
  await chrome.runtime.sendMessage({ type: MSG.START_PICKER }).catch(() => {});
  window.close();
}

async function triggerClear() {
  await chrome.runtime.sendMessage({ type: MSG.CLEAR_HIGHLIGHTS }).catch(() => {});
  if (currentState) {
    currentState.lastResult = null;
    renderNotice(currentState);
  }
}

function applyTranslations(lang) {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (key) {
      el.textContent = t(lang, key);
    }
  });

  const spBtn = document.getElementById('open-sidepanel-btn');
  if (spBtn) {
    spBtn.innerHTML = `${svgIcon('panelRight', 14)}<span>${escapeHtml(t(lang, 'openSidePanel'))}</span>`;
  }

  renderAnalyzeToolbar(document.getElementById('popup-analyze-toolbar'), {
    state: currentState,
    isAnalyzing,
    lang,
    onAnalyze: triggerAnalyze,
    onOpenSettings: openSidePanelSettings,
    onPicker: triggerPicker,
    onClear: triggerClear,
  });

  const popupSettingsBtn = document.getElementById('popup-settings-btn');
  if (popupSettingsBtn) {
    popupSettingsBtn.innerHTML = `${svgIcon('settings', 14)}<span>${escapeHtml(t(lang, 'tabSettings'))}</span>`;
  }

  const headerSettingsBtn = document.getElementById('open-settings-btn');
  if (headerSettingsBtn) {
    headerSettingsBtn.innerHTML = svgIcon('settings', 15);
    headerSettingsBtn.title = t(lang, 'tabSettings');
  }

  const langBtn = document.getElementById('lang-btn');
  if (langBtn) {
    langBtn.innerHTML = flagSvg(lang, 18, 12);
    langBtn.title = lang === 'es' ? 'Cambiar a inglés' : 'Switch to Spanish';
  }
}

function renderStaticIcons() {
  applyTranslations(getLang());
}

function renderHealthPills(state) {
  const lang = getLang(state);
  const container = document.getElementById('health-pills');
  container.innerHTML = '';
  let activeCount = 0;

  const shortTag = {
    geminiDecision: 'D1',
    typesafeJev: 'Jev',
    geminiHydrogen: 'H4',
    chromeNano: 'Nano',
    ollamaLocal: 'Oll',
    lmStudio: 'LMS',
  };

  for (const id of ENGINE_ORDER) {
    const meta = ENGINES[id];
    const hasKey = hasEngineCredential(state, id);
    const health = state.engineHealth?.[id];
    const isErr = health?.ok === false;
    const isWarn = !isErr && health?.warning === true;
    const enabled = Boolean(state.settings?.engines?.[id]) && !isErr;
    const ready = hasKey && enabled;
    if (ready) activeCount++;

    let stateCls = 'state-idle';
    let tooltip = '';
    if (isErr) {
      stateCls = 'state-err';
      tooltip = t(lang, 'chipBlockedTip', { error: health.error || 'error' });
    } else if (isWarn) {
      stateCls = 'state-warn';
      tooltip = `${meta.label}: ${health.message || t(lang, 'ready')}`;
    } else if (ready) {
      stateCls = 'state-ok';
      tooltip = `${meta.label}: ${t(lang, 'ready')}`;
    } else {
      tooltip = hasKey
        ? `${meta.label}: ${t(lang, 'actionDeactivate')}`
        : t(lang, 'chipMissingKeyTip', { label: meta.label });
    }

    const pill = document.createElement('span');
    pill.className = `health-pill ${stateCls}`;
    pill.title = tooltip;
    pill.innerHTML = `<span class="h-dot"></span><span>${escapeHtml(shortTag[id] || meta.shortLabel)}</span>`;
    container.appendChild(pill);
  }

  const host = state.hostname || t(lang, 'activeTab');
  document.getElementById('host-label').textContent = `${host} · ${t(lang, 'enginesCountShort', { count: activeCount })}`;
}

function renderNotice(state) {
  const lang = getLang(state);
  const el = document.getElementById('popup-notice');
  const res = state?.lastResult;

  if (!res) {
    el.className = 'popup-notice hidden';
    el.innerHTML = '';
    return;
  }

  if (!res.ok) {
    const errMsg =
      res.error ||
      res.consensus?.errors?.map((e) => `${e.label}: ${e.error}`).join(' | ') ||
      t(lang, 'unknownError');
    el.className = 'popup-notice err';
    el.innerHTML = `
      <div class="notice-title">${svgIcon('xCircle', 14)}<span>${escapeHtml(t(lang, 'cannotAnalyze'))}</span></div>
      <div class="notice-body">${escapeHtml(errMsg)}</div>
    `;
    return;
  }

  const quickAns = formatQuickAnswer(res.consensus);
  const ansHtml = quickAns
    ? `<div class="notice-answer"><span>${escapeHtml(t(lang, 'answerLabel'))}</span><strong>${escapeHtml(quickAns)}</strong></div>`
    : '';

  const errors = res.consensus?.errors || [];
  if (errors.length > 0) {
    const errSummary = errors.map((e) => `${e.label}: ${e.error}`).join(' | ');
    el.className = 'popup-notice warn';
    el.innerHTML = `
      <div class="notice-title">${svgIcon('alertTriangle', 14)}<span>${escapeHtml(res.consensus?.badgeText || t(lang, 'enginesWithError', { count: errors.length }))}</span></div>
      ${ansHtml}
      <div class="notice-body">${escapeHtml(errSummary)}</div>
    `;
    return;
  }

  el.className = 'popup-notice ok';
  el.innerHTML = `
    <div class="notice-title">${svgIcon('checkCircle', 14)}<span>${escapeHtml(res.consensus?.badgeText || t(lang, 'ready'))}</span></div>
    ${ansHtml}
    ${res.consensus?.summaryText ? `<div class="notice-body">${escapeHtml(res.consensus.summaryText)}</div>` : ''}
  `;
}

function renderState(state) {
  currentState = state;
  const lang = getLang(state);
  applyTranslations(lang);

  const floatingBtn = document.getElementById('toggle-floating-btn');
  const visible = state.settings?.floatingVisible !== false && state.settings?.uiMode !== 'sidepanel';
  floatingBtn.textContent = t(lang, visible ? 'floatingOn' : 'floatingOff');

  renderHealthPills(state);
  renderNotice(state);
}

async function init() {
  renderStaticIcons();
  const state = await chrome.runtime.sendMessage({ type: MSG.GET_FULL_SETTINGS });
  if (state?.ok) {
    renderState(state);
  }

  document.getElementById('open-settings-btn').addEventListener('click', openSidePanelSettings);
  document.getElementById('popup-settings-btn').addEventListener('click', openSidePanelSettings);

  document.getElementById('lang-btn').addEventListener('click', async () => {
    const nextLang = getLang() === 'es' ? 'en' : 'es';
    const res = await chrome.runtime.sendMessage({
      type: MSG.SAVE_SETTINGS,
      settings: { language: nextLang },
    });
    if (res?.ok && currentState) {
      currentState.settings = res.settings;
      renderState(currentState);
    }
  });

  document.getElementById('open-sidepanel-btn').addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.windowId != null) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
    }
  });

  document.getElementById('toggle-floating-btn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: MSG.TOGGLE_FLOATING });
    if (res?.ok && currentState) {
      currentState.settings = {
        ...currentState.settings,
        ...(res.settings || {}),
        floatingVisible: res.floatingVisible,
      };
      renderState(currentState);
    }
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (!currentState) return;
    if (message?.type === MSG.CLEAR_FRAME_HIGHLIGHTS) {
      currentState.lastResult = null;
      renderNotice(currentState);
    } else if (message?.type === MSG.ANALYSIS_RESULT) {
      currentState.lastResult = message.result;
      renderNotice(currentState);
    }
  });
}

init();
