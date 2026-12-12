(() => {
  const ns = (globalThis.__ABDE__ = globalThis.__ABDE__ || {});

  let active = false;
  let step = 1; // 1 = container, 2 = single option
  let containerEl = null;
  let containerSelector = '';
  let hoveredEl = null;
  let prevOutline = '';
  let bannerEl = null;

  function showBanner(text) {
    if (window !== window.top) return;
    if (!bannerEl) {
      bannerEl = document.createElement('div');
      bannerEl.id = 'abde-picker-banner';
      Object.assign(bannerEl.style, {
        position: 'fixed',
        top: '14px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: '2147483647',
        background: '#0f172a',
        color: '#f8fafc',
        border: '1px solid #3b82f6',
        borderRadius: '10px',
        padding: '10px 16px',
        fontFamily: 'system-ui, -apple-system, sans-serif',
        fontSize: '13px',
        fontWeight: '600',
        boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
        pointerEvents: 'none',
      });
      document.documentElement.appendChild(bannerEl);
    }
    bannerEl.textContent = text;
  }

  function removeBanner() {
    if (bannerEl) {
      bannerEl.remove();
      bannerEl = null;
    }
  }

  function clearHover() {
    if (hoveredEl) {
      hoveredEl.style.outline = prevOutline;
      hoveredEl = null;
      prevOutline = '';
    }
  }

  function onMouseOver(e) {
    if (!active) return;
    const target = e.target;
    if (!target || target.closest('#abde-floating-root, #abde-picker-banner')) return;
    if (hoveredEl === target) return;
    clearHover();
    hoveredEl = target;
    prevOutline = target.style.outline || '';
    target.style.outline = step === 1 ? '2px dashed #3b82f6' : '2px dashed #22c55e';
  }

  function onClick(e) {
    if (!active) return;
    const target = e.target;
    if (!target || target.closest('#abde-floating-root, #abde-picker-banner')) return;
    e.preventDefault();
    e.stopPropagation();

    if (step === 1) {
      containerEl = target;
      containerSelector = ns.generateRobustSelector?.(target) || '';
      clearHover();
      step = 2;
      showBanner('Paso 2/2: Haz clic en UNA de las opciones de respuesta (Esc para cancelar)');
      return;
    }

    const optionSelector = ns.inferOptionListSelector?.(target, containerEl) || '';
    stopPicker();

    if (!optionSelector) return;

    chrome.runtime.sendMessage({
      type: 'ABDE_SAVE_SELECTORS',
      hostname: location.hostname,
      containerSelector,
      optionSelector,
    });
  }

  function onKeyDown(e) {
    if (active && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      stopPicker();
    }
  }

  function startPicker() {
    if (active) stopPicker();
    active = true;
    step = 1;
    containerEl = null;
    containerSelector = '';
    document.addEventListener('mouseover', onMouseOver, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeyDown, true);
    showBanner('Paso 1/2: Haz clic en el contenedor de la pregunta activa (Esc para cancelar)');
  }

  function stopPicker() {
    if (!active) return;
    active = false;
    clearHover();
    removeBanner();
    document.removeEventListener('mouseover', onMouseOver, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
  }

  ns.startPicker = startPicker;
  ns.stopPicker = stopPicker;
  ns.isPickerActive = () => active;
})();
