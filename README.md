# ABDEXamin4tor

Extensión de Google Chrome (**Manifest V3**, JavaScript puro sin bundlers) diseñada para **evaluar la resistencia y claridad de tus propios cuestionarios y exámenes web** (auditoría/QA docente y análisis de estudio) mediante **consenso paralelo** entre tres motores:

- **Gemini Decision 1** (`gemini-decision-1`, `POST https://generativelanguage.googleapis.com/v1beta/decisions`) — barra **azul**
- **Jev de TypeSafe AI** (`jev-latest` / `jev-1.14`, opcional) — barra **morada**
- **Gemini 4 Hydrogen** (`gemini-4-hydrogen` por defecto, configurable; `POST https://generativelanguage.googleapis.com/v1/interactions`) — barra **turquesa**, con razonamiento estructurado ideal para cálculo o lógica multipaso

> **Alcance de la herramienta:** ABDEXamin4tor se limita al análisis de contenido, consenso multi-motor, barras paralelas de probabilidad y **resaltado visual** en el DOM. No realiza clics automáticos ni incluye funciones para detectar o evadir sistemas de supervisión/proctoring.

---

## Características principales

- **Control de cuota desde la pestaña Análisis**:
  - Por defecto solo **Gemini Decision 1** está activado (`1 petición / análisis`) para no agotar el límite RPM de la capa gratuita.
  - Desde los selectores rápidos en **Análisis** (tanto en Side Panel como en el panel flotante) puedes activar 1, 2 o los 3 motores bajo demanda antes de pulsar **Analizar**, con contador de peticiones en tiempo real.
- **Consenso multi-motor en paralelo (`Promise.allSettled`)**:
  - **Consenso alto** (verde): los motores activos coinciden y todos superan el umbral configurado (por defecto `80%`).
  - **Consenso débil / parcial** (ámbar): coinciden pero alguno cae por debajo del umbral, o un motor falló mientras otro respondió.
  - **Desconsenso** (rojo): los motores eligen opciones distintas; resalta la favorita de cada motor con su propio color para inspección.
- **Barras paralelas de confianza**: muestra debajo de cada opción el porcentaje de cada motor activo.
- **Interfaz dual seleccionable**: elige entre **Panel flotante** (Shadow DOM arrastrable y minimizable), **Chrome Side Panel** nativo, o **Ambos** simultáneamente.
- **Soporte multimodal opcional**: incluye captura de pantalla (`chrome.tabs.captureVisibleTab`) ocultando temporalmente el panel flotante para analizar gráficos, esquemas o fórmulas en imagen.
- **Detección automática + Selector Visual por dominio**: detecta automáticamente radios (`choice`) y checkboxes (`noul` en paralelo), soporta `all_frames: true` en iframes y SPAs (`MutationObserver`), y te permite enseñar al selector dónde están el contenedor de pregunta y las opciones por dominio.

---

## Instalación en Chrome (Modo desarrollador)

1. Abre Chrome y entra en `chrome://extensions`.
2. Activa el interruptor **Modo de desarrollador** (arriba a la derecha).
3. Pulsa **Cargar descomprimida** (*Load unpacked*).
4. Selecciona la carpeta `d:\desarrollos\ABDEXamin4tor`.

---

## Cómo obtener y verificar tus API Keys

1. **Google Gemini (`GEMINI_API_KEY`)**:
   - Crea una clave en [Google AI Studio](https://aistudio.google.com/apikey) (tiene capa gratuita).
   - Una única clave habilita tanto **Gemini Decision 1** como **Gemini 4 Hydrogen** (o cualquier otro modelo de razonamiento configurable en *Ajustes → ID modelo de razonamiento Gemini*).
2. **Jev de TypeSafe AI (opcional — 3 rutas soportadas)**:
   - **Vercel AI Gateway (`vck_...`)**: si tienes cuenta de Vercel, puedes usar tus créditos mensuales gratuitos de AI Gateway apuntando al modelo `typesafe-ai/jev` en `https://ai-gateway.vercel.sh/typesafe/v1/systemone`.
   - **OpenRouter (`sk-or-v1-...`)**: usa `https://openrouter.ai/api/alpha/decisions` con `typesafe/jev-1.14` (o `typesafe/jev-router`).
   - **TypeSafe directo (`jv_live_...` o clave TypeSafe)**: usa `jevtypesafeai.com` o `api.typesafe.ai`.
   - En modo proveedor **Automático**, la extensión detecta automáticamente el gateway según el prefijo de tu clave (`sk-or-`, `vck_`, `jv_live_`). También puedes forzar el proveedor o el modelo manualmente en **Side Panel → Ajustes**.
3. **Verificación sin consumo de inferencia ("Probar")**:
   - Tanto en el Popup como en **Side Panel → Ajustes** tienes un botón **Probar** junto a cada clave:
     - **Gemini**: consulta `GET /v1beta/models` (0 tokens) y confirma si la clave es válida y si `gemini-decision-1` y el modelo de razonamiento están disponibles.
     - **OpenRouter / Vercel**: consulta `/auth/key` o `/v1/credits` (0 tokens) y muestra el estado/saldo restante.
     - **TypeSafe directo**: realiza una comprobación mínima de conectividad y autenticación.

Para guardarlas:
- Haz clic en el icono de **ABDEXamin4tor** en la barra de Chrome (Popup) o abre el **Side Panel** → pestaña **Ajustes**.
- Las claves se guardan únicamente en `chrome.storage.local` y solo las lee el Service Worker (nunca se exponen al DOM de las páginas web).

---

## Uso rápido

- **Analizar**: pulsa `Analizar (F8)` en el panel flotante o Side Panel (o el atajo global `Alt+Shift+A`).
- **Abrir Side Panel**: desde el Popup o con `Alt+Shift+S`.
- **Limpiar resaltado**: pulsa `Limpiar` o la tecla `Esc`.
- **Selector Visual**: en **Ajustes → Selector Visual**, pulsa el botón y haz clic primero en el bloque de la pregunta activa y después en una de las opciones de respuesta. Se guardará automáticamente para ese dominio.

---

## Pruebas locales

1. **Tests unitarios de consenso y payloads/parsers API**:
   ```bash
   node tests/test-consensus.mjs
   ```
2. **Página de prueba SPA**:
   Abre `tests/demo-quiz.html` en Chrome (si lo abres como `file://`, activa *"Permitir acceso a URLs de archivo"* en los detalles de la extensión dentro de `chrome://extensions`, o sírvelo localmente con `python -m http.server 8080`).
