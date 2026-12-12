(() => {
  const ns = (globalThis.__ABDE__ = globalThis.__ABDE__ || {});

  function ensureHighlightStyles() {
    if (document.getElementById('abde-highlight-styles')) return;
    const style = document.createElement('style');
    style.id = 'abde-highlight-styles';
    style.textContent = `
      [data-abde-highlight] {
        transition: outline-color 0.2s ease, background-color 0.2s ease !important;
        border-radius: 6px !important;
      }
      .abde-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-left: 8px;
        padding: 2px 7px;
        border-radius: 999px;
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 11px;
        font-weight: 700;
        line-height: 1.3;
        color: #ffffff;
        vertical-align: middle;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
        pointer-events: none;
        user-select: none;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '#22c55e').replace('#', '');
    if (clean.length !== 6) return `rgba(34, 197, 94, ${alpha})`;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  async function applyHighlights(highlightMap) {
    await clearHighlights();
    if (!highlightMap || typeof highlightMap !== 'object') return;
    ensureHighlightStyles();

    const entries = Object.entries(highlightMap);
    const BATCH = 20;

    for (let i = 0; i < entries.length; i += BATCH) {
      const slice = entries.slice(i, i + BATCH);
      await new Promise((resolve) => {
        requestAnimationFrame(() => {
          for (const [optId, spec] of slice) {
            const el = document.querySelector(`[data-abde-opt-id="${optId}"]`);
            if (!el) continue;

            const borderColor = spec.borderColor || spec.color || '#22c55e';
            el.setAttribute('data-abde-highlight', spec.kind || 'selected');
            el.dataset.abdePrevOutline = el.style.outline || '';
            el.dataset.abdePrevOutlineOffset = el.style.outlineOffset || '';
            el.dataset.abdePrevBg = el.style.backgroundColor || '';

            el.style.outline = `2px solid ${borderColor}`;
            el.style.outlineOffset = '3px';
            el.style.backgroundColor = hexToRgba(borderColor, 0.11);

            const badges = Array.isArray(spec.badges) ? spec.badges : [];
            if (badges.length > 0) {
              const pill = document.createElement('span');
              pill.className = 'abde-badge';
              pill.style.backgroundColor = borderColor;
              pill.textContent = badges.map((b) => `${b.shortLabel} ${b.pct}%`).join(' · ');
              el.appendChild(pill);
            }
          }
          resolve();
        });
      });
    }
  }

  async function clearHighlights() {
    const highlighted = [...document.querySelectorAll('[data-abde-highlight]')];
    const badges = [...document.querySelectorAll('.abde-badge')];
    if (highlighted.length === 0 && badges.length === 0) return;

    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        for (const badge of badges) {
          badge.remove();
        }
        for (const el of highlighted) {
          el.style.outline = el.dataset.abdePrevOutline || '';
          el.style.outlineOffset = el.dataset.abdePrevOutlineOffset || '';
          el.style.backgroundColor = el.dataset.abdePrevBg || '';
          delete el.dataset.abdePrevOutline;
          delete el.dataset.abdePrevOutlineOffset;
          delete el.dataset.abdePrevBg;
          el.removeAttribute('data-abde-highlight');
        }
        resolve();
      });
    });
  }

  ns.applyHighlights = applyHighlights;
  ns.clearHighlights = clearHighlights;
})();
