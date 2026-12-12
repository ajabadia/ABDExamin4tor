import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, MAX_ACTIVE_ENGINES } from '../shared/constants.js';
import { computeConsensus } from '../shared/consensus.js';
import {
  buildGeminiDecisionPayload,
  buildGeminiHydrogenPayload,
  buildLmStudioPayload,
  buildOllamaPayload,
  buildTypesafeJevPayload,
  parseGeminiDecisionResponse,
  parseGeminiHydrogenResponse,
  parseLmStudioResponse,
  parseOllamaResponse,
  parseTypesafeJevResponse,
  resolveJevConfig,
  resolveTypesafeUrl,
} from '../background/api-clients.js';

const OPTIONS = [
  { id: 'opt_0', text: '401 Unauthorized' },
  { id: 'opt_1', text: '404 Not Found' },
  { id: 'opt_2', text: '429 Too Many Requests' },
  { id: 'opt_3', text: '502 Bad Gateway' },
];

function testConsensusHighThreeEngines() {
  const results = [
    {
      engineId: 'geminiDecision',
      ok: true,
      selectedIds: ['opt_2'],
      probabilities: { opt_0: 0.02, opt_1: 0.01, opt_2: 0.94, opt_3: 0.03 },
      confidence: 0.94,
      latencyMs: 180,
    },
    {
      engineId: 'typesafeJev',
      ok: true,
      selectedIds: ['opt_2'],
      probabilities: { opt_0: 0.04, opt_1: 0.02, opt_2: 0.91, opt_3: 0.03 },
      confidence: 0.91,
      latencyMs: 210,
    },
    {
      engineId: 'geminiHydrogen',
      ok: true,
      selectedIds: ['opt_2'],
      probabilities: { opt_0: 0.01, opt_1: 0.01, opt_2: 0.96, opt_3: 0.02 },
      confidence: 0.96,
      reasoning: 'HTTP 429 indica Too Many Requests.',
      latencyMs: 650,
    },
  ];

  const c = computeConsensus(results, OPTIONS, 80);
  assert.equal(c.status, 'consensus_high');
  assert.deepEqual(c.winningIds, ['opt_2']);
  assert.equal(c.partial, false);
  assert.equal(c.reasonings.length, 1);
  assert.equal(c.highlightMap.opt_2.color, '#3ca374');
  assert.equal(c.highlightMap.opt_2.badges.length, 3);

  const opt2 = c.optionBreakdown.find((o) => o.id === 'opt_2');
  assert.equal(opt2.isWinner, true);
  assert.equal(opt2.bars.length, 3);
  assert.deepEqual(
    opt2.bars.map((b) => b.engineId),
    ['geminiDecision', 'typesafeJev', 'geminiHydrogen']
  );
}

function testConsensusWeakBelowThreshold() {
  const results = [
    {
      engineId: 'geminiDecision',
      ok: true,
      selectedIds: ['opt_2'],
      probabilities: { opt_0: 0.05, opt_1: 0.05, opt_2: 0.86, opt_3: 0.04 },
      confidence: 0.86,
    },
    {
      engineId: 'typesafeJev',
      ok: true,
      selectedIds: ['opt_2'],
      probabilities: { opt_0: 0.18, opt_1: 0.1, opt_2: 0.64, opt_3: 0.08 },
      confidence: 0.64,
    },
  ];

  const c = computeConsensus(results, OPTIONS, 80);
  assert.equal(c.status, 'consensus_weak');
  assert.deepEqual(c.winningIds, ['opt_2']);
  assert.equal(c.highlightMap.opt_2.color, '#c99038');
}

function testDisagreementDifferentColors() {
  const results = [
    {
      engineId: 'geminiDecision',
      ok: true,
      selectedIds: ['opt_1'],
      probabilities: { opt_0: 0.1, opt_1: 0.78, opt_2: 0.08, opt_3: 0.04 },
      confidence: 0.78,
    },
    {
      engineId: 'typesafeJev',
      ok: true,
      selectedIds: ['opt_2'],
      probabilities: { opt_0: 0.05, opt_1: 0.1, opt_2: 0.81, opt_3: 0.04 },
      confidence: 0.81,
    },
  ];

  const c = computeConsensus(results, OPTIONS, 80);
  assert.equal(c.status, 'disagreement');
  assert.deepEqual(c.winningIds, []);
  assert.equal(c.highlightMap.opt_1.color, '#5b8def');
  assert.equal(c.highlightMap.opt_2.color, '#9b72cf');
}

function testPartialFailureAndSingleEngine() {
  const partialResults = [
    {
      engineId: 'geminiDecision',
      ok: true,
      selectedIds: ['opt_2'],
      probabilities: { opt_0: 0.02, opt_1: 0.02, opt_2: 0.93, opt_3: 0.03 },
      confidence: 0.93,
    },
    {
      engineId: 'typesafeJev',
      ok: false,
      error: 'Límite de peticiones alcanzado (429)',
    },
  ];

  const partial = computeConsensus(partialResults, OPTIONS, 80);
  assert.equal(partial.status, 'single_weak');
  assert.equal(partial.partial, true);
  assert.equal(partial.errors.length, 1);
  assert.equal(partial.highlightMap.opt_2.color, '#c99038');

  const singleOnly = computeConsensus([partialResults[0]], OPTIONS, 80);
  assert.equal(singleOnly.status, 'single_high');
  assert.equal(singleOnly.partial, false);
  assert.equal(singleOnly.highlightMap.opt_2.color, '#3ca374');
}

function testAllFailed() {
  const failed = [
    { engineId: 'geminiDecision', ok: false, error: '401' },
    { engineId: 'geminiHydrogen', ok: false, error: '401' },
  ];
  const c = computeConsensus(failed, OPTIONS, 80);
  assert.equal(c.status, 'error');
  assert.deepEqual(c.winningIds, []);
  assert.equal(c.errors.length, 2);
}

function testMultiSelectNoulConsensus() {
  const results = [
    {
      engineId: 'geminiDecision',
      ok: true,
      selectedIds: ['opt_0', 'opt_2'],
      probabilities: { opt_0: 0.95, opt_1: 0.04, opt_2: 0.91, opt_3: 0.1 },
      confidence: 0.9,
    },
    {
      engineId: 'geminiHydrogen',
      ok: true,
      selectedIds: ['opt_2', 'opt_0'],
      probabilities: { opt_0: 0.92, opt_1: 0.05, opt_2: 0.89, opt_3: 0.08 },
      confidence: 0.88,
      reasoning: 'Ambas afirmaciones son ciertas.',
    },
  ];
  const c = computeConsensus(results, OPTIONS, 80);
  assert.equal(c.status, 'consensus_high');
  assert.deepEqual(c.winningIds.slice().sort(), ['opt_0', 'opt_2']);
  assert.equal(c.highlightMap.opt_0.color, '#3ca374');
  assert.equal(c.highlightMap.opt_2.color, '#3ca374');
}

function testApiPayloadsAndParsers() {
  const qChoice = {
    pageTitle: 'Quiz',
    questionText: '¿Código para Too Many Requests?',
    mode: 'choice',
    options: OPTIONS,
  };

  // Gemini Decision 1 choice + image
  const d1Payload = buildGeminiDecisionPayload(qChoice, 'BASE64IMG');
  assert.equal(d1Payload.model, 'gemini-decision-1');
  assert.equal(Array.isArray(d1Payload.input), true);
  assert.equal(d1Payload.input[1].mime_type, 'image/jpeg');
  assert.equal(d1Payload.questions.main.type, 'choice');
  assert.equal(d1Payload.questions.main.criteria.opt_2, '429 Too Many Requests');

  const d1NoulPayload = buildGeminiDecisionPayload({ ...qChoice, mode: 'noul' }, null);
  assert.ok('true_description' in d1NoulPayload.questions.opt_0.criteria);

  const d1Parsed = parseGeminiDecisionResponse(
    {
      answers: {
        main: {
          type: 'choice',
          choice: 'opt_2',
          probabilities: { opt_0: 0.02, opt_1: 0.01, opt_2: 0.95, opt_3: 0.02 },
          confidence: 0.95,
        },
      },
    },
    OPTIONS,
    'choice'
  );
  assert.deepEqual(d1Parsed.selectedIds, ['opt_2']);
  assert.equal(d1Parsed.confidence, 0.95);

  // TypeSafe Jev multi-gateway routing + image payload + noul parser
  assert.equal(resolveTypesafeUrl('jv_live_abc', ''), 'https://jevtypesafeai.com/api/v1/decide');
  assert.equal(resolveTypesafeUrl('ts_abc', ''), 'https://api.typesafe.ai/v1/systemone');
  assert.equal(resolveTypesafeUrl('ts_abc', 'https://custom.example/v1'), 'https://custom.example/v1');

  const orCfg = resolveJevConfig('sk-or-v1-test123', { jevProvider: 'auto' }, true);
  assert.equal(orCfg.provider, 'openrouter');
  assert.equal(orCfg.url, 'https://openrouter.ai/api/alpha/decisions');
  assert.equal(orCfg.model, 'typesafe/jev-1.14');
  assert.equal(orCfg.supportsImageAssets, false);

  const orPayload = buildTypesafeJevPayload({ ...qChoice, mode: 'noul' }, 'IMGDATA', orCfg);
  assert.equal(orPayload.model, 'typesafe/jev-1.14');
  assert.equal(orPayload.assets, undefined);
  assert.ok('true' in orPayload.questions.opt_0.criteria);

  const vcCfg = resolveJevConfig('vck_test123', { jevProvider: 'auto' }, false);
  assert.equal(vcCfg.provider, 'vercel');
  assert.equal(vcCfg.url, 'https://ai-gateway.vercel.sh/typesafe/v1/systemone');
  assert.equal(vcCfg.model, 'typesafe-ai/jev');

  const vcPayload = buildTypesafeJevPayload({ ...qChoice, mode: 'noul' }, null, vcCfg);
  assert.equal(vcPayload.model, 'typesafe-ai/jev');
  assert.ok('true' in vcPayload.questions.opt_0.criteria);

  const overrideCfg = resolveJevConfig('custom_key', { jevProvider: 'openrouter', jevModel: 'typesafe/jev-router' }, false);
  assert.equal(overrideCfg.provider, 'openrouter');
  assert.equal(overrideCfg.model, 'typesafe/jev-router');

  const jevImgPayload = buildTypesafeJevPayload({ ...qChoice, mode: 'noul' }, 'IMGDATA');
  assert.equal(jevImgPayload.model, 'jev-1.14');
  assert.equal(jevImgPayload.assets.screenshot, 'IMGDATA');
  assert.ok(jevImgPayload.state.includes('`screenshot`'));
  assert.equal(jevImgPayload.questions.opt_0.type, 'noul');

  const jevNoulParsed = parseTypesafeJevResponse(
    {
      answers: {
        opt_0: { type: 'noul', noul: 0.91, confidence: 0.91 },
        opt_1: { type: 'noul', noul: 0.08, confidence: 0.92 },
        opt_2: { type: 'noul', noul: 0.87, confidence: 0.87 },
        opt_3: { type: 'noul', noul: 0.12, confidence: 0.88 },
      },
    },
    OPTIONS,
    'noul'
  );
  assert.deepEqual(jevNoulParsed.selectedIds, ['opt_0', 'opt_2']);
  assert.equal(jevNoulParsed.confidence, 0.87);

  // Gemini 4 Hydrogen payload + configurable modelId + Interactions v1 steps response parser
  assert.equal(DEFAULT_SETTINGS.engines.geminiDecision, true);
  assert.equal(DEFAULT_SETTINGS.engines.typesafeJev, false);
  assert.equal(DEFAULT_SETTINGS.engines.geminiHydrogen, false);
  assert.equal(DEFAULT_SETTINGS.geminiReasoningModel, 'gemini-4-hydrogen');

  const h4Payload = buildGeminiHydrogenPayload(qChoice, null);
  assert.equal(h4Payload.model, 'gemini-4-hydrogen');
  assert.equal(h4Payload.store, false);
  assert.equal(h4Payload.response_format.mime_type, 'application/json');

  const h4Custom = buildGeminiHydrogenPayload(qChoice, null, 'gemini-4-argon');
  assert.equal(h4Custom.model, 'gemini-4-argon');

  const h4Parsed = parseGeminiHydrogenResponse(
    {
      steps: [
        {
          type: 'model_output',
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                selected_ids: ['opt_2'],
                option_scores: [
                  { id: 'opt_0', probability: 0.02 },
                  { id: 'opt_1', probability: 0.02 },
                  { id: 'opt_2', probability: 0.94 },
                  { id: 'opt_3', probability: 0.02 },
                ],
                confidence: 0.94,
                reasoning: '429 significa Too Many Requests.',
              }),
            },
          ],
        },
      ],
    },
    OPTIONS,
    'choice'
  );
  assert.deepEqual(h4Parsed.selectedIds, ['opt_2']);
  assert.equal(h4Parsed.confidence, 0.94);
  assert.equal(h4Parsed.reasoning, '429 significa Too Many Requests.');
}

function testLocalEnginesAndMaxLimit() {
  assert.equal(MAX_ACTIVE_ENGINES, 3);
  assert.equal(DEFAULT_SETTINGS.engines.chromeNano, false);
  assert.equal(DEFAULT_SETTINGS.engines.ollamaLocal, false);
  assert.equal(DEFAULT_SETTINGS.engines.lmStudio, false);

  const qChoice = {
    pageTitle: 'Quiz',
    questionText: '¿Código para Too Many Requests?',
    mode: 'choice',
    options: OPTIONS,
  };

  const ollamaPayload = buildOllamaPayload(qChoice, 'IMG64', 'gemma3:4b');
  assert.equal(ollamaPayload.model, 'gemma3:4b');
  assert.equal(ollamaPayload.stream, false);
  assert.deepEqual(ollamaPayload.messages[0].images, ['IMG64']);

  const ollamaParsed = parseOllamaResponse(
    {
      message: {
        content: JSON.stringify({
          selected_ids: ['opt_2'],
          option_scores: [
            { id: 'opt_0', probability: 0.05 },
            { id: 'opt_1', probability: 0.05 },
            { id: 'opt_2', probability: 0.85 },
            { id: 'opt_3', probability: 0.05 },
          ],
          confidence: 0.85,
          reasoning: '429 es Too Many Requests.',
        }),
      },
    },
    OPTIONS,
    'choice'
  );
  assert.equal(ollamaParsed.engineId, 'ollamaLocal');
  assert.deepEqual(ollamaParsed.selectedIds, ['opt_2']);

  const lmsPayload = buildLmStudioPayload(qChoice, 'IMG64', '');
  assert.equal(lmsPayload.model, 'local-model');
  assert.equal(Array.isArray(lmsPayload.messages[0].content), true);
  assert.equal(lmsPayload.messages[0].content[1].type, 'image_url');

  const lmsParsed = parseLmStudioResponse(
    {
      choices: [
        {
          message: {
            content: JSON.stringify({
              selected_ids: ['opt_2'],
              option_scores: [
                { id: 'opt_0', probability: 0.02 },
                { id: 'opt_1', probability: 0.03 },
                { id: 'opt_2', probability: 0.92 },
                { id: 'opt_3', probability: 0.03 },
              ],
              confidence: 0.92,
              reasoning: '429 indica límite de tasa.',
            }),
          },
        },
      ],
    },
    OPTIONS,
    'choice'
  );
  assert.equal(lmsParsed.engineId, 'lmStudio');
  assert.deepEqual(lmsParsed.selectedIds, ['opt_2']);

  const nanoResult = {
    engineId: 'chromeNano',
    ok: true,
    selectedIds: ['opt_2'],
    probabilities: { opt_0: 0.05, opt_1: 0.05, opt_2: 0.85, opt_3: 0.05 },
    confidence: 0.85,
    reasoning: 'Local Chrome Nano.',
  };

  const localConsensus = computeConsensus([nanoResult, ollamaParsed, lmsParsed], OPTIONS, 80);
  assert.equal(localConsensus.status, 'consensus_high');
  assert.deepEqual(localConsensus.winningIds, ['opt_2']);
}

testConsensusHighThreeEngines();
testConsensusWeakBelowThreshold();
testDisagreementDifferentColors();
testPartialFailureAndSingleEngine();
testAllFailed();
testMultiSelectNoulConsensus();
testApiPayloadsAndParsers();
testLocalEnginesAndMaxLimit();

console.log('All 8 ABDEXamin4tor test suites passed.');
