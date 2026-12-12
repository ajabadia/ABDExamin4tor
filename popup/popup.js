import { ENGINES, ENGINE_ORDER, MSG } from '../shared/constants.js';
import { svgIcon } from '../shared/icons.js';

let currentState = null;

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderStaticIcons() {
  document.getElementById('open-sidepanel-btn').innerHTML = `${svgIcon('panelRight', 14)}<span>Abrir Side Panel</span>`;
  document.getElementById('analyze-btn').innerHTML = `${svgIcon('zap', 14)}<span>Analizar</span>`;
  document.querySelectorAll('.eye-btn[data-target]').forEach((btn) => {
    const input = document.getElementById(btn.dataset.target);
    const showing = input?.type === 'text';
    btn.innerHTML = svgIcon(showing ? 'eyeOff' : 'eye', 14);
    btn.title = showing ? 'Ocultar' : 'Mostrar';
  });
}

function renderEnginePills(state) {
  const container = document.getElementById('engine-pills');
  container.innerHTML = '';
  let activeCount = 0;

  for (const id of ENGINE_ORDER) {
    const meta = ENGINES[id];
    const hasKey =
      meta.requiresKey === 'geminiApiKey' ? state.hasGeminiKey : state.hasTypesafeKey;
    const enabled = Boolean(state.settings?.engines?.[id]);
    const ready = hasKey && enabled;
    if (ready) activeCount++;

    const pill = document.createElement('span');
    pill.className = `dot-pill ${ready ? 'ready' : ''}`;
    pill.textContent = id === 'geminiDecision' ? 'D1' : id === 'typesafeJev' ? 'Jev' : 'H4';
    pill.title = `${meta.label}: ${ready ? 'Activo' : hasKey ? 'Desactivado' : 'Sin API Key'}`;
    if (ready) {
      pill.style.borderColor = meta.color;
      pill.style.background = `${meta.color}26`;
    }
    container.appendChild(pill);
  }

  const host = state.hostname || 'Pestaña activa';
  document.getElementById('host-label').textContent = `${host} · ${activeCount} ${activeCount === 1 ? 'motor' : 'motores'}`;
}

function renderState(state) {
  currentState = state;

  const floatingBtn = document.getElementById('toggle-floating-btn');
  const visible = state.settings?.floatingVisible !== false && state.settings?.uiMode !== 'sidepanel';
  floatingBtn.textContent = `Flotante: ${visible ? 'ON' : 'OFF'}`;

  document.querySelectorAll('#ui-mode-group button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === state.settings?.uiMode);
  });

  document.getElementById('gemini-key').value = state.secrets?.geminiApiKey || '';
  document.getElementById('typesafe-key').value = state.secrets?.typesafeApiKey || '';
  renderEnginePills(state);
}

async function init() {
  renderStaticIcons();
  const state = await chrome.runtime.sendMessage({ type: MSG.GET_FULL_SETTINGS });
  if (state?.ok) {
    renderState(state);
  }

  document.getElementById('open-sidepanel-btn').addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.windowId != null) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
    }
  });

  document.getElementById('analyze-btn').addEventListener('click', async () => {
    const btn = document.getElementById('analyze-btn');
    btn.disabled = true;
    btn.innerHTML = `${svgIcon('refresh', 14)}<span>Analizando...</span>`;
    try {
      await chrome.runtime.sendMessage({ type: MSG.ANALYZE_TAB });
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${svgIcon('zap', 14)}<span>Analizar</span>`;
    }
  });

  document.getElementById('toggle-floating-btn').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: MSG.TOGGLE_FLOATING });
    if (res?.ok && currentState) {
      currentState.settings.floatingVisible = res.floatingVisible;
      renderState(currentState);
    }
  });

  document.querySelectorAll('#ui-mode-group button').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mode = btn.dataset.mode;
      const res = await chrome.runtime.sendMessage({
        type: MSG.SAVE_SETTINGS,
        settings: { uiMode: mode },
      });
      if (res?.ok && currentState) {
        currentState.settings = res.settings;
        renderState(currentState);
      }
    });
  });

  document.querySelectorAll('.eye-btn[data-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      const isPass = input.type === 'password';
      input.type = isPass ? 'text' : 'password';
      btn.innerHTML = svgIcon(isPass ? 'eyeOff' : 'eye', 14);
      btn.title = isPass ? 'Ocultar' : 'Mostrar';
    });
  });

  async function runPopupKeyTest(provider, btnId, msgId, inputId) {
    const btn = document.getElementById(btnId);
    const msgEl = document.getElementById(msgId);
    btn.disabled = true;
    btn.textContent = '...';
    msgEl.className = 'test-status';
    msgEl.classList.remove('hidden');
    msgEl.innerHTML = `${svgIcon('refresh', 12)}<span>Comprobando...</span>`;

    try {
      const mode = document.getElementById('popup-test-mode')?.value || 'key';
      const res = await chrome.runtime.sendMessage({
        type: MSG.TEST_API_KEY,
        provider,
        mode,
        apiKey: document.getElementById(inputId).value.trim(),
      });
      const cls = !res?.ok ? 'err' : res.warning ? 'warn' : 'ok';
      const icon = !res?.ok ? 'xCircle' : res.warning ? 'alertTriangle' : 'checkCircle';
      msgEl.className = `test-status ${cls}`;
      msgEl.innerHTML = `${svgIcon(icon, 12)}<span>${escapeHtml(res?.message || 'Sin respuesta')}</span>`;
    } catch (err) {
      msgEl.className = 'test-status err';
      msgEl.innerHTML = `${svgIcon('xCircle', 12)}<span>${escapeHtml(err?.message || 'Error')}</span>`;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Probar';
    }
  }

  document.getElementById('test-gemini-btn').addEventListener('click', () => {
    runPopupKeyTest('gemini', 'test-gemini-btn', 'gemini-test-msg', 'gemini-key');
  });

  document.getElementById('test-jev-btn').addEventListener('click', () => {
    runPopupKeyTest('jev', 'test-jev-btn', 'jev-test-msg', 'typesafe-key');
  });

  document.getElementById('save-keys-btn').addEventListener('click', async () => {
    const geminiApiKey = document.getElementById('gemini-key').value.trim();
    const typesafeApiKey = document.getElementById('typesafe-key').value.trim();
    const res = await chrome.runtime.sendMessage({
      type: MSG.SAVE_SETTINGS,
      secrets: { geminiApiKey, typesafeApiKey },
    });
    const feedback = document.getElementById('save-feedback');
    if (res?.ok && currentState) {
      currentState.hasGeminiKey = res.hasGeminiKey;
      currentState.hasTypesafeKey = res.hasTypesafeKey;
      currentState.secrets = { geminiApiKey, typesafeApiKey };
      renderState(currentState);
      feedback.innerHTML = `${svgIcon('check', 13)}<span>Guardado</span>`;
      setTimeout(() => {
        feedback.innerHTML = '';
      }, 2200);
    } else {
      feedback.textContent = 'Error al guardar';
    }
  });
}

init();
