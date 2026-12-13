import {
  DEFAULT_SETTINGS,
  ENGINES,
  ENGINE_HEALTH_KEY,
  ENGINE_ORDER,
  MAX_ACTIVE_ENGINES,
  MSG,
  SECRETS_KEY,
  SELECTORS_KEY,
  SETTINGS_KEY,
  SIDEPANEL_TAB_KEY,
  TAB_RESULTS_KEY,
} from '../shared/constants.js';
import { computeConsensus } from '../shared/consensus.js';
import {
  listLocalModels,
  runEnginesInParallel,
  testChromeNano,
  testGeminiApiKey,
  testJevApiKey,
  testLmStudio,
  testOllamaLocal,
  warmupLocalModels,
} from './api-clients.js';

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

async function getEngineHealth() {
  const data = await chrome.storage.local.get(ENGINE_HEALTH_KEY);
  return data[ENGINE_HEALTH_KEY] || {};
}

async function saveEngineHealth(health) {
  await chrome.storage.local.set({ [ENGINE_HEALTH_KEY]: health || {} });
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
  try {
    await chrome.storage.session.set({ [TAB_RESULTS_KEY]: map });
  } catch {
    if (result && result.screenshotBase64) {
      map[String(tabId)] = { ...result, screenshotBase64: null };
      await chrome.storage.session.set({ [TAB_RESULTS_KEY]: map }).catch(() => {});
    }
  }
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

function buildPublicState(settings, secrets, selectors, lastResult, hostname, engineHealth = {}) {
  return {
    settings,
    hasGeminiKey: Boolean(secrets.geminiApiKey?.trim()),
    hasTypesafeKey: Boolean(secrets.typesafeApiKey?.trim()),
    hostname,
    selectors,
    lastResult,
    engineHealth,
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
    const res = await chrome.tabs.sendMessage(
      tabId,
      message,
      frameId != null ? { frameId } : undefined
    );
    return res ?? true;
  } catch {
    // Frame may not have content script injected (e.g. restricted URL)
    return null;
  }
}

async function broadcastSettingsUpdated(settings, secrets, engineHealth = null) {
  const health = engineHealth || (await getEngineHealth());
  const payload = {
    type: MSG.SETTINGS_UPDATED,
    settings,
    hasGeminiKey: Boolean(secrets.geminiApiKey?.trim()),
    hasTypesafeKey: Boolean(secrets.typesafeApiKey?.trim()),
    engineHealth: health,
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
    if (!keyField) return true;
    return Boolean(secrets[keyField]?.trim());
  }).slice(0, MAX_ACTIVE_ENGINES);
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

  const runExtract = () =>
    chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      args: [savedSelectors],
      func: (selectors) => ({
        hasBridge: Boolean(globalThis.__ABDE__?.extractFrame),
        data: globalThis.__ABDE__?.extractFrame?.(selectors) || null,
      }),
    });

  await clearHighlightsForTab(tab.id);

  let frameResults = [];
  try {
    frameResults = await runExtract();
    const anyBridge = frameResults.some((entry) => entry?.result?.hasBridge);
    if (!anyBridge) {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        files: [
          'content/dom-extractor.js',
          'content/highlighter.js',
          'content/visual-picker.js',
          'content/content.js',
        ],
      });
      frameResults = await runExtract();
    }
  } catch (err) {
    const result = {
      ok: false,
      error: `No se puede acceder al contenido de esta pestaña (${err?.message || 'página protegida del navegador'}).`,
      timestamp: Date.now(),
      hostname,
    };
    await setTabResult(tab.id, result);
    await sendMessageToTabFrame(tab.id, 0, { type: MSG.ANALYSIS_RESULT, result });
    await broadcastToExtensionPages({ type: MSG.ANALYSIS_RESULT, result, tabId: tab.id });
    return result;
  }

  const candidates = frameResults
    .map((entry) => ({ frameId: entry.frameId, data: entry.result?.data }))
    .filter((item) => item.data && Array.isArray(item.data.options) && item.data.options.length >= 2);

  let winner = null;
  let screenshotBase64 =
    typeof overrides.customScreenshotBase64 === 'string' && overrides.customScreenshotBase64.trim()
      ? overrides.customScreenshotBase64.trim()
      : null;
  const screenshotMimeType =
    screenshotBase64 && overrides.customScreenshotMimeType
      ? overrides.customScreenshotMimeType
      : 'image/jpeg';
  let screenshotWarning = null;

  if (candidates.length === 0) {
    try {
      if (!screenshotBase64) {
        screenshotBase64 = await captureTabScreenshot(tab);
      }
      winner = {
        frameId: 0,
        visualFallback: true,
        data: {
          questionText:
            'Analiza la captura de pantalla de la pregunta visible y elige la opción correcta según su posición (1 = primera/A, 2 = segunda/B, 3 = tercera/C, 4 = cuarta/D).',
          mode: 'choice',
          options: [
            { id: 'vis_0', text: '1 (A)' },
            { id: 'vis_1', text: '2 (B)' },
            { id: 'vis_2', text: '3 (C)' },
            { id: 'vis_3', text: '4 (D)' },
          ],
          usedSavedSelectors: false,
        },
      };
    } catch {
      const result = {
        ok: false,
        error:
          'No se detectaron opciones de pregunta en esta página. Usa el botón de Selector Visual (icono de mira) en la barra de Análisis para señalar el contenedor y una opción.',
        timestamp: Date.now(),
        hostname,
      };
      await setTabResult(tab.id, result);
      await sendMessageToTabFrame(tab.id, 0, { type: MSG.ANALYSIS_RESULT, result });
      await broadcastToExtensionPages({ type: MSG.ANALYSIS_RESULT, result, tabId: tab.id });
      return result;
    }
  } else {
    // Prefer frame that matched user's saved selectors; otherwise highest option count
    candidates.sort((a, b) => {
      if (a.data.usedSavedSelectors !== b.data.usedSavedSelectors) {
        return a.data.usedSavedSelectors ? -1 : 1;
      }
      return b.data.options.length - a.data.options.length;
    });
    winner = candidates[0];
  }

  const includeScreenshot =
    typeof overrides.includeScreenshot === 'boolean'
      ? overrides.includeScreenshot
      : Boolean(settings.includeScreenshot);

  if (includeScreenshot && !screenshotBase64) {
    try {
      screenshotBase64 = await captureTabScreenshot(tab);
    } catch (err) {
      screenshotWarning = `No se pudo capturar la pantalla (${err?.message || 'error'}). Se analizó solo el texto.`;
    }
  }

  const buildResultSnapshot = (results, pendingEngines = []) => {
    const consensus = computeConsensus(
      results,
      winner.data.options,
      settings.confidenceThreshold
    );
    const hasPending = pendingEngines.length > 0;
    const allDoneFailed = !hasPending && consensus.status === 'error';
    return {
      ok: !allDoneFailed,
      error: allDoneFailed
        ? consensus.errors.map((e) => `${e.label}: ${e.error}`).join(' | ')
        : null,
      timestamp: Date.now(),
      hostname,
      frameId: winner.frameId,
      questionText: winner.data.questionText,
      mode: winner.data.mode,
      usedSavedSelectors: Boolean(winner.data.usedSavedSelectors),
      visualFallback: Boolean(winner.visualFallback),
      includedScreenshot: Boolean(screenshotBase64),
      screenshotBase64: !hasPending && screenshotBase64 ? screenshotBase64 : null,
      screenshotMimeType: !hasPending && screenshotBase64 ? screenshotMimeType : null,
      screenshotWarning,
      pendingEngines,
      consensus,
    };
  };

  // Emit initial pending snapshot immediately so UI shows working engines
  const initialSnapshot = buildResultSnapshot([], activeEngines);
  initialSnapshot.ok = true;
  await setTabResult(tab.id, initialSnapshot);
  await sendMessageToTabFrame(tab.id, 0, { type: MSG.ANALYSIS_RESULT, result: initialSnapshot });
  await broadcastToExtensionPages({
    type: MSG.ANALYSIS_RESULT,
    result: initialSnapshot,
    tabId: tab.id,
  });

  const engineResults = await runEnginesInParallel({
    activeEngines,
    questionData: winner.data,
    screenshotBase64,
    secrets,
    settings,
    onEngineComplete: async ({ completed, pending }) => {
      const partialSnapshot = buildResultSnapshot(completed, pending);
      if (pending.length > 0 && partialSnapshot.consensus.status === 'error') {
        partialSnapshot.ok = true;
      }
      await setTabResult(tab.id, partialSnapshot);
      if (!winner.visualFallback && Object.keys(partialSnapshot.consensus.highlightMap || {}).length > 0) {
        await sendMessageToTabFrame(tab.id, winner.frameId, {
          type: MSG.APPLY_HIGHLIGHTS,
          highlightMap: partialSnapshot.consensus.highlightMap,
        });
      }
      await sendMessageToTabFrame(tab.id, 0, {
        type: MSG.ANALYSIS_RESULT,
        result: partialSnapshot,
      });
      await broadcastToExtensionPages({
        type: MSG.ANALYSIS_RESULT,
        result: partialSnapshot,
        tabId: tab.id,
      });
    },
  });

  const result = buildResultSnapshot(engineResults, []);

  await setTabResult(tab.id, result);

  // Final highlight sync in winning frame
  if (!winner.visualFallback && result.ok && Object.keys(result.consensus.highlightMap || {}).length > 0) {
    await sendMessageToTabFrame(tab.id, winner.frameId, {
      type: MSG.APPLY_HIGHLIGHTS,
      highlightMap: result.consensus.highlightMap,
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
  const settings = mergeSettings(existing[SETTINGS_KEY]);
  if (!existing[SETTINGS_KEY]) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  }
  warmupLocalModels(settings);
});

chrome.runtime.onStartup.addListener(async () => {
  const settings = await getSettings();
  warmupLocalModels(settings);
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
        const health = await getEngineHealth();
        const hostname = getHostname(tab?.url || sender.tab?.url || '');
        const selectors = await getSelectorsForHostname(hostname);
        const lastResult = await getTabResult(tab?.id);
        sendResponse(buildPublicState(settings, secrets, selectors, lastResult, hostname, health));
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
        const health = await getEngineHealth();
        const hostname = getHostname(tab?.url || '');
        const selectors = await getSelectorsForHostname(hostname);
        const lastResult = await getTabResult(tab?.id);
        sendResponse({
          ok: true,
          ...buildPublicState(settings, secrets, selectors, lastResult, hostname, health),
          secrets,
        });
        return;
      }

      if (type === MSG.SAVE_SETTINGS) {
        const currentSettings = await getSettings();
        const currentSecrets = await getSecrets();
        let nextHealth = { ...(await getEngineHealth()) };

        let nextSecrets = currentSecrets;
        if (message.secrets && sender.id === chrome.runtime.id && !sender.tab) {
          nextSecrets = {
            geminiApiKey:
              message.secrets.geminiApiKey !== undefined
                ? String(message.secrets.geminiApiKey).trim()
                : currentSecrets.geminiApiKey,
            typesafeApiKey:
              message.secrets.typesafeApiKey !== undefined
                ? String(message.secrets.typesafeApiKey).trim()
                : currentSecrets.typesafeApiKey,
          };
          await chrome.storage.local.set({ [SECRETS_KEY]: nextSecrets });
        }

        const nextSettings = mergeSettings({ ...currentSettings, ...(message.settings || {}) });

        // Reset health lock when credentials, provider, or model change
        if (
          nextSecrets.geminiApiKey !== currentSecrets.geminiApiKey ||
          nextSettings.geminiReasoningModel !== currentSettings.geminiReasoningModel
        ) {
          delete nextHealth.geminiDecision;
          delete nextHealth.geminiHydrogen;
        }
        if (
          nextSecrets.typesafeApiKey !== currentSecrets.typesafeApiKey ||
          nextSettings.jevProvider !== currentSettings.jevProvider ||
          nextSettings.jevModel !== currentSettings.jevModel ||
          nextSettings.typesafeEndpoint !== currentSettings.typesafeEndpoint
        ) {
          delete nextHealth.typesafeJev;
        }
        if (
          nextSettings.ollamaUrl !== currentSettings.ollamaUrl ||
          nextSettings.ollamaModel !== currentSettings.ollamaModel
        ) {
          delete nextHealth.ollamaLocal;
        }
        if (
          nextSettings.lmStudioUrl !== currentSettings.lmStudioUrl ||
          nextSettings.lmStudioModel !== currentSettings.lmStudioModel
        ) {
          delete nextHealth.lmStudio;
        }

        // Never enable an engine that failed its latest live test
        for (const id of ENGINE_ORDER) {
          if (nextHealth[id]?.ok === false) {
            nextSettings.engines[id] = false;
          }
        }

        // Enforce maximum of MAX_ACTIVE_ENGINES (3) enabled simultaneously
        const keptEnabled = [];
        for (const id of ENGINE_ORDER) {
          if (currentSettings.engines?.[id] && nextSettings.engines[id]) {
            keptEnabled.push(id);
          }
        }
        for (const id of ENGINE_ORDER) {
          if (nextSettings.engines[id] && !keptEnabled.includes(id)) {
            if (keptEnabled.length < MAX_ACTIVE_ENGINES) {
              keptEnabled.push(id);
            } else {
              nextSettings.engines[id] = false;
            }
          }
        }

        await saveEngineHealth(nextHealth);
        await chrome.storage.local.set({ [SETTINGS_KEY]: nextSettings });
        await broadcastSettingsUpdated(nextSettings, nextSecrets, nextHealth);
        if (
          (nextSettings.engines.chromeNano && !currentSettings.engines?.chromeNano) ||
          (nextSettings.engines.ollamaLocal && !currentSettings.engines?.ollamaLocal) ||
          (nextSettings.engines.lmStudio && !currentSettings.engines?.lmStudio)
        ) {
          warmupLocalModels(nextSettings);
        }
        sendResponse({
          ok: true,
          settings: nextSettings,
          hasGeminiKey: Boolean(nextSecrets.geminiApiKey),
          hasTypesafeKey: Boolean(nextSecrets.typesafeApiKey),
          engineHealth: nextHealth,
        });
        return;
      }

      if (type === MSG.LIST_LOCAL_MODELS) {
        if (sender.id !== chrome.runtime.id || sender.tab) {
          sendResponse({ ok: false, running: false, models: [], error: 'Acceso denegado.' });
          return;
        }
        const currentSettings = await getSettings();
        const mergedSettings = mergeSettings({
          ...currentSettings,
          ...(message.settingsOverride || {}),
        });
        const res = await listLocalModels(message.provider, mergedSettings);
        sendResponse(res);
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
        let res;

        if (message.provider === 'gemini') {
          const keyToTest =
            message.apiKey !== undefined ? message.apiKey : secrets.geminiApiKey;
          res = await testGeminiApiKey(
            keyToTest,
            mergedSettings.geminiReasoningModel,
            testMode
          );
        } else if (message.provider === 'jev') {
          const keyToTest =
            message.apiKey !== undefined ? message.apiKey : secrets.typesafeApiKey;
          res = await testJevApiKey(keyToTest, mergedSettings, testMode);
        } else if (message.provider === 'chromeNano') {
          res = await testChromeNano(testMode);
        } else if (message.provider === 'ollama') {
          res = await testOllamaLocal(mergedSettings, testMode);
        } else if (message.provider === 'lmStudio') {
          res = await testLmStudio(mergedSettings, testMode);
        } else {
          sendResponse({ ok: false, message: 'Proveedor desconocido.' });
          return;
        }

        const nextSecrets = { ...secrets };
        let secretsChanged = false;
        const testedKey = typeof message.apiKey === 'string' ? message.apiKey.trim() : '';
        if (res?.ok && testedKey) {
          if (message.provider === 'gemini' && nextSecrets.geminiApiKey !== testedKey) {
            nextSecrets.geminiApiKey = testedKey;
            secretsChanged = true;
          } else if (message.provider === 'jev' && nextSecrets.typesafeApiKey !== testedKey) {
            nextSecrets.typesafeApiKey = testedKey;
            secretsChanged = true;
          }
        }
        if (secretsChanged) {
          await chrome.storage.local.set({ [SECRETS_KEY]: nextSecrets });
        }

        if (res?.engineResults || secretsChanged) {
          const nextHealth = res?.engineResults
            ? { ...(await getEngineHealth()), ...res.engineResults }
            : await getEngineHealth();
          const nextSettings = mergeSettings(currentSettings);
          if (res?.engineResults) {
            for (const [engId, status] of Object.entries(res.engineResults)) {
              if (status && status.ok === false) {
                nextSettings.engines[engId] = false;
              }
            }
            await saveEngineHealth(nextHealth);
            await chrome.storage.local.set({ [SETTINGS_KEY]: nextSettings });
          }
          await broadcastSettingsUpdated(nextSettings, nextSecrets, nextHealth);
        }

        sendResponse(res);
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
          customScreenshotBase64: message.customScreenshotBase64,
          customScreenshotMimeType: message.customScreenshotMimeType,
        });
        sendResponse(result);
        return;
      }

      if (type === MSG.CLEAR_HIGHLIGHTS) {
        const tab = await getActiveTab(sender.tab);
        if (tab?.id != null) {
          await clearHighlightsForTab(tab.id);
          await setTabResult(tab.id, null);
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
        const currentlyVisible = settings.floatingVisible !== false && settings.uiMode !== 'sidepanel';
        const nextVisible =
          typeof message.visible === 'boolean' ? message.visible : !currentlyVisible;
        const nextUiMode =
          nextVisible && settings.uiMode === 'sidepanel' ? 'both' : settings.uiMode;
        const nextSettings = mergeSettings({
          ...settings,
          floatingVisible: nextVisible,
          uiMode: nextUiMode,
        });
        await chrome.storage.local.set({ [SETTINGS_KEY]: nextSettings });
        const secrets = await getSecrets();
        await broadcastSettingsUpdated(nextSettings, secrets);
        if (tab?.id != null) {
          let delivered = await sendMessageToTabFrame(tab.id, 0, {
            type: MSG.TOGGLE_FLOATING,
            visible: nextVisible,
          });
          if (nextVisible && !delivered) {
            try {
              await chrome.scripting.executeScript({
                target: { tabId: tab.id, allFrames: true },
                files: [
                  'content/dom-extractor.js',
                  'content/highlighter.js',
                  'content/visual-picker.js',
                  'content/content.js',
                ],
              });
              delivered = await sendMessageToTabFrame(tab.id, 0, {
                type: MSG.TOGGLE_FLOATING,
                visible: true,
              });
            } catch {
              // Restricted page (e.g. chrome://) where content scripts cannot run
            }
          }
        }
        sendResponse({ ok: true, floatingVisible: nextVisible, settings: nextSettings });
        return;
      }

      if (type === MSG.SPA_QUESTION_CHANGED) {
        const settings = await getSettings();
        const tab = await getActiveTab(sender.tab);
        if (tab?.id != null) {
          await clearHighlightsForTab(tab.id);
          await setTabResult(tab.id, null);
          await sendMessageToTabFrame(tab.id, 0, { type: MSG.CLEAR_FRAME_HIGHLIGHTS });
          await broadcastToExtensionPages({ type: MSG.CLEAR_FRAME_HIGHLIGHTS, tabId: tab.id });
          if (settings.autoAnalyzeOnChange) {
            await handleAnalyzeTab(tab);
          }
        }
        sendResponse({ ok: true });
        return;
      }

      if (type === MSG.OPEN_SIDEPANEL_SETTINGS) {
        const windowId = sender.tab?.windowId;
        if (windowId != null) {
          chrome.sidePanel.open({ windowId }).catch(() => {});
        }
        await chrome.storage.session.set({ [SIDEPANEL_TAB_KEY]: 'settings' });
        await broadcastToExtensionPages({ type: MSG.SWITCH_SIDEPANEL_TAB, tab: 'settings' });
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
