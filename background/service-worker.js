import {
  DEFAULT_SETTINGS,
  ENGINES,
  ENGINE_ORDER,
  MSG,
  SECRETS_KEY,
  SELECTORS_KEY,
  SETTINGS_KEY,
  TAB_RESULTS_KEY,
} from '../shared/constants.js';
import { computeConsensus } from '../shared/consensus.js';
import { runEnginesInParallel, testGeminiApiKey, testJevApiKey } from './api-clients.js';

function mergeSettings(stored) {
  return {
    ...DEFAULT_SETTINGS,
    ...(stored || {}),
    engines: {
      ...DEFAULT_SETTINGS.engines,
      ...(stored?.engines || {}),
    },
  };
}

async function getSettings() {
  const data = await chrome.storage.local.get(SETTINGS_KEY);
  return mergeSettings(data[SETTINGS_KEY]);
}

async function getSecrets() {
  const data = await chrome.storage.local.get(SECRETS_KEY);
  return {
    geminiApiKey: data[SECRETS_KEY]?.geminiApiKey || '',
    typesafeApiKey: data[SECRETS_KEY]?.typesafeApiKey || '',
  };
}

async function getAllSelectors() {
  const data = await chrome.storage.local.get(SELECTORS_KEY);
  return data[SELECTORS_KEY] || {};
}

async function getSelectorsForHostname(hostname) {
  if (!hostname) return null;
  const all = await getAllSelectors();
  return all[hostname] || null;
}

async function getTabResult(tabId) {
  if (tabId == null) return null;
  const data = await chrome.storage.session.get(TAB_RESULTS_KEY);
  return data[TAB_RESULTS_KEY]?.[String(tabId)] || null;
}

async function setTabResult(tabId, result) {
  if (tabId == null) return;
  const data = await chrome.storage.session.get(TAB_RESULTS_KEY);
  const map = { ...(data[TAB_RESULTS_KEY] || {}) };
  if (result === null) {
    delete map[String(tabId)];
  } else {
    map[String(tabId)] = result;
  }
  await chrome.storage.session.set({ [TAB_RESULTS_KEY]: map });
}

function getHostname(url) {
  try {
    return new URL(url).hostname || '';
  } catch {
    return '';
  }
}

async function getActiveTab(senderTab) {
  if (senderTab?.id != null) return senderTab;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

function buildPublicState(settings, secrets, selectors, lastResult, hostname) {
  return {
    settings,
    hasGeminiKey: Boolean(secrets.geminiApiKey?.trim()),
    hasTypesafeKey: Boolean(secrets.typesafeApiKey?.trim()),
    hostname,
    selectors,
    lastResult,
  };
}

async function broadcastToExtensionPages(message) {
  try {
    await chrome.runtime.sendMessage(message);
  } catch {
    // No extension UI page currently open
  }
}

async function sendMessageToTabFrame(tabId, frameId, message) {
  try {
    await chrome.tabs.sendMessage(tabId, message, frameId != null ? { frameId } : undefined);
  } catch {
    // Frame may not have content script injected (e.g. restricted URL)
  }
}

async function broadcastSettingsUpdated(settings, secrets) {
  const payload = {
    type: MSG.SETTINGS_UPDATED,
    settings,
    hasGeminiKey: Boolean(secrets.geminiApiKey?.trim()),
    hasTypesafeKey: Boolean(secrets.typesafeApiKey?.trim()),
  };
  await broadcastToExtensionPages(payload);
  const tabs = await chrome.tabs.query({});
  await Promise.all(
    tabs.map((tab) => (tab.id != null ? sendMessageToTabFrame(tab.id, 0, payload) : Promise.resolve()))
  );
}

function determineActiveEngines(settings, secrets) {
  return ENGINE_ORDER.filter((id) => {
    if (!settings.engines?.[id]) return false;
    const keyField = ENGINES[id]?.requiresKey;
    return Boolean(keyField && secrets[keyField]?.trim());
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function captureTabScreenshot(tab) {
  await sendMessageToTabFrame(tab.id, 0, { type: MSG.SET_FLOATING_TEMP_HIDDEN, hidden: true });
  await sleep(65);
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
      format: 'jpeg',
      quality: 80,
    });
    return dataUrl.replace(/^data:image\/\w+;base64,/, '');
  } finally {
    await sendMessageToTabFrame(tab.id, 0, { type: MSG.SET_FLOATING_TEMP_HIDDEN, hidden: false });
  }
}

async function clearHighlightsForTab(tabId) {
  if (tabId == null) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: () => {
        globalThis.__ABDE__?.clearHighlights?.();
      },
    });
  } catch {
    // Restricted page
  }
  await setTabResult(tabId, null);
}

async function handleAnalyzeTab(senderTab, overrides = {}) {
  const tab = await getActiveTab(senderTab);
  if (!tab?.id) {
    return { ok: false, error: 'No se encontró ninguna pestaña activa.' };
  }

  const settings = await getSettings();
  const secrets = await getSecrets();
  const hostname = getHostname(tab.url);
  const savedSelectors = await getSelectorsForHostname(hostname);

  const activeEngines = determineActiveEngines(settings, secrets);
  if (activeEngines.length === 0) {
    const result = {
      ok: false,
      error: 'Configura al menos una API Key (Gemini o TypeSafe) y activa un motor en Ajustes.',
      timestamp: Date.now(),
      hostname,
    };
    await setTabResult(tab.id, result);
    await sendMessageToTabFrame(tab.id, 0, { type: MSG.ANALYSIS_RESULT, result });
    await broadcastToExtensionPages({ type: MSG.ANALYSIS_RESULT, result, tabId: tab.id });
    return result;
  }

  let frameResults = [];
  try {
    frameResults = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      args: [savedSelectors],
      func: (selectors) => {
        return globalThis.__ABDE__?.extractFrame?.(selectors) || null;
      },
    });
  } catch (err) {
    const result = {
      ok: false,
      error: `No se puede acceder al contenido de esta pestaña (${err?.message || 'página protegida del navegador'}).`,
      timestamp: Date.now(),
      hostname,
    };
    await setTabResult(tab.id, result);
    await broadcastToExtensionPages({ type: MSG.ANALYSIS_RESULT, result, tabId: tab.id });
    return result;
  }

  const candidates = frameResults
    .map((entry) => ({ frameId: entry.frameId, data: entry.result }))
    .filter((item) => item.data && Array.isArray(item.data.options) && item.data.options.length >= 2);

  if (candidates.length === 0) {
    const result = {
      ok: false,
      error:
        'No se detectaron opciones de pregunta en esta página. Usa el "Selector Visual" en Ajustes para señalar el contenedor y una opción.',
      timestamp: Date.now(),
      hostname,
    };
    await setTabResult(tab.id, result);
    await sendMessageToTabFrame(tab.id, 0, { type: MSG.ANALYSIS_RESULT, result });
    await broadcastToExtensionPages({ type: MSG.ANALYSIS_RESULT, result, tabId: tab.id });
    return result;
  }

  // Prefer frame that matched user's saved selectors; otherwise highest option count
  candidates.sort((a, b) => {
    if (a.data.usedSavedSelectors !== b.data.usedSavedSelectors) {
      return a.data.usedSavedSelectors ? -1 : 1;
    }
    return b.data.options.length - a.data.options.length;
  });

  const winner = candidates[0];
  const includeScreenshot =
    typeof overrides.includeScreenshot === 'boolean'
      ? overrides.includeScreenshot
      : Boolean(settings.includeScreenshot);

  let screenshotBase64 = null;
  let screenshotWarning = null;
  if (includeScreenshot) {
    try {
      screenshotBase64 = await captureTabScreenshot(tab);
    } catch (err) {
      screenshotWarning = `No se pudo capturar la pantalla (${err?.message || 'error'}). Se analizó solo el texto.`;
    }
  }

  await clearHighlightsForTab(tab.id);

  const engineResults = await runEnginesInParallel({
    activeEngines,
    questionData: winner.data,
    screenshotBase64,
    secrets,
    settings,
  });

  const consensus = computeConsensus(
    engineResults,
    winner.data.options,
    settings.confidenceThreshold
  );

  const result = {
    ok: consensus.status !== 'error',
    error:
      consensus.status === 'error'
        ? consensus.errors.map((e) => `${e.label}: ${e.error}`).join(' | ')
        : null,
    timestamp: Date.now(),
    hostname,
    frameId: winner.frameId,
    questionText: winner.data.questionText,
    mode: winner.data.mode,
    usedSavedSelectors: Boolean(winner.data.usedSavedSelectors),
    includedScreenshot: Boolean(screenshotBase64),
    screenshotWarning,
    consensus,
  };

  await setTabResult(tab.id, result);

  // Highlight options in the winning frame
  if (result.ok && Object.keys(consensus.highlightMap || {}).length > 0) {
    await sendMessageToTabFrame(tab.id, winner.frameId, {
      type: MSG.APPLY_HIGHLIGHTS,
      highlightMap: consensus.highlightMap,
    });
  }

  await sendMessageToTabFrame(tab.id, 0, { type: MSG.ANALYSIS_RESULT, result });
  await broadcastToExtensionPages({ type: MSG.ANALYSIS_RESULT, result, tabId: tab.id });
  return result;
}

// ---------------------------------------------------------------------------
// Lifecycle & Command listeners
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(SETTINGS_KEY);
  if (!existing[SETTINGS_KEY]) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: DEFAULT_SETTINGS });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  if (command === 'open-side-panel') {
    await chrome.sidePanel.open({ windowId: tab.windowId });
  } else if (command === 'analyze-page') {
    await handleAnalyzeTab(tab);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await setTabResult(tabId, null);
});

// ---------------------------------------------------------------------------
// Message router (async IIFE + return true)
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  (async () => {
    try {
      const type = message?.type;

      if (type === MSG.GET_PUBLIC_STATE) {
        const tab = await getActiveTab(sender.tab);
        const settings = await getSettings();
        const secrets = await getSecrets();
        const hostname = getHostname(tab?.url || sender.tab?.url || '');
        const selectors = await getSelectorsForHostname(hostname);
        const lastResult = await getTabResult(tab?.id);
        sendResponse(buildPublicState(settings, secrets, selectors, lastResult, hostname));
        return;
      }

      if (type === MSG.GET_FULL_SETTINGS) {
        // Only extension pages (popup / sidepanel), never content scripts
        if (sender.id !== chrome.runtime.id || sender.tab) {
          sendResponse({ ok: false, error: 'Acceso denegado a credenciales.' });
          return;
        }
        const tab = await getActiveTab(null);
        const settings = await getSettings();
        const secrets = await getSecrets();
        const hostname = getHostname(tab?.url || '');
        const selectors = await getSelectorsForHostname(hostname);
        const lastResult = await getTabResult(tab?.id);
        sendResponse({
          ok: true,
          ...buildPublicState(settings, secrets, selectors, lastResult, hostname),
          secrets,
        });
        return;
      }

      if (type === MSG.SAVE_SETTINGS) {
        const currentSettings = await getSettings();
        const nextSettings = mergeSettings({ ...currentSettings, ...(message.settings || {}) });
        await chrome.storage.local.set({ [SETTINGS_KEY]: nextSettings });

        let nextSecrets = await getSecrets();
        if (message.secrets && sender.id === chrome.runtime.id && !sender.tab) {
          nextSecrets = {
            geminiApiKey:
              message.secrets.geminiApiKey !== undefined
                ? String(message.secrets.geminiApiKey).trim()
                : nextSecrets.geminiApiKey,
            typesafeApiKey:
              message.secrets.typesafeApiKey !== undefined
                ? String(message.secrets.typesafeApiKey).trim()
                : nextSecrets.typesafeApiKey,
          };
          await chrome.storage.local.set({ [SECRETS_KEY]: nextSecrets });
        }

        await broadcastSettingsUpdated(nextSettings, nextSecrets);
        sendResponse({
          ok: true,
          settings: nextSettings,
          hasGeminiKey: Boolean(nextSecrets.geminiApiKey),
          hasTypesafeKey: Boolean(nextSecrets.typesafeApiKey),
        });
        return;
      }

      if (type === MSG.TEST_API_KEY) {
        if (sender.id !== chrome.runtime.id || sender.tab) {
          sendResponse({ ok: false, message: 'Acceso denegado.' });
          return;
        }
        const currentSettings = await getSettings();
        const secrets = await getSecrets();
        const mergedSettings = mergeSettings({
          ...currentSettings,
          ...(message.settingsOverride || {}),
        });

        const testMode = message.mode === 'live' ? 'live' : 'key';

        if (message.provider === 'gemini') {
          const keyToTest =
            message.apiKey !== undefined ? message.apiKey : secrets.geminiApiKey;
          const res = await testGeminiApiKey(
            keyToTest,
            mergedSettings.geminiReasoningModel,
            testMode
          );
          sendResponse(res);
          return;
        }

        if (message.provider === 'jev') {
          const keyToTest =
            message.apiKey !== undefined ? message.apiKey : secrets.typesafeApiKey;
          const res = await testJevApiKey(keyToTest, mergedSettings, testMode);
          sendResponse(res);
          return;
        }

        sendResponse({ ok: false, message: 'Proveedor desconocido.' });
        return;
      }

      if (type === MSG.SAVE_SELECTORS) {
        const tab = await getActiveTab(sender.tab);
        const hostname = message.hostname || getHostname(tab?.url || '');
        if (!hostname) {
          sendResponse({ ok: false, error: 'Dominio no válido.' });
          return;
        }
        const all = await getAllSelectors();
        all[hostname] = {
          containerSelector: message.containerSelector || '',
          optionSelector: message.optionSelector || '',
          updatedAt: Date.now(),
        };
        await chrome.storage.local.set({ [SELECTORS_KEY]: all });
        const payload = { type: MSG.SETTINGS_UPDATED, selectors: all[hostname], hostname };
        await broadcastToExtensionPages(payload);
        if (tab?.id != null) {
          await sendMessageToTabFrame(tab.id, 0, payload);
        }
        sendResponse({ ok: true, hostname, selectors: all[hostname] });
        return;
      }

      if (type === MSG.RESET_SELECTORS) {
        const tab = await getActiveTab(sender.tab);
        const hostname = message.hostname || getHostname(tab?.url || '');
        const all = await getAllSelectors();
        if (hostname && all[hostname]) {
          delete all[hostname];
          await chrome.storage.local.set({ [SELECTORS_KEY]: all });
        }
        const payload = { type: MSG.SETTINGS_UPDATED, selectors: null, hostname };
        await broadcastToExtensionPages(payload);
        if (tab?.id != null) {
          await sendMessageToTabFrame(tab.id, 0, payload);
        }
        sendResponse({ ok: true, hostname });
        return;
      }

      if (type === MSG.ANALYZE_TAB) {
        const result = await handleAnalyzeTab(sender.tab, {
          includeScreenshot: message.includeScreenshot,
        });
        sendResponse(result);
        return;
      }

      if (type === MSG.CLEAR_HIGHLIGHTS) {
        const tab = await getActiveTab(sender.tab);
        if (tab?.id != null) {
          await clearHighlightsForTab(tab.id);
          await sendMessageToTabFrame(tab.id, 0, { type: MSG.CLEAR_FRAME_HIGHLIGHTS });
        }
        await broadcastToExtensionPages({ type: MSG.CLEAR_FRAME_HIGHLIGHTS, tabId: tab?.id });
        sendResponse({ ok: true });
        return;
      }

      if (type === MSG.START_PICKER || type === MSG.STOP_PICKER) {
        const tab = await getActiveTab(sender.tab);
        if (!tab?.id) {
          sendResponse({ ok: false, error: 'No hay pestaña activa.' });
          return;
        }
        await chrome.scripting.executeScript({
          target: { tabId: tab.id, allFrames: true },
          args: [type === MSG.START_PICKER],
          func: (start) => {
            if (start) {
              globalThis.__ABDE__?.startPicker?.();
            } else {
              globalThis.__ABDE__?.stopPicker?.();
            }
          },
        });
        sendResponse({ ok: true });
        return;
      }

      if (type === MSG.TOGGLE_FLOATING) {
        const tab = await getActiveTab(sender.tab);
        const settings = await getSettings();
        const nextVisible =
          typeof message.visible === 'boolean' ? message.visible : !settings.floatingVisible;
        const nextSettings = mergeSettings({ ...settings, floatingVisible: nextVisible });
        await chrome.storage.local.set({ [SETTINGS_KEY]: nextSettings });
        const secrets = await getSecrets();
        await broadcastSettingsUpdated(nextSettings, secrets);
        if (tab?.id != null) {
          await sendMessageToTabFrame(tab.id, 0, {
            type: MSG.TOGGLE_FLOATING,
            visible: nextVisible,
          });
        }
        sendResponse({ ok: true, floatingVisible: nextVisible });
        return;
      }

      if (type === MSG.SPA_QUESTION_CHANGED) {
        const settings = await getSettings();
        const tab = await getActiveTab(sender.tab);
        if (tab?.id != null) {
          await clearHighlightsForTab(tab.id);
          await sendMessageToTabFrame(tab.id, 0, { type: MSG.CLEAR_FRAME_HIGHLIGHTS });
          await broadcastToExtensionPages({ type: MSG.CLEAR_FRAME_HIGHLIGHTS, tabId: tab.id });
          if (settings.autoAnalyzeOnChange) {
            await handleAnalyzeTab(tab);
          }
        }
        sendResponse({ ok: true });
        return;
      }

      sendResponse({ ok: false, error: `Mensaje no soportado: ${type}` });
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'Error interno en service worker' });
    }
  })();

  return true;
});
