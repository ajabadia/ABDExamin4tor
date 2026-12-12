export const SETTINGS_KEY = 'abde_settings';
export const SECRETS_KEY = 'abde_secrets';
export const SELECTORS_KEY = 'abde_selectors';
export const TAB_RESULTS_KEY = 'abde_tab_results';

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
};

export const ENGINE_ORDER = ['geminiDecision', 'typesafeJev', 'geminiHydrogen'];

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
  uiMode: 'both', // 'floating' | 'sidepanel' | 'both'
  floatingVisible: true,
  engines: {
    geminiDecision: true,
    typesafeJev: false,
    geminiHydrogen: false,
  },
  geminiReasoningModel: 'gemini-4-hydrogen',
  jevProvider: 'auto',
  jevModel: '',
  confidenceThreshold: 80,
  includeScreenshot: false,
  autoAnalyzeOnChange: false,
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
};

export const STATUS_COLORS = {
  HIGH: '#3ca374',
  WEAK: '#c99038',
  DISAGREEMENT: '#d45b5b',
};
