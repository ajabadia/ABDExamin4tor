export const SETTINGS_KEY = 'abde_settings';
export const SECRETS_KEY = 'abde_secrets';
export const SELECTORS_KEY = 'abde_selectors';
export const TAB_RESULTS_KEY = 'abde_tab_results';
export const ENGINE_HEALTH_KEY = 'abde_engine_health';
export const SIDEPANEL_TAB_KEY = 'abde_sidepanel_tab';

export const ENGINES = {
  geminiDecision: {
    id: 'geminiDecision',
    label: 'Gemini Decision 1',
    shortLabel: 'Decision 1',
    color: '#5b8def',
    requiresKey: 'geminiApiKey',
  },
  typesafeJev: {
    id: 'typesafeJev',
    label: 'Jev (TypeSafe AI)',
    shortLabel: 'Jev',
    color: '#9b72cf',
    requiresKey: 'typesafeApiKey',
  },
  geminiHydrogen: {
    id: 'geminiHydrogen',
    label: 'Gemini 4 Hydrogen',
    shortLabel: 'Hydrogen',
    color: '#3ba99c',
    requiresKey: 'geminiApiKey',
  },
  chromeNano: {
    id: 'chromeNano',
    label: 'Chrome Nano (Local)',
    shortLabel: 'Nano',
    color: '#7c9a6d',
    requiresKey: null,
    isLocal: true,
  },
  ollamaLocal: {
    id: 'ollamaLocal',
    label: 'Ollama (Local)',
    shortLabel: 'Ollama',
    color: '#c48a5a',
    requiresKey: null,
    isLocal: true,
  },
  lmStudio: {
    id: 'lmStudio',
    label: 'LM Studio (Local)',
    shortLabel: 'LM Studio',
    color: '#8f87c8',
    requiresKey: null,
    isLocal: true,
  },
};

export const MAX_ACTIVE_ENGINES = 3;

export const ENGINE_ORDER = [
  'geminiDecision',
  'typesafeJev',
  'geminiHydrogen',
  'chromeNano',
  'ollamaLocal',
  'lmStudio',
];

export const OLLAMA_SUGGESTED_MODELS = [
  'gemma3:4b',
  'qwen2.5:7b',
  'llama3.2:latest',
  'mistral:latest',
];

export const GEMINI_REASONING_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-argon',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
];

export const JEV_PROVIDERS = {
  auto: {
    id: 'auto',
    label: 'Automático (detectar por clave)',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter (openrouter.ai)',
    endpoint: 'https://openrouter.ai/api/alpha/decisions',
    defaultModel: 'typesafe/jev-1.14',
  },
  vercel: {
    id: 'vercel',
    label: 'Vercel AI Gateway (ai-gateway.vercel.sh)',
    endpoint: 'https://ai-gateway.vercel.sh/typesafe/v1/systemone',
    defaultModel: 'typesafe-ai/jev',
  },
  typesafe: {
    id: 'typesafe',
    label: 'TypeSafe directo (api.typesafe.ai)',
    endpoint: 'https://api.typesafe.ai/v1/systemone',
    defaultModel: 'jev-latest',
  },
};

export const DEFAULT_SETTINGS = {
  language: 'es',
  uiMode: 'both', // 'floating' | 'sidepanel' | 'both'
  floatingVisible: true,
  engines: {
    geminiDecision: true,
    typesafeJev: false,
    geminiHydrogen: false,
    chromeNano: false,
    ollamaLocal: false,
    lmStudio: false,
  },
  geminiReasoningModel: 'gemini-4-hydrogen',
  ollamaUrl: 'http://localhost:11434',
  ollamaModel: 'gemma3:4b',
  lmStudioUrl: 'http://localhost:1234',
  lmStudioModel: '',
  jevProvider: 'auto',
  jevModel: '',
  confidenceThreshold: 80,
  includeScreenshot: false,
  autoAnalyzeOnChange: false,
  saveToDisk: false,
  saveFormat: 'md',
  saveDirName: '',
  typesafeEndpoint: 'https://api.typesafe.ai/v1/systemone',
};

export const MSG = {
  GET_PUBLIC_STATE: 'ABDE_GET_PUBLIC_STATE',
  GET_FULL_SETTINGS: 'ABDE_GET_FULL_SETTINGS',
  SAVE_SETTINGS: 'ABDE_SAVE_SETTINGS',
  TEST_API_KEY: 'ABDE_TEST_API_KEY',
  SAVE_SELECTORS: 'ABDE_SAVE_SELECTORS',
  RESET_SELECTORS: 'ABDE_RESET_SELECTORS',
  ANALYZE_TAB: 'ABDE_ANALYZE_TAB',
  CLEAR_HIGHLIGHTS: 'ABDE_CLEAR_HIGHLIGHTS',
  START_PICKER: 'ABDE_START_PICKER',
  STOP_PICKER: 'ABDE_STOP_PICKER',
  TOGGLE_FLOATING: 'ABDE_TOGGLE_FLOATING',
  SET_FLOATING_TEMP_HIDDEN: 'ABDE_SET_FLOATING_TEMP_HIDDEN',
  SETTINGS_UPDATED: 'ABDE_SETTINGS_UPDATED',
  ANALYSIS_RESULT: 'ABDE_ANALYSIS_RESULT',
  APPLY_HIGHLIGHTS: 'ABDE_APPLY_HIGHLIGHTS',
  CLEAR_FRAME_HIGHLIGHTS: 'ABDE_CLEAR_FRAME_HIGHLIGHTS',
  SPA_QUESTION_CHANGED: 'ABDE_SPA_QUESTION_CHANGED',
  OPEN_SIDEPANEL_SETTINGS: 'ABDE_OPEN_SIDEPANEL_SETTINGS',
  SWITCH_SIDEPANEL_TAB: 'ABDE_SWITCH_SIDEPANEL_TAB',
  LIST_LOCAL_MODELS: 'ABDE_LIST_LOCAL_MODELS',
};

export const STATUS_COLORS = {
  HIGH: '#3ca374',
  WEAK: '#c99038',
  DISAGREEMENT: '#d45b5b',
};
