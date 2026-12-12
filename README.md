# ABDEXamin4tor

Extensión de Google Chrome (**Manifest V3**, JavaScript puro sin bundlers) diseñada para **evaluar la resistencia y claridad de tus propios cuestionarios y exámenes web** (auditoría/QA docente y análisis de estudio) mediante **consenso paralelo** entre hasta **3 motores simultáneos** elegibles entre 6 proveedores (en la nube y locales gratuitos):

### Motores soportados (máximo 3 simultáneos)

- **Nube (requieren API Key)**:
  - **Gemini Decision 1** (`gemini-decision-1`, `POST https://generativelanguage.googleapis.com/v1beta/decisions`) — barra **azul**.
  - **Jev de TypeSafe AI** (`jev-latest` / `jev-1.14`, opcional vía OpenRouter, Vercel AI Gateway o endpoint directo) — barra **morada**.
  - **Gemini 4 Hydrogen** (`gemini-4-hydrogen` por defecto, configurable; `POST https://generativelanguage.googleapis.com/v1/interactions`) — barra **turquesa**, con razonamiento estructurado para cálculo o lógica multipaso.
- **Locales gratuitos (sin API Key)**:
  - **Chrome Nano** (`LanguageModel` integrado en Chrome) — barra **verde oliva**.
  - **Ollama Local** (`http://localhost:11434`, configurable p. ej. `gemma3:4b`) — barra **ámbar**.
  - **LM Studio** (`http://localhost:1234`, compatible OpenAI `/v1/chat/completions`) — barra **lavanda**.

> **Alcance de la herramienta:** ABDEXamin4tor se limita al análisis de contenido, consenso multi-motor, barras paralelas de probabilidad, respuesta numérica rápida y **resaltado visual** en el DOM. No realiza clics automáticos ni incluye funciones para detectar o evadir sistemas de supervisión/proctoring.

---

## Características principales

- **Control de cuota y límite de 3 motores simultáneos (`0/3` a `3/3`)**:
  - Por defecto solo **Gemini Decision 1** está activado (`1 petición / análisis`) para cuidar la capa gratuita.
  - Desde **Análisis** (en el Panel lateral) o desde **Ajustes**, puedes activar hasta 3 motores a la vez; si algún motor falla una prueba real en vivo, queda marcado como bloqueado hasta que lo corrijas y vuelvas a probarlo.
- **Consenso multi-motor progresivo (`Promise.allSettled`)**:
  - **Renderizado progresivo y precalentamiento**: los motores locales se precalientan al arrancar la extensión (`warmupLocalModels`) y, durante un análisis, los motores rápidos muestran sus resultados sin quedar bloqueados esperando a modelos locales más lentos.
  - **Consenso alto** (verde): los motores activos coinciden y todos superan el umbral configurado (por defecto `80%`).
  - **Consenso débil / parcial** (ámbar): coinciden pero alguno cae por debajo del umbral, o un motor falló mientras otro respondió.
  - **Desconsenso** (rojo): los motores eligen opciones distintas; resalta la favorita de cada motor con su propio color para inspección.
- **Caja de respuesta numérica (`1`, `2`, `3`, `4`) y limpieza automática SPA**:
  - Muestra de forma destacada el número de la opción ganadora (`1`, `2`, `3`, `4`, o varios separados por coma en multirrespuesta) en las tres vistas.
  - Al cambiar de pregunta en plataformas SPA (`MutationObserver`) o al iniciar un nuevo análisis, limpia de inmediato la respuesta anterior para evitar confusiones mientras se evalúa la siguiente.
- **Tres superficies coordinadas (bilingüe `ES` / `EN`)**:
  - **Panel lateral** (*Chrome Side Panel*): pestañas **Análisis** y **Ajustes** (único punto centralizado para guardar claves, configurar motores locales, umbral de confianza, idioma `ES`/`EN` y modo de visualización).
  - **Popup**: barra de salud de los 6 motores (gris sin configurar/apagado, verde listo, ámbar aviso, rojo error), selector de idioma con bandera SVG, botón **Abrir panel lateral**, barra compartida (**Analizar (F8)** / **Ajustes** + **Selector Visual** + **Limpiar**), fila fija **Ajustes** + **Flotante: ON/OFF**, y caja de estado/respuesta rápida.
  - **Panel flotante inyectado** (Shadow DOM arrastrable y minimizable dentro de la página): barra de salud de los 6 motores, bandera SVG, acceso directo a Ajustes y auto-expansión si llega un error estando minimizado.
  - Si no hay ningún motor activo en verde, el botón principal cambia automáticamente a **Ajustes** y abre el Panel lateral en esa pestaña.
- **Detección automática del DOM + Respaldo visual por captura**:
  - Soporta inputs `radio`/`checkbox` (`choice` y `noul`), roles ARIA, tarjetas secuenciales con letras `A/B/C/D`, clases `*opcion*`/`*option*`/`*respuesta*`, iframes (`all_frames: true`), **Selector Visual** directo en la barra de Análisis y reinyección bajo demanda tras recargar la extensión.
  - Si no se detectan opciones en el DOM, captura automáticamente la pestaña visible (`chrome.tabs.captureVisibleTab`) y analiza la imagen asignando opciones numeradas `1 (A)`–`4 (D)`.

---

## Instalación en Chrome (Modo desarrollador)

1. Abre Chrome y entra en `chrome://extensions`.
2. Activa el interruptor **Modo de desarrollador** (arriba a la derecha).
3. Pulsa **Cargar descomprimida** (*Load unpacked*).
4. Selecciona la carpeta `d:\desarrollos\ABDEXamin4tor`.
5. *(Opcional para archivos locales `file://`)* Entra en **Detalles** de **ABDEXamin4tor** y activa **Permitir acceso a las URL de archivo**.

---

## Cómo obtener y verificar tus claves o motores locales

1. **Google Gemini (`GEMINI_API_KEY`)**:
   - Crea una clave en [Google AI Studio](https://aistudio.google.com/apikey) (tiene capa gratuita).
   - Una única clave habilita tanto **Gemini Decision 1** como **Gemini 4 Hydrogen** (o cualquier otro modelo configurable en *Ajustes → ID modelo de razonamiento Gemini*).
2. **Jev de TypeSafe AI (opcional — 3 rutas soportadas)**:
   - **Vercel AI Gateway (`vck_...`)**: compatible con `typesafe-ai/jev` en `https://ai-gateway.vercel.sh/typesafe/v1/systemone`.
   - **OpenRouter (`sk-or-v1-...`)**: `https://openrouter.ai/api/alpha/decisions` con `typesafe/jev-1.14` (o `typesafe/jev-router`).
   - **TypeSafe directo (`jv_live_...` o clave TypeSafe)**: `api.typesafe.ai` / endpoint configurable.
   - En proveedor **Automático**, la extensión detecta la ruta según el prefijo de tu clave.
3. **Motores locales gratuitos (Chrome Nano, Ollama, LM Studio)**:
   - Actívalos en **Panel lateral → Ajustes → Motores de análisis** y ajusta su URL/modelo en **Motores locales gratuitos**.
4. **Verificación ("Probar") con guardado automático**:
   - En **Panel lateral → Ajustes** elige el modo de verificación:
     - **Solo comprobar clave (0 tokens)**: valida formato, autenticación, modelos disponibles o saldo sin gastar inferencia.
     - **Prueba real (ejecuta 1 consulta al modelo)**: envía una pregunta mínima de prueba para confirmar que la API o motor local responde realmente (evita errores 402/403 posteriores).
   - Cuando una clave pasa la verificación en **Probar**, se guarda automáticamente en `chrome.storage.local`.

---

## Uso rápido

- **Analizar**: pulsa `Analizar (F8)` en el Popup, Panel lateral o tarjeta flotante (o el atajo global `Alt+Shift+A`).
- **Abrir panel lateral**: desde el Popup o con `Alt+Shift+S`.
- **Limpiar resaltado**: pulsa `Limpiar` o la tecla `Esc`.
- **Selector Visual**: pulsa el icono de mira junto a **Analizar (F8)** (o desde **Ajustes → Selector Visual**), haz clic primero en el bloque de la pregunta activa y después en una de las opciones de respuesta para guardarlo por dominio.

---

## Pruebas locales

1. **Tests unitarios (8 suites de consenso, heurísticas y payloads/parsers API)**:
   ```bash
   node tests/test-consensus.mjs
   ```
2. **Páginas de prueba**:
   - Abre `test.html` o `tests/demo-quiz.html` en Chrome (habilitando *"Permitir acceso a las URL de archivo"* en `chrome://extensions`, o sirviendo la carpeta con `python -m http.server 8080`).
