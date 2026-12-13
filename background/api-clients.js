const RETRY_DELAYS_MS = [1000, 2000];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clampProb(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function formatHttpError(status, detail) {
  const suffix = detail ? `: ${detail.slice(0, 180)}` : '';
  if (status === 400) return `Petición inválida (400)${suffix}`;
  if (status === 401) return `API Key no válida o no autorizada (401)${suffix}`;
  if (status === 403) return `Acceso denegado (403)${suffix}`;
  if (status === 404) return `Endpoint o modelo no encontrado (404)${suffix}`;
  if (status === 429) return `Límite de peticiones alcanzado (429)${suffix}`;
  if (status >= 500) return `Error del servidor remoto (${status})${suffix}`;
  return `Error HTTP ${status}${suffix}`;
}

/**
 * Fetch wrapper with timeout and bounded retries on network errors, 429, and 5xx.
 */
export async function fetchWithRetry(url, init, { maxRetries = 2, timeoutMs = 25000 } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);

      if (response.ok) {
        return await response.json();
      }

      const rawText = await response.text().catch(() => '');
      let detail = rawText;
      try {
        const parsed = JSON.parse(rawText);
        detail = parsed?.error?.message || parsed?.message || rawText;
      } catch {
        // Keep rawText
      }

      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === maxRetries) {
        throw new Error(formatHttpError(response.status, detail));
      }
      lastError = new Error(formatHttpError(response.status, detail));
    } catch (err) {
      clearTimeout(timer);
      const isAbort = err?.name === 'AbortError';
      const msg = isAbort ? 'Tiempo de espera agotado al conectar con la API' : (err?.message || 'Error de red');
      const isNonRetryableHttp = /^Petición inválida|^API Key|^Acceso denegado|^Endpoint/.test(msg);
      if (isNonRetryableHttp || attempt === maxRetries) {
        throw new Error(msg);
      }
      lastError = new Error(msg);
    }

    await sleep(RETRY_DELAYS_MS[attempt] ?? 2000);
  }
  throw lastError || new Error('Error de red inesperado');
}

function buildQuestionPromptText(questionData) {
  const lines = [];
  if (questionData.pageTitle) {
    lines.push(`Contexto de la página: ${questionData.pageTitle}`);
  }
  lines.push('Pregunta / Enunciado:');
  lines.push(questionData.questionText || '(Sin texto de enunciado visible; revisa la captura si está disponible)');
  lines.push('');
  lines.push('Opciones disponibles:');
  for (const opt of questionData.options || []) {
    lines.push(`- ${opt.id}: ${opt.text}`);
  }
  return lines.join('\n');
}

function buildCriteriaMap(options) {
  const criteria = {};
  for (const opt of options || []) {
    criteria[opt.id] = opt.text;
  }
  return criteria;
}

function buildNoulQuestions(options, questionText, criteriaStyle = 'gemini') {
  const questions = {};
  const criteria =
    criteriaStyle === 'gemini'
      ? {
          true_description: 'Esta opción es correcta según el enunciado y debe seleccionarse.',
          false_description: 'Esta opción es incorrecta o no aplica según el enunciado.',
        }
      : {
          true: 'Esta opción es correcta según el enunciado y debe seleccionarse.',
          false: 'Esta opción es incorrecta o no aplica según el enunciado.',
        };

  for (const opt of options || []) {
    questions[opt.id] = {
      type: 'noul',
      instructions: `En la pregunta "${(questionText || '').slice(0, 300)}", ¿la opción "${opt.text}" es una respuesta correcta que debe marcarse?`,
      criteria,
    };
  }
  return questions;
}

// ---------------------------------------------------------------------------
// Gemini Decision 1 (POST /v1beta/decisions)
// ---------------------------------------------------------------------------

export function buildGeminiDecisionPayload(questionData, screenshotBase64 = null) {
  const textInput = buildQuestionPromptText(questionData);
  const input = screenshotBase64
    ? [
        { type: 'text', text: textInput },
        { type: 'image', data: screenshotBase64, mime_type: 'image/jpeg' },
      ]
    : textInput;

  const isMulti = questionData.mode === 'noul';
  const questions = isMulti
    ? buildNoulQuestions(questionData.options, questionData.questionText, 'gemini')
    : {
        main: {
          type: 'choice',
          instructions:
            'Selecciona exactamente la opción correcta que responde a la pregunta basándote en el texto y/o imagen.',
          criteria: buildCriteriaMap(questionData.options),
        },
      };

  return {
    model: 'gemini-decision-1',
    input,
    questions,
  };
}

export function parseDecisionStyleAnswers(raw, options, mode, engineId) {
  const answers = raw?.answers || {};
  const probabilities = {};

  if (mode === 'noul') {
    const selectedIds = [];
    const confidences = [];
    for (const opt of options || []) {
      const ans = answers[opt.id];
      const prob = clampProb(ans?.noul ?? 0);
      probabilities[opt.id] = prob;
      if (prob >= 0.5) {
        selectedIds.push(opt.id);
      }
      confidences.push(clampProb(ans?.confidence ?? Math.max(prob, 1 - prob)));
    }
    const confidence = confidences.length ? Math.min(...confidences) : 0;
    return {
      engineId,
      ok: true,
      selectedIds,
      probabilities,
      confidence,
      reasoning: null,
    };
  }

  const main = answers.main;
  if (!main) {
    throw new Error('La respuesta de la API no contiene answers.main');
  }
  const rawProbs = main.probabilities || {};
  for (const opt of options || []) {
    probabilities[opt.id] = clampProb(rawProbs[opt.id] ?? 0);
  }
  let choiceId = main.choice;
  if (!choiceId || !(choiceId in probabilities)) {
    choiceId = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  }
  const confidence = clampProb(main.confidence ?? probabilities[choiceId] ?? 0);

  return {
    engineId,
    ok: true,
    selectedIds: choiceId ? [choiceId] : [],
    probabilities,
    confidence,
    reasoning: null,
  };
}

export function parseGeminiDecisionResponse(raw, options, mode) {
  return parseDecisionStyleAnswers(raw, options, mode, 'geminiDecision');
}

// ---------------------------------------------------------------------------
// TypeSafe AI Jev (POST /v1/systemone or /api/v1/decide)
// ---------------------------------------------------------------------------

export function resolveTypesafeUrl(apiKey, customEndpoint) {
  const key = String(apiKey || '').trim();
  if (key.startsWith('jv_live_')) {
    return 'https://jevtypesafeai.com/api/v1/decide';
  }
  const trimmed = String(customEndpoint || '').trim();
  return trimmed || 'https://api.typesafe.ai/v1/systemone';
}

export function resolveJevConfig(apiKey, settings = {}, hasImage = false) {
  const key = String(apiKey || '').trim();
  const customModel = String(settings.jevModel || '').trim();
  let provider = settings.jevProvider || 'auto';

  if (provider === 'auto') {
    if (key.startsWith('sk-or-')) {
      provider = 'openrouter';
    } else if (key.startsWith('vck_')) {
      provider = 'vercel';
    } else {
      provider = 'typesafe';
    }
  }

  if (provider === 'openrouter') {
    return {
      provider: 'openrouter',
      url: 'https://openrouter.ai/api/alpha/decisions',
      model: customModel || 'typesafe/jev-1.14',
      supportsImageAssets: false,
    };
  }

  if (provider === 'vercel') {
    return {
      provider: 'vercel',
      url: 'https://ai-gateway.vercel.sh/typesafe/v1/systemone',
      model: customModel || 'typesafe-ai/jev',
      supportsImageAssets: false,
    };
  }

  return {
    provider: 'typesafe',
    url: resolveTypesafeUrl(key, settings.typesafeEndpoint),
    model: customModel || (hasImage ? 'jev-1.14' : 'jev-latest'),
    supportsImageAssets: true,
  };
}

export function buildTypesafeJevPayload(questionData, screenshotBase64 = null, jevConfig = null) {
  const supportsImageAssets = jevConfig ? Boolean(jevConfig.supportsImageAssets) : true;
  const attachImg = Boolean(screenshotBase64 && supportsImageAssets);
  const baseText = buildQuestionPromptText(questionData);
  const state = attachImg
    ? `${baseText}\n\nCaptura de pantalla adjunta: \`screenshot\``
    : baseText;

  const isMulti = questionData.mode === 'noul';
  const questions = isMulti
    ? buildNoulQuestions(questionData.options, questionData.questionText, 'typesafe')
    : {
        main: {
          type: 'choice',
          instructions:
            'Selecciona exactamente la opción correcta que responde a la pregunta basándote en el estado y/o imagen.',
          criteria: buildCriteriaMap(questionData.options),
        },
      };

  const payload = {
    model: jevConfig?.model || (attachImg ? 'jev-1.14' : 'jev-latest'),
    state,
    questions,
  };

  if (attachImg) {
    payload.assets = { screenshot: screenshotBase64 };
  }

  return payload;
}

export function parseTypesafeJevResponse(raw, options, mode) {
  return parseDecisionStyleAnswers(raw, options, mode, 'typesafeJev');
}

// ---------------------------------------------------------------------------
// Gemini 4 Hydrogen (POST /v1/interactions with structured JSON output)
// ---------------------------------------------------------------------------

const STRUCTURED_DECISION_SCHEMA = {
  type: 'object',
  properties: {
    selected_ids: {
      type: 'array',
      items: { type: 'string' },
    },
    option_scores: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          probability: { type: 'number' },
        },
        required: ['id', 'probability'],
      },
    },
    confidence: { type: 'number' },
    reasoning: { type: 'string' },
  },
  required: ['selected_ids', 'option_scores', 'confidence', 'reasoning'],
};

function buildStructuredDecisionPrompt(questionData) {
  const isMulti = questionData.mode === 'noul';
  return [
    'Eres un asistente académico experto y riguroso.',
    isMulti
      ? 'Esta pregunta es de SELECCIÓN MÚLTIPLE (pueden ser correctas una, varias o todas las opciones).'
      : 'Esta pregunta es de OPCIÓN ÚNICA (solo exactamente una opción es correcta).',
    'Analiza el enunciado, resuelve cualquier cálculo o razonamiento paso a paso internamente, y devuelve EXCLUSIVAMENTE un objeto JSON válido con las claves: selected_ids, option_scores, confidence y reasoning.',
    'Reglas:',
    '- Usa exactamente los IDs de opción proporcionados (ej. "opt_0", "opt_1", ...).',
    '- En option_scores incluye todas las opciones como { "id": "...", "probability": 0.0..1.0 }.',
    isMulti
      ? '- En selección múltiple, cada probabilidad representa la probabilidad independiente de que esa opción sea correcta (0 a 1), y selected_ids contiene todas las opciones con probabilidad >= 0.5.'
      : '- En opción única, las probabilidades de option_scores deben sumar aproximadamente 1.0 y selected_ids debe tener un único elemento (el de mayor probabilidad).',
    '- confidence debe estar entre 0 y 1 reflejando tu certeza sobre selected_ids.',
    '- reasoning debe ser una explicación breve y clara en español (máximo 3 frases).',
    '',
    buildQuestionPromptText(questionData),
  ].join('\n');
}

export function buildGeminiHydrogenPayload(
  questionData,
  screenshotBase64 = null,
  modelId = 'gemini-4-hydrogen'
) {
  const resolvedModel = String(modelId || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';
  const prompt = buildStructuredDecisionPrompt(questionData);

  const input = screenshotBase64
    ? [
        { type: 'text', text: prompt },
        { type: 'image', data: screenshotBase64, mime_type: 'image/jpeg' },
      ]
    : prompt;

  return {
    model: resolvedModel,
    store: false,
    input,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: STRUCTURED_DECISION_SCHEMA,
    },
  };
}

function extractInteractionJsonText(raw) {
  if (typeof raw?.output_text === 'string' && raw.output_text.trim()) {
    return raw.output_text;
  }

  const steps = Array.isArray(raw?.steps) ? raw.steps : [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      const texts = step.content
        .filter((c) => c?.type === 'text' && typeof c.text === 'string')
        .map((c) => c.text);
      if (texts.length) return texts.join('\n');
    }
  }

  const outputs = Array.isArray(raw?.outputs) ? raw.outputs : [];
  for (let i = outputs.length - 1; i >= 0; i--) {
    if (typeof outputs[i]?.text === 'string' && outputs[i].text.trim()) {
      return outputs[i].text;
    }
  }

  throw new Error('Gemini 4 Hydrogen no devolvió texto JSON en la respuesta');
}

export function parseStructuredModelJson(rawText, options, mode, engineId) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '');
  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned);

  const validIds = new Set((options || []).map((o) => o.id));
  const probabilities = {};
  for (const opt of options || []) {
    probabilities[opt.id] = 0;
  }

  for (const entry of parsed.option_scores || []) {
    if (entry && validIds.has(entry.id)) {
      probabilities[entry.id] = clampProb(entry.probability);
    }
  }

  if (mode !== 'noul') {
    const total = Object.values(probabilities).reduce((acc, v) => acc + v, 0);
    if (total > 0) {
      for (const id of Object.keys(probabilities)) {
        probabilities[id] = probabilities[id] / total;
      }
    }
  }

  let selectedIds = (parsed.selected_ids || []).filter((id) => validIds.has(id));
  if (mode !== 'noul') {
    if (selectedIds.length === 0) {
      const top = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0]?.[0];
      if (top) selectedIds = [top];
    } else if (selectedIds.length > 1) {
      selectedIds = [selectedIds[0]];
    }
  } else if (selectedIds.length === 0) {
    selectedIds = Object.entries(probabilities)
      .filter(([, p]) => p >= 0.5)
      .map(([id]) => id);
  }

  const fallbackConf = selectedIds.length
    ? Math.max(...selectedIds.map((id) => probabilities[id] ?? 0))
    : 0;
  const confidence = clampProb(parsed.confidence ?? fallbackConf);

  return {
    engineId,
    ok: true,
    selectedIds,
    probabilities,
    confidence,
    reasoning: typeof parsed.reasoning === 'string' ? parsed.reasoning.trim() : null,
  };
}

export function parseGeminiHydrogenResponse(raw, options, mode) {
  const rawText = extractInteractionJsonText(raw);
  return parseStructuredModelJson(rawText, options, mode, 'geminiHydrogen');
}

// ---------------------------------------------------------------------------
// Chrome Built-in AI — Gemini Nano (LanguageModel API, 100% local / free)
// ---------------------------------------------------------------------------

async function callChromeNano(questionData) {
  const LM = globalThis.LanguageModel;
  if (!LM) {
    throw new Error('LanguageModel API (Chrome Nano) no disponible en este navegador.');
  }

  const availability = await LM.availability({
    expectedInputs: [{ type: 'text' }],
    expectedOutputs: [{ type: 'text' }],
  });
  if (availability === 'unavailable') {
    throw new Error('Gemini Nano no está disponible en este dispositivo.');
  }

  const session = await LM.create({
    expectedInputs: [{ type: 'text' }],
    expectedOutputs: [{ type: 'text' }],
  });

  try {
    const prompt = buildStructuredDecisionPrompt(questionData);
    let rawText;
    try {
      rawText = await session.prompt(prompt, {
        responseConstraint: STRUCTURED_DECISION_SCHEMA,
      });
    } catch {
      rawText = await session.prompt(prompt);
    }
    return parseStructuredModelJson(rawText, questionData.options, questionData.mode, 'chromeNano');
  } finally {
    session.destroy?.();
  }
}

// ---------------------------------------------------------------------------
// Ollama Local (POST http://localhost:11434/api/chat, 100% local / free)
// ---------------------------------------------------------------------------

export function buildOllamaPayload(
  questionData,
  screenshotBase64 = null,
  modelId = 'gemma3:4b'
) {
  const resolvedModel = String(modelId || 'gemma3:4b').trim() || 'gemma3:4b';
  const prompt = buildStructuredDecisionPrompt(questionData);
  const message = {
    role: 'user',
    content: prompt,
  };
  if (screenshotBase64) {
    message.images = [screenshotBase64];
  }
  return {
    model: resolvedModel,
    stream: false,
    format: STRUCTURED_DECISION_SCHEMA,
    messages: [message],
  };
}

export function parseOllamaResponse(raw, options, mode) {
  const rawText = raw?.message?.content || raw?.response || '';
  if (!String(rawText).trim()) {
    throw new Error('Ollama no devolvió contenido en la respuesta.');
  }
  return parseStructuredModelJson(rawText, options, mode, 'ollamaLocal');
}

async function postLocalChatWithVisionFallback(url, buildPayload, screenshotBase64, parseFn) {
  const send = (img) =>
    fetchWithRetry(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload(img)),
      },
      { maxRetries: 0, timeoutMs: 120000 }
    );

  try {
    return parseFn(await send(screenshotBase64));
  } catch (err) {
    const msg = String(err?.message || '');
    if (screenshotBase64 && /image|vision|multimodal/i.test(msg)) {
      return parseFn(await send(null));
    }
    throw err;
  }
}

async function callOllamaLocal(questionData, screenshotBase64, settings) {
  const baseUrl = String(settings.ollamaUrl || 'http://localhost:11434')
    .trim()
    .replace(/\/+$/, '');
  try {
    return await postLocalChatWithVisionFallback(
      `${baseUrl}/api/chat`,
      (img) => buildOllamaPayload(questionData, img, settings.ollamaModel),
      screenshotBase64,
      (raw) => parseOllamaResponse(raw, questionData.options, questionData.mode)
    );
  } catch (err) {
    const msg = String(err?.message || '');
    if (/\b403\b/.test(msg)) {
      throw new Error(
        'Acceso denegado (403 CORS). Ejecuta en PowerShell: setx OLLAMA_ORIGINS "*" y reinicia Ollama.'
      );
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// LM Studio Local (OpenAI-compatible /v1/chat/completions, 100% local / free)
// ---------------------------------------------------------------------------

export function buildLmStudioPayload(
  questionData,
  screenshotBase64 = null,
  modelId = ''
) {
  const prompt = buildStructuredDecisionPrompt(questionData);
  const content = screenshotBase64
    ? [
        { type: 'text', text: prompt },
        {
          type: 'image_url',
          image_url: { url: `data:image/jpeg;base64,${screenshotBase64}` },
        },
      ]
    : prompt;

  return {
    model: String(modelId || '').trim() || 'local-model',
    temperature: 0.1,
    messages: [{ role: 'user', content }],
    response_format: {
      type: 'json_schema',
      json_schema: {
        name: 'abde_decision',
        schema: STRUCTURED_DECISION_SCHEMA,
      },
    },
  };
}

export function parseLmStudioResponse(raw, options, mode) {
  const rawText = raw?.choices?.[0]?.message?.content || raw?.choices?.[0]?.text || '';
  if (!String(rawText).trim()) {
    throw new Error('LM Studio no devolvió contenido en la respuesta.');
  }
  return parseStructuredModelJson(rawText, options, mode, 'lmStudio');
}

async function callLmStudio(questionData, screenshotBase64, settings) {
  const baseUrl = String(settings.lmStudioUrl || 'http://localhost:1234')
    .trim()
    .replace(/\/+$/, '');
  return postLocalChatWithVisionFallback(
    `${baseUrl}/v1/chat/completions`,
    (img) => buildLmStudioPayload(questionData, img, settings.lmStudioModel),
    screenshotBase64,
    (raw) => parseLmStudioResponse(raw, questionData.options, questionData.mode)
  );
}

// ---------------------------------------------------------------------------
// Parallel execution orchestrator
// ---------------------------------------------------------------------------

async function callSingleEngine(engineId, questionData, screenshotBase64, secrets, settings) {
  const started = Date.now();
  try {
    let result;
    if (engineId === 'geminiDecision') {
      const apiKey = String(secrets.geminiApiKey || '').trim();
      if (!apiKey) throw new Error('Falta GEMINI_API_KEY');
      const payload = buildGeminiDecisionPayload(questionData, screenshotBase64);
      const raw = await fetchWithRetry('https://generativelanguage.googleapis.com/v1beta/decisions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
      });
      result = parseGeminiDecisionResponse(raw, questionData.options, questionData.mode);
    } else if (engineId === 'typesafeJev') {
      const apiKey = String(secrets.typesafeApiKey || '').trim();
      if (!apiKey) throw new Error('Falta TYPESAFE_API_KEY');
      const jevConfig = resolveJevConfig(apiKey, settings, Boolean(screenshotBase64));
      const payload = buildTypesafeJevPayload(questionData, screenshotBase64, jevConfig);
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      };
      if (screenshotBase64 && jevConfig.supportsImageAssets) {
        headers['TypeSafe-Danger-Zone-Images'] = 'true';
      }
      const raw = await fetchWithRetry(jevConfig.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      result = parseTypesafeJevResponse(raw, questionData.options, questionData.mode);
    } else if (engineId === 'geminiHydrogen') {
      const apiKey = String(secrets.geminiApiKey || '').trim();
      if (!apiKey) throw new Error('Falta GEMINI_API_KEY');
      const payload = buildGeminiHydrogenPayload(
        questionData,
        screenshotBase64,
        settings.geminiReasoningModel
      );
      const raw = await fetchWithRetry('https://generativelanguage.googleapis.com/v1/interactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
      });
      result = parseGeminiHydrogenResponse(raw, questionData.options, questionData.mode);
    } else if (engineId === 'chromeNano') {
      result = await callChromeNano(questionData);
    } else if (engineId === 'ollamaLocal') {
      result = await callOllamaLocal(questionData, screenshotBase64, settings);
    } else if (engineId === 'lmStudio') {
      result = await callLmStudio(questionData, screenshotBase64, settings);
    } else {
      throw new Error(`Motor desconocido: ${engineId}`);
    }

    return { ...result, latencyMs: Date.now() - started };
  } catch (err) {
    return {
      engineId,
      ok: false,
      error: err?.message || 'Error desconocido',
      latencyMs: Date.now() - started,
    };
  }
}

export async function runEnginesInParallel({
  activeEngines,
  questionData,
  screenshotBase64 = null,
  secrets = {},
  settings = {},
  onEngineComplete = null,
}) {
  const list = [...(activeEngines || [])];
  const pending = new Set(list);
  const completed = [];

  await Promise.all(
    list.map(async (engineId) => {
      let res;
      try {
        res = await callSingleEngine(engineId, questionData, screenshotBase64, secrets, settings);
      } catch (err) {
        res = {
          engineId,
          ok: false,
          error: err?.message || 'Fallo inesperado',
          latencyMs: null,
        };
      }
      pending.delete(engineId);
      completed.push(res);
      if (typeof onEngineComplete === 'function') {
        try {
          await onEngineComplete({
            completed: [...completed],
            pending: [...pending],
          });
        } catch {
          // Non-fatal UI notification error
        }
      }
    })
  );

  return completed;
}

// ---------------------------------------------------------------------------
// Preload / warm-up for enabled local models on startup or toggle
// ---------------------------------------------------------------------------

export async function warmupLocalModels(settings = {}) {
  const tasks = [];

  if (settings.engines?.chromeNano && globalThis.LanguageModel) {
    tasks.push(
      (async () => {
        try {
          const avail = await globalThis.LanguageModel.availability({
            expectedInputs: [{ type: 'text' }],
            expectedOutputs: [{ type: 'text' }],
          });
          if (avail !== 'unavailable') {
            const session = await globalThis.LanguageModel.create({
              expectedInputs: [{ type: 'text' }],
              expectedOutputs: [{ type: 'text' }],
            });
            session.destroy?.();
          }
        } catch {
          // Ignore warm-up failures when local model isn't ready
        }
      })()
    );
  }

  if (settings.engines?.ollamaLocal) {
    tasks.push(
      (async () => {
        try {
          const baseUrl = String(settings.ollamaUrl || 'http://localhost:11434')
            .trim()
            .replace(/\/+$/, '');
          await fetchWithRetry(
            `${baseUrl}/api/generate`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                model: String(settings.ollamaModel || 'gemma3:4b').trim() || 'gemma3:4b',
                keep_alive: '15m',
              }),
            },
            { maxRetries: 0, timeoutMs: 15000 }
          );
        } catch {
          // Ignore if Ollama is offline
        }
      })()
    );
  }

  if (settings.engines?.lmStudio) {
    tasks.push(
      (async () => {
        try {
          const baseUrl = String(settings.lmStudioUrl || 'http://localhost:1234')
            .trim()
            .replace(/\/+$/, '');
          await fetchWithRetry(
            `${baseUrl}/v1/models`,
            { method: 'GET' },
            { maxRetries: 0, timeoutMs: 5000 }
          );
        } catch {
          // Ignore if LM Studio server is offline
        }
      })()
    );
  }

  await Promise.allSettled(tasks);
}

// ---------------------------------------------------------------------------
// API key verification helpers (0 inference tokens for Gemini/OpenRouter/Vercel)
// ---------------------------------------------------------------------------

export async function testGeminiApiKey(
  apiKey,
  reasoningModel = 'gemini-4-hydrogen',
  mode = 'key'
) {
  const key = String(apiKey || '').trim();
  if (!key) {
    return { ok: false, warning: false, message: 'Introduce una GEMINI_API_KEY primero.' };
  }

  const targetReasoning = String(reasoningModel || 'gemini-4-hydrogen').trim() || 'gemini-4-hydrogen';

  if (mode === 'live') {
    const timed = async (fn) => {
      const t0 = Date.now();
      try {
        await fn();
        return { ok: true, ms: Date.now() - t0 };
      } catch (err) {
        return { ok: false, ms: Date.now() - t0, error: err?.message || 'Error' };
      }
    };

    const [d1, h4] = await Promise.all([
      timed(() =>
        fetchWithRetry(
          'https://generativelanguage.googleapis.com/v1beta/decisions',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': key,
            },
            body: JSON.stringify({
              model: 'gemini-decision-1',
              input: '2 + 2 = 4',
              questions: {
                ping: {
                  type: 'noul',
                  instructions: '¿La igualdad es verdadera?',
                  criteria: { true_description: 'Sí', false_description: 'No' },
                },
              },
            }),
          },
          { maxRetries: 0, timeoutMs: 12000 }
        )
      ),
      timed(() =>
        fetchWithRetry(
          'https://generativelanguage.googleapis.com/v1/interactions',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': key,
            },
            body: JSON.stringify({
              model: targetReasoning,
              store: false,
              input: 'Responde únicamente OK.',
            }),
          },
          { maxRetries: 0, timeoutMs: 15000 }
        )
      ),
    ]);

    const d1Msg = d1.ok ? `Decision 1: OK (${d1.ms}ms)` : `Decision 1: ${d1.error}`;
    const h4Msg = h4.ok ? `${targetReasoning}: OK (${h4.ms}ms)` : `${targetReasoning}: ${h4.error}`;

    return {
      ok: d1.ok || h4.ok,
      warning: d1.ok !== h4.ok,
      engineResults: {
        geminiDecision: { ok: d1.ok, error: d1.error || null },
        geminiHydrogen: { ok: h4.ok, error: h4.error || null },
      },
      message: `${d1Msg} · ${h4Msg}`,
    };
  }

  try {
    const data = await fetchWithRetry(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200',
      {
        method: 'GET',
        headers: { 'x-goog-api-key': key },
      },
      { maxRetries: 1, timeoutMs: 12000 }
    );

    const names = new Set(
      (data?.models || []).map((m) => String(m?.name || '').replace(/^models\//, ''))
    );

    const hasDecision1 = names.has('gemini-decision-1');
    const hasReasoning = names.has(targetReasoning);
    const parts = [
      `Clave válida (${names.size} modelos)`,
      `Decision 1: ${hasDecision1 ? 'OK' : 'no listado'}`,
      `${targetReasoning}: ${hasReasoning ? 'OK' : 'no listado'}`,
    ];

    return {
      ok: true,
      warning: !hasDecision1 || !hasReasoning,
      foundModels: { decision1: hasDecision1, reasoning: hasReasoning },
      totalModels: names.size,
      engineResults: {
        geminiDecision: { ok: true, warning: !hasDecision1, error: null },
        geminiHydrogen: { ok: true, warning: !hasReasoning, error: null },
      },
      message: parts.join(' · '),
    };
  } catch (err) {
    return { ok: false, warning: false, message: err?.message || 'Error al verificar Gemini' };
  }
}

export async function testJevApiKey(apiKey, settings = {}, mode = 'key') {
  const key = String(apiKey || '').trim();
  if (!key) {
    return { ok: false, warning: false, message: 'Introduce una API Key para Jev primero.' };
  }

  const cfg = resolveJevConfig(key, settings, false);

  try {
    if (mode !== 'live' && cfg.provider === 'openrouter') {
      const data = await fetchWithRetry(
        'https://openrouter.ai/api/v1/auth/key',
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${key}` },
        },
        { maxRetries: 1, timeoutMs: 12000 }
      );
      const info = data?.data || {};
      const tier = info.is_free_tier ? 'capa gratuita' : 'cuenta con saldo';
      const limit =
        info.limit_remaining != null ? ` · restante: $${Number(info.limit_remaining).toFixed(2)}` : '';
      return {
        ok: true,
        warning: false,
        provider: 'openrouter',
        message: `OpenRouter OK (${tier}${limit}) · modelo ${cfg.model}`,
      };
    }

    if (mode !== 'live' && cfg.provider === 'vercel') {
      const data = await fetchWithRetry(
        'https://ai-gateway.vercel.sh/v1/credits',
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${key}` },
        },
        { maxRetries: 1, timeoutMs: 12000 }
      );
      const balance = data?.balance != null ? ` · saldo: $${Number(data.balance).toFixed(2)}` : '';
      return {
        ok: true,
        warning: false,
        provider: 'vercel',
        message: `Vercel AI Gateway OK${balance} · modelo ${cfg.model}`,
      };
    }

    const t0 = Date.now();
    await fetchWithRetry(
      cfg.url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: cfg.model,
          state: '2 + 2 = 4',
          questions: {
            ping: {
              type: 'noul',
              instructions: 'Is this equation true?',
              criteria: { true: 'Correct equation', false: 'Incorrect equation' },
            },
          },
        }),
      },
      { maxRetries: 0, timeoutMs: 12000 }
    );

    return {
      ok: true,
      warning: false,
      provider: cfg.provider,
      engineResults: {
        typesafeJev: { ok: true, error: null },
      },
      message: `[${cfg.provider}] Prueba real OK (${Date.now() - t0}ms) · modelo ${cfg.model}`,
    };
  } catch (err) {
    const errText = `[${cfg.provider}] ${err?.message || 'Error al verificar Jev'}`;
    return {
      ok: false,
      warning: false,
      provider: cfg.provider,
      engineResults:
        mode === 'live' || cfg.provider === 'typesafe'
          ? { typesafeJev: { ok: false, error: errText } }
          : undefined,
      message: errText,
    };
  }
}

export async function testChromeNano(mode = 'key') {
  const LM = globalThis.LanguageModel;
  if (!LM) {
    const msg = 'LanguageModel API no disponible en esta versión de Chrome.';
    return {
      ok: false,
      warning: false,
      message: msg,
      engineResults: { chromeNano: { ok: false, error: msg } },
    };
  }

  try {
    const availability = await LM.availability({
      expectedInputs: [{ type: 'text' }],
      expectedOutputs: [{ type: 'text' }],
    });

    if (availability === 'unavailable') {
      const msg = 'Gemini Nano no está disponible en este dispositivo.';
      return {
        ok: false,
        warning: false,
        message: msg,
        engineResults: { chromeNano: { ok: false, error: msg } },
      };
    }

    if (mode !== 'live') {
      const warn = availability !== 'available';
      return {
        ok: true,
        warning: warn,
        message: `Chrome Nano: estado "${availability}"`,
        engineResults: { chromeNano: { ok: true, warning: warn, error: null } },
      };
    }

    const t0 = Date.now();
    const session = await LM.create({
      expectedInputs: [{ type: 'text' }],
      expectedOutputs: [{ type: 'text' }],
    });
    try {
      await session.prompt('Responde únicamente OK.');
    } finally {
      session.destroy?.();
    }

    return {
      ok: true,
      warning: false,
      message: `Chrome Nano Prueba real OK (${Date.now() - t0}ms)`,
      engineResults: { chromeNano: { ok: true, error: null } },
    };
  } catch (err) {
    const msg = err?.message || 'Error al comprobar Chrome Nano';
    return {
      ok: false,
      warning: false,
      message: msg,
      engineResults: mode === 'live' ? { chromeNano: { ok: false, error: msg } } : undefined,
    };
  }
}

export async function testOllamaLocal(settings = {}, mode = 'key') {
  const baseUrl = String(settings.ollamaUrl || 'http://localhost:11434')
    .trim()
    .replace(/\/+$/, '');
  const model = String(settings.ollamaModel || 'gemma3:4b').trim() || 'gemma3:4b';

  try {
    if (mode !== 'live') {
      const data = await fetchWithRetry(
        `${baseUrl}/api/tags`,
        { method: 'GET' },
        { maxRetries: 0, timeoutMs: 6000 }
      );
      const installed = (data?.models || []).map((m) => m.name);
      const found = installed.some(
        (name) => name === model || name.startsWith(`${model}:`)
      );
      return {
        ok: true,
        warning: !found,
        message: found
          ? `Ollama OK (${installed.length} modelos) · ${model} instalado`
          : `Ollama conectado, pero "${model}" no está en /api/tags (${installed.length} instalados)`,
        engineResults: { ollamaLocal: { ok: true, warning: !found, error: null } },
      };
    }

    const t0 = Date.now();
    await fetchWithRetry(
      `${baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          options: { num_predict: 8 },
          messages: [{ role: 'user', content: 'Responde solo OK.' }],
        }),
      },
      { maxRetries: 0, timeoutMs: 25000 }
    );

    return {
      ok: true,
      warning: false,
      message: `Ollama Prueba real OK (${Date.now() - t0}ms) · ${model}`,
      engineResults: { ollamaLocal: { ok: true, error: null } },
    };
  } catch (err) {
    const raw = err?.message || 'No se pudo conectar con Ollama';
    const msg = `Ollama (${baseUrl}): ${raw}. Si da 403/CORS, ejecuta en PowerShell: setx OLLAMA_ORIGINS "*" y reinicia Ollama.`;
    return {
      ok: false,
      warning: false,
      message: msg,
      engineResults: { ollamaLocal: { ok: false, error: msg } },
    };
  }
}

export async function testLmStudio(settings = {}, mode = 'key') {
  const baseUrl = String(settings.lmStudioUrl || 'http://localhost:1234')
    .trim()
    .replace(/\/+$/, '');
  const model = String(settings.lmStudioModel || '').trim() || 'local-model';

  try {
    if (mode !== 'live') {
      const data = await fetchWithRetry(
        `${baseUrl}/v1/models`,
        { method: 'GET' },
        { maxRetries: 0, timeoutMs: 6000 }
      );
      const list = (data?.data || []).map((m) => m.id);
      return {
        ok: true,
        warning: list.length === 0,
        message:
          list.length > 0
            ? `LM Studio OK · modelos cargados: ${list.slice(0, 3).join(', ')}`
            : 'LM Studio conectado, pero no hay ningún modelo cargado.',
        engineResults: { lmStudio: { ok: true, warning: list.length === 0, error: null } },
      };
    }

    const t0 = Date.now();
    await fetchWithRetry(
      `${baseUrl}/v1/chat/completions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          max_tokens: 8,
          temperature: 0,
          messages: [{ role: 'user', content: 'Responde solo OK.' }],
        }),
      },
      { maxRetries: 0, timeoutMs: 25000 }
    );

    return {
      ok: true,
      warning: false,
      message: `LM Studio Prueba real OK (${Date.now() - t0}ms)`,
      engineResults: { lmStudio: { ok: true, error: null } },
    };
  } catch (err) {
    const raw = err?.message || 'No se pudo conectar con LM Studio';
    const msg = `LM Studio (${baseUrl}): ${raw}. Activa el servidor local y CORS en LM Studio.`;
    return {
      ok: false,
      warning: false,
      message: msg,
      engineResults: { lmStudio: { ok: false, error: msg } },
    };
  }
}

export async function listLocalModels(provider, settings = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);

  try {
    if (provider === 'ollama') {
      const baseUrl = String(settings.ollamaUrl || 'http://localhost:11434')
        .trim()
        .replace(/\/+$/, '');
      const resp = await fetch(`${baseUrl}/api/tags`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!resp.ok) {
        return { ok: false, running: false, models: [], error: `HTTP ${resp.status}` };
      }
      const data = await resp.json();
      const models = (data?.models || []).map((m) => m.name).filter(Boolean);
      return { ok: true, running: true, models };
    }

    if (provider === 'lmStudio') {
      const baseUrl = String(settings.lmStudioUrl || 'http://localhost:1234')
        .trim()
        .replace(/\/+$/, '');
      const resp = await fetch(`${baseUrl}/v1/models`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!resp.ok) {
        return { ok: false, running: false, models: [], error: `HTTP ${resp.status}` };
      }
      const data = await resp.json();
      const models = (data?.data || []).map((m) => m.id).filter(Boolean);
      return { ok: true, running: true, models };
    }

    return { ok: false, running: false, models: [], error: 'Proveedor desconocido' };
  } catch (err) {
    const msg =
      err?.name === 'AbortError'
        ? 'Tiempo de espera agotado'
        : err?.message || 'Servidor no accesible';
    return { ok: false, running: false, models: [], error: msg };
  } finally {
    clearTimeout(timer);
  }
}
