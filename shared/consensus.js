import { ENGINES, ENGINE_ORDER, STATUS_COLORS } from './constants.js';

/**
 * Clamp a probability value to [0, 1].
 */
function clampProb(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

/**
 * Return a canonical key representing a sorted set of selected option IDs.
 */
function signatureFor(selectedIds) {
  return [...(selectedIds || [])].map(String).sort().join('|');
}

/**
 * Compute multi-engine consensus, per-option parallel bar data, reasonings,
 * errors, and DOM highlight directives.
 *
 * @param {Array<object>} engineResults Normalized EngineResult items
 * @param {Array<{id: string, text: string}>} options Extracted question options
 * @param {number} confidenceThresholdPct Threshold percentage (50..99)
 * @returns {object} Consensus summary
 */
export function computeConsensus(engineResults, options, confidenceThresholdPct = 80) {
  const threshold = Math.max(0.5, Math.min(0.99, Number(confidenceThresholdPct || 80) / 100));
  const safeResults = Array.isArray(engineResults) ? engineResults : [];
  const safeOptions = Array.isArray(options) ? options : [];

  const succeeded = safeResults.filter((r) => r && r.ok);
  const failed = safeResults.filter((r) => r && !r.ok);

  const errors = failed.map((r) => ({
    engineId: r.engineId,
    label: ENGINES[r.engineId]?.label || r.engineId,
    shortLabel: ENGINES[r.engineId]?.shortLabel || r.engineId,
    color: ENGINES[r.engineId]?.color || '#94a3b8',
    error: r.error || 'Error desconocido',
    latencyMs: r.latencyMs ?? null,
  }));

  const reasonings = succeeded
    .filter((r) => typeof r.reasoning === 'string' && r.reasoning.trim().length > 0)
    .map((r) => ({
      engineId: r.engineId,
      label: ENGINES[r.engineId]?.label || r.engineId,
      color: ENGINES[r.engineId]?.color || '#14b8a6',
      text: r.reasoning.trim(),
    }));

  const diagnostics = safeResults
    .slice()
    .sort((a, b) => ENGINE_ORDER.indexOf(a.engineId) - ENGINE_ORDER.indexOf(b.engineId))
    .map((r) => ({
      engineId: r.engineId,
      label: ENGINES[r.engineId]?.label || r.engineId,
      shortLabel: ENGINES[r.engineId]?.shortLabel || r.engineId,
      color: ENGINES[r.engineId]?.color || '#94a3b8',
      ok: Boolean(r.ok),
      confidence: r.ok ? clampProb(r.confidence) : null,
      latencyMs: r.latencyMs ?? null,
      error: r.ok ? null : (r.error || 'Error'),
    }));

  const picksByEngine = {};
  for (const r of succeeded) {
    picksByEngine[r.engineId] = [...(r.selectedIds || [])];
  }

  let status = 'error';
  let badgeText = 'Error en motores';
  let summaryText = 'Ningún motor pudo completar el análisis.';
  let winningIds = [];
  const partial = failed.length > 0 && succeeded.length > 0;

  if (succeeded.length === 1) {
    const only = succeeded[0];
    winningIds = [...(only.selectedIds || [])];
    const meetsThreshold = clampProb(only.confidence) >= threshold && winningIds.length > 0;
    if (meetsThreshold && !partial) {
      status = 'single_high';
      badgeText = 'Confianza alta (1 motor)';
      summaryText = `${ENGINES[only.engineId]?.label || only.engineId} supera el umbral (${Math.round(clampProb(only.confidence) * 100)}%).`;
    } else {
      status = 'single_weak';
      badgeText = partial ? 'Resultado parcial (1 motor)' : 'Confianza baja (1 motor)';
      summaryText = partial
        ? `${ENGINES[only.engineId]?.label || only.engineId} respondió, pero otro motor falló.`
        : `${ENGINES[only.engineId]?.label || only.engineId} está por debajo del umbral (${Math.round(clampProb(only.confidence) * 100)}% < ${Math.round(threshold * 100)}%).`;
    }
  } else if (succeeded.length >= 2) {
    const signatures = new Set(succeeded.map((r) => signatureFor(r.selectedIds)));
    const firstNonEmpty = (succeeded[0].selectedIds || []).length > 0;
    const allAgree = signatures.size === 1 && firstNonEmpty;

    if (allAgree) {
      winningIds = [...(succeeded[0].selectedIds || [])];
      const allAboveThreshold = succeeded.every((r) => clampProb(r.confidence) >= threshold);
      if (allAboveThreshold && !partial) {
        status = 'consensus_high';
        badgeText = `Consenso alto (${succeeded.length}/${succeeded.length})`;
        summaryText = `Todos los motores coinciden y superan el ${Math.round(threshold * 100)}%.`;
      } else {
        status = 'consensus_weak';
        badgeText = partial ? 'Consenso parcial' : 'Consenso débil';
        const minPct = Math.round(Math.min(...succeeded.map((r) => clampProb(r.confidence))) * 100);
        summaryText = partial
          ? 'Los motores disponibles coinciden, pero alguno falló.'
          : `Coinciden, pero la confianza mínima (${minPct}%) es inferior al ${Math.round(threshold * 100)}%.`;
      }
    } else {
      status = 'disagreement';
      badgeText = 'Desconsenso entre motores';
      summaryText = 'Los motores eligen opciones distintas. Revisa las barras paralelas y decide.';
      winningIds = [];
    }
  }

  // Build optionBreakdown with parallel bars per succeeded engine
  const orderedSucceeded = succeeded
    .slice()
    .sort((a, b) => ENGINE_ORDER.indexOf(a.engineId) - ENGINE_ORDER.indexOf(b.engineId));

  const optionBreakdown = safeOptions.map((opt) => {
    const bars = orderedSucceeded.map((res) => {
      const meta = ENGINES[res.engineId] || {};
      const prob = clampProb(res.probabilities?.[opt.id] ?? 0);
      const isSelected = (res.selectedIds || []).includes(opt.id);
      return {
        engineId: res.engineId,
        label: meta.label || res.engineId,
        shortLabel: meta.shortLabel || res.engineId,
        color: meta.color || '#64748b',
        probability: prob,
        pct: Math.round(prob * 100),
        isSelected,
      };
    });

    const avgProbability = bars.length
      ? bars.reduce((acc, b) => acc + b.probability, 0) / bars.length
      : 0;

    return {
      id: opt.id,
      text: opt.text,
      isWinner: winningIds.includes(opt.id),
      avgProbability,
      avgPct: Math.round(avgProbability * 100),
      bars,
    };
  });

  // Build DOM highlightMap
  const highlightMap = {};
  if (status === 'consensus_high' || status === 'single_high' || status === 'consensus_weak' || status === 'single_weak') {
    const color =
      status === 'consensus_high' || status === 'single_high'
        ? STATUS_COLORS.HIGH
        : STATUS_COLORS.WEAK;

    for (const optId of winningIds) {
      const optEntry = optionBreakdown.find((o) => o.id === optId);
      const badges = (optEntry?.bars || []).map((b) => ({
        shortLabel: b.shortLabel,
        pct: b.pct,
        color: b.color,
      }));
      highlightMap[optId] = {
        color,
        borderColor: color,
        kind: status,
        badges,
      };
    }
  } else if (status === 'disagreement') {
    for (const res of orderedSucceeded) {
      const meta = ENGINES[res.engineId] || {};
      const engineColor = meta.color || STATUS_COLORS.DISAGREEMENT;
      for (const optId of res.selectedIds || []) {
        const prob = clampProb(res.probabilities?.[optId] ?? res.confidence);
        const badge = {
          shortLabel: meta.shortLabel || res.engineId,
          pct: Math.round(prob * 100),
          color: engineColor,
        };
        if (!highlightMap[optId]) {
          highlightMap[optId] = {
            color: engineColor,
            borderColor: engineColor,
            kind: 'disagreement',
            badges: [badge],
          };
        } else {
          highlightMap[optId].badges.push(badge);
        }
      }
    }
  }

  return {
    status,
    badgeText,
    summaryText,
    partial,
    thresholdPct: Math.round(threshold * 100),
    winningIds,
    picksByEngine,
    optionBreakdown,
    reasonings,
    errors,
    diagnostics,
    highlightMap,
  };
}
