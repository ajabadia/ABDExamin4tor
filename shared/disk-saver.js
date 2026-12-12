const DB_NAME = 'abde_fs_db';
const STORE_NAME = 'handles';
const HANDLE_KEY = 'workDir';

function openHandleDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveDirectoryHandle(handle) {
  const db = await openHandleDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function loadDirectoryHandle() {
  const db = await openHandleDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
    req.onsuccess = () => {
      db.close();
      resolve(req.result || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

export async function clearDirectoryHandle() {
  const db = await openHandleDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(HANDLE_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function ensureDirectoryPermission() {
  try {
    const dirHandle = await loadDirectoryHandle();
    if (!dirHandle) return { ok: false, noHandle: true };
    let perm = await dirHandle.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') {
      perm = await dirHandle.requestPermission({ mode: 'readwrite' });
    }
    return { ok: perm === 'granted', name: dirHandle.name || '' };
  } catch (err) {
    return { ok: false, error: err?.message || 'Error de permisos' };
  }
}

export async function pickWorkingDirectory() {
  if (typeof window === 'undefined' || typeof window.showDirectoryPicker !== 'function') {
    return {
      ok: false,
      error: 'Tu navegador no soporta selector directo de carpetas (usará Descargas/Documentos).',
    };
  }
  try {
    const handle = await window.showDirectoryPicker({
      mode: 'readwrite',
      startIn: 'documents',
    });
    await saveDirectoryHandle(handle);
    return { ok: true, name: handle.name || 'Documentos' };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { ok: false, aborted: true };
    }
    return { ok: false, error: err?.message || 'Error al seleccionar carpeta' };
  }
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatTimestamps(ts) {
  const d = new Date(ts || Date.now());
  const datePart = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const timeFile = `${pad2(d.getHours())}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`;
  const timeDisplay = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  return {
    iso: d.toISOString(),
    display: `${datePart} ${timeDisplay}`,
    fileStamp: `${datePart}_${timeFile}`,
  };
}

function buildQuestionBaseName(result) {
  const { fileStamp } = formatTimestamps(result?.timestamp);
  const safeHost = String(result?.hostname || 'web')
    .replace(/[^a-zA-Z0-9.-]/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 48);
  return `${fileStamp}_${safeHost}`;
}

export function formatAnalysisMarkdown(result, imageFilename = '') {
  const { iso, display } = formatTimestamps(result?.timestamp);
  const c = result?.consensus || {};
  const breakdown = Array.isArray(c.optionBreakdown) ? c.optionBreakdown : [];

  const winners = [];
  const optionLines = breakdown.map((opt, idx) => {
    const num = idx + 1;
    const mark = opt?.isWinner ? ' [x]' : ' [ ]';
    if (opt?.isWinner) {
      winners.push(`${num}. ${opt.text}`);
    }
    const barsSummary = (opt?.bars || [])
      .map((b) => `${b.shortLabel}: ${b.pct}%`)
      .join(' | ');
    return `${num}.${mark} ${opt?.text || ''}${barsSummary ? ` (${barsSummary})` : ''}`;
  });

  const reasonings = (c.reasonings || [])
    .map((r) => `### ${r.label}\n${r.text}`)
    .join('\n\n');

  const blocks = [
    `# [${display}] ${result?.hostname || 'web'}`,
    `- Timestamp: ${iso}`,
    `- Modo: ${result?.mode || 'choice'}`,
    `- Consenso: ${c.badgeText || ''}${c.summaryText ? ` — ${c.summaryText}` : ''}`,
    '',
    '## Pregunta',
    result?.questionText ? String(result.questionText).trim() : '(Sin enunciado extraído)',
    '',
    '## Opciones',
    optionLines.length ? optionLines.join('\n') : '(Sin opciones)',
  ];

  if (imageFilename) {
    blocks.push('', '## Captura', `![Captura](./${imageFilename})`);
  }

  blocks.push('', '## Respuesta recomendada', winners.length ? winners.join('\n') : '(Sin consenso claro)');

  if (reasonings) {
    blocks.push('', '## Razonamiento', reasonings);
  }

  return `${blocks.join('\n')}\n`;
}

export function formatAnalysisJson(result, imageFilename = '') {
  const { iso } = formatTimestamps(result?.timestamp);
  const c = result?.consensus || {};
  const breakdown = Array.isArray(c.optionBreakdown) ? c.optionBreakdown : [];

  const options = breakdown.map((opt, idx) => ({
    number: idx + 1,
    id: opt?.id,
    text: opt?.text || '',
    isWinner: Boolean(opt?.isWinner),
    scores: (opt?.bars || []).map((b) => ({
      engine: b.shortLabel,
      percent: b.pct,
      selected: Boolean(b.isSelected),
    })),
  }));

  const recommended = options
    .filter((o) => o.isWinner)
    .map((o) => ({ number: o.number, text: o.text }));

  const payload = {
    timestamp: iso,
    hostname: result?.hostname || '',
    mode: result?.mode || 'choice',
    question: result?.questionText || '',
    options,
    screenshotFile: imageFilename || null,
    recommended,
    consensus: {
      status: c.status || '',
      badgeText: c.badgeText || '',
      summaryText: c.summaryText || '',
    },
    reasonings: c.reasonings || [],
  };

  return `${JSON.stringify(payload, null, 2)}\n`;
}

function toUtf8Base64DataUrl(text, mimeType) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
}

function base64ToUint8Array(base64) {
  const clean = String(base64 || '').replace(/^data:[^;]+;base64,/, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function saveAnalysisToDisk(result, settings = {}) {
  const format = settings.saveFormat === 'json' ? 'json' : 'md';
  const baseName = buildQuestionBaseName(result);
  const filename = `${baseName}.${format === 'json' ? 'json' : 'md'}`;

  const rawImg = result?.screenshotBase64 ? String(result.screenshotBase64).trim() : '';
  const imgMime = result?.screenshotMimeType === 'image/png' ? 'image/png' : 'image/jpeg';
  const imgExt = imgMime === 'image/png' ? 'png' : 'jpg';
  const imageFilename = rawImg ? `${baseName}.${imgExt}` : '';

  const content =
    format === 'json'
      ? formatAnalysisJson(result, imageFilename)
      : formatAnalysisMarkdown(result, imageFilename);
  const mimeType = format === 'json' ? 'application/json;charset=utf-8' : 'text/markdown;charset=utf-8';

  try {
    const dirHandle = await loadDirectoryHandle();
    if (dirHandle) {
      const perm = await dirHandle.queryPermission({ mode: 'readwrite' });
      if (perm === 'granted') {
        if (imageFilename && rawImg) {
          const imgHandle = await dirHandle.getFileHandle(imageFilename, { create: true });
          const imgWriter = await imgHandle.createWritable();
          await imgWriter.write(base64ToUint8Array(rawImg));
          await imgWriter.close();
        }
        const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(content);
        await writable.close();
        return {
          ok: true,
          filename,
          imageFilename,
          method: 'fs',
          dirName: dirHandle.name || '',
        };
      }
    }
  } catch {
    // Fallback to chrome.downloads when direct directory handle is unavailable or unpermitted
  }

  try {
    if (typeof chrome !== 'undefined' && chrome.downloads?.download) {
      if (imageFilename && rawImg) {
        const cleanImg = rawImg.replace(/^data:[^;]+;base64,/, '');
        await chrome.downloads.download({
          url: `data:${imgMime};base64,${cleanImg}`,
          filename: `ABDEXamin4tor/${imageFilename}`,
          saveAs: false,
          conflictAction: 'uniquify',
        });
      }
      const url = toUtf8Base64DataUrl(content, mimeType);
      await chrome.downloads.download({
        url,
        filename: `ABDEXamin4tor/${filename}`,
        saveAs: false,
        conflictAction: 'uniquify',
      });
      return { ok: true, filename, imageFilename, method: 'downloads' };
    }
    return { ok: false, error: 'Sin permisos de guardado en disco.' };
  } catch (err) {
    return { ok: false, error: err?.message || 'Error al guardar archivo' };
  }
}
