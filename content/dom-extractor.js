(() => {
  const ns = (globalThis.__ABDE__ = globalThis.__ABDE__ || {});

  const HASH_CLASS_RE = /^(css|sc|jss|emotion|chakra|tw)-|_+[a-z0-9]{4,}$|[A-Z0-9]{6,}/;

  function isElementVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest('#abde-floating-root, #abde-picker-banner')) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function cleanText(raw) {
    return String(raw || '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getCleanElementText(el) {
    if (!el) return '';
    if (el.querySelector && el.querySelector('.abde-badge, #abde-floating-root')) {
      const clone = el.cloneNode(true);
      clone
        .querySelectorAll('.abde-badge, #abde-floating-root, script, style, noscript')
        .forEach((n) => n.remove());
      return cleanText(clone.innerText || clone.textContent || el.getAttribute?.('aria-label'));
    }
    return cleanText(el.innerText || el.textContent || el.getAttribute?.('aria-label'));
  }

  function isStableClass(cls) {
    if (!cls || cls.length > 36) return false;
    if (cls.startsWith('abde-')) return false;
    if (HASH_CLASS_RE.test(cls)) return false;
    return /^[a-z][a-z0-9_-]*$/i.test(cls);
  }

  function escapeIdent(val) {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
      return CSS.escape(val);
    }
    return String(val).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
  }

  function generateRobustSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id && !/\d{4,}/.test(el.id) && !HASH_CLASS_RE.test(el.id)) {
      return `#${escapeIdent(el.id)}`;
    }

    const parts = [];
    let current = el;
    let depth = 0;

    while (current && current.nodeType === 1 && current !== document.body && depth < 5) {
      let part = current.tagName.toLowerCase();

      const testId = current.getAttribute('data-testid') || current.getAttribute('data-test');
      if (testId) {
        parts.unshift(`${part}[data-testid="${testId.replace(/"/g, '\\"')}"]`);
        break;
      }

      if (current.id && !/\d{4,}/.test(current.id) && !HASH_CLASS_RE.test(current.id)) {
        parts.unshift(`#${escapeIdent(current.id)}`);
        break;
      }

      const role = current.getAttribute('role');
      if (role) {
        part += `[role="${role}"]`;
      } else {
        const classes = [...current.classList].filter(isStableClass).slice(0, 2);
        if (classes.length) {
          part += classes.map((c) => `.${escapeIdent(c)}`).join('');
        }
      }

      parts.unshift(part);
      current = current.parentElement;
      depth++;
    }

    return parts.join(' > ');
  }

  function inferOptionListSelector(clickedEl, containerEl) {
    if (!clickedEl) return '';
    const scope = containerEl || document.body;

    // 1. Check semantic roles or input wrappers
    const optionAncestor = clickedEl.closest(
      'label, [role="radio"], [role="checkbox"], [role="option"], li, .option, .answer, .choice'
    );
    const target = optionAncestor && scope.contains(optionAncestor) ? optionAncestor : clickedEl;

    const tag = target.tagName.toLowerCase();
    const role = target.getAttribute('role');
    if (role && ['radio', 'checkbox', 'option'].includes(role)) {
      const sel = `[role="${role}"]`;
      if (scope.querySelectorAll(sel).length >= 2) return sel;
    }

    const stableClasses = [...target.classList].filter(isStableClass);
    for (const cls of stableClasses) {
      const sel = `${tag}.${escapeIdent(cls)}`;
      if (scope.querySelectorAll(sel).length >= 2) {
        return sel;
      }
    }

    if (target.parentElement) {
      const parentSel = generateRobustSelector(target.parentElement);
      const childSel = parentSel ? `${parentSel} > ${tag}` : tag;
      if (scope.querySelectorAll(childSel).length >= 2) {
        return childSel;
      }
    }

    return generateRobustSelector(target);
  }

  function clearOptionTags() {
    document.querySelectorAll('[data-abde-opt-id]').forEach((el) => {
      el.removeAttribute('data-abde-opt-id');
    });
  }

  function detectHeuristicCandidates() {
    const strategies = [
      () => {
        // Radio or checkbox groups wrapped in labels or option containers
        const inputs = [...document.querySelectorAll('input[type="radio"], input[type="checkbox"]')].filter(
          (inp) => !inp.closest('#abde-floating-root') && isElementVisible(inp.closest('label') || inp)
        );
        if (inputs.length < 2) return null;

        // Group by input name if present
        const groups = new Map();
        for (const inp of inputs) {
          const key = inp.name || '__default__';
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push(inp);
        }
        const bestGroup = [...groups.values()].sort((a, b) => b.length - a.length)[0];
        if (!bestGroup || bestGroup.length < 2) return null;

        const optionEls = bestGroup.map((inp) => {
          if (inp.id) {
            const linked = document.querySelector(`label[for="${escapeIdent(inp.id)}"]`);
            if (linked && isElementVisible(linked)) return linked;
          }
          return inp.closest('label, .option, .answer, .choice, li, div') || inp;
        });

        let commonParent = optionEls[0].parentElement;
        while (commonParent && !optionEls.every((el) => commonParent.contains(el))) {
          commonParent = commonParent.parentElement;
        }
        const container =
          commonParent?.closest('fieldset, form, .que, .question, .question-card, [role="listitem"], section, article') ||
          commonParent ||
          document.body;

        return { container, optionEls };
      },
      () => {
        // ARIA radiogroup / listbox / checkboxes
        const groups = [...document.querySelectorAll('[role="radiogroup"], [role="listbox"], .answer')].filter(
          isElementVisible
        );
        for (const group of groups) {
          const items = [...group.querySelectorAll('[role="radio"], [role="checkbox"], [role="option"], > div, > label')].filter(
            isElementVisible
          );
          if (items.length >= 2) {
            const container = group.closest('.que, .question, .question-card, [role="listitem"], section, article, form') || group.parentElement || group;
            return { container, optionEls: items };
          }
        }
        return null;
      },
      () => {
        // Generic quiz option buttons / cards
        const selectors = [
          '.quiz-options > *',
          '.options > button',
          '.options > label',
          '.answers > *',
          '[data-option]',
          'button[data-answer]',
        ];
        for (const sel of selectors) {
          const items = [...document.querySelectorAll(sel)].filter(isElementVisible);
          if (items.length >= 2 && items.length <= 15) {
            const container = items[0].closest('.question-card, .question, section, main, article') || document.body;
            return { container, optionEls: items };
          }
        }
        return null;
      },
      () => {
        // Sequential A/B/C/D letter-badge option cards
        const letterRe = /^([A-J])(?:\s|[).\:-])(.+)$/;
        const parents = document.querySelectorAll('div, ul, ol, section, form');
        for (const parent of parents) {
          if (parent.closest('nav, aside, header, footer, #abde-floating-root')) continue;
          if (!isElementVisible(parent)) continue;
          const children = [...parent.children].filter(isElementVisible);
          if (children.length < 2 || children.length > 10) continue;

          const allSequential = children.every((child, idx) => {
            const txt = cleanText(child.innerText || child.textContent);
            const match = txt.match(letterRe);
            return Boolean(match && match[1] === String.fromCharCode(65 + idx) && match[2].trim().length > 0);
          });
          if (allSequential) {
            const container =
              parent.closest('.question-card, .question, section, article, main, form') ||
              parent.parentElement ||
              parent;
            return { container, optionEls: children };
          }
        }
        return null;
      },
      () => {
        // Broadened Spanish/English option sibling groups
        const candidates = [
          ...document.querySelectorAll('[class*="opcion" i], [class*="option" i], [class*="respuesta" i]'),
        ].filter(
          (el) => !el.closest('nav, aside, header, footer, #abde-floating-root') && isElementVisible(el)
        );
        const byParent = new Map();
        for (const el of candidates) {
          const parent = el.parentElement;
          if (!parent) continue;
          if (!byParent.has(parent)) byParent.set(parent, []);
          byParent.get(parent).push(el);
        }
        for (const [parent, group] of byParent.entries()) {
          if (group.length < 2 || group.length > 10) continue;
          if (group.every((el) => cleanText(el.innerText || el.textContent).length > 0)) {
            const container =
              parent.closest('.question-card, .question, section, article, main, form') ||
              parent.parentElement ||
              parent;
            return { container, optionEls: group };
          }
        }
        return null;
      },
    ];

    for (const run of strategies) {
      const found = run();
      if (found && found.optionEls.length >= 2) return found;
    }
    return null;
  }

  function extractStemFromNode(node, optionTexts) {
    if (!node) return '';
    const clone = node.cloneNode(true);
    clone
      .querySelectorAll('#abde-floating-root, #abde-picker-banner, .abde-badge, nav, aside, footer, script, style, noscript')
      .forEach((n) => n.remove());

    clone.querySelectorAll('label, [role="radio"], [role="checkbox"], [role="option"], button, li, div').forEach((child) => {
      const t = cleanText(child.innerText || child.textContent);
      if (t && optionTexts.has(t)) {
        child.remove();
      }
    });

    return cleanText(clone.innerText || clone.textContent);
  }

  function extractQuestionStem(container, optionEls) {
    if (!container) return '';
    const optionTexts = new Set(optionEls.map((el) => getCleanElementText(el)).filter(Boolean));

    // Walk up if the immediate option wrapper doesn't contain the question prompt itself
    let current = container;
    for (let depth = 0; current && depth < 5; depth++) {
      const stem = extractStemFromNode(current, optionTexts);
      if (stem.length >= 8) {
        return stem.slice(0, 8000);
      }
      if (current === document.body) break;
      current = current.parentElement;
    }

    // Fallback: collect heading/paragraph text inside container or its parent
    const fallbackRoot = container.parentElement || container;
    const blocks = [...fallbackRoot.querySelectorAll('h1, h2, h3, h4, p, legend, .qtext, .question-text, .q-title')]
      .filter((el) => !optionEls.some((o) => o.contains(el) || el.contains(o)))
      .map((el) => getCleanElementText(el))
      .filter(Boolean);
    return blocks.join('\n').slice(0, 8000);
  }

  function detectMode(optionEls) {
    const hasCheckbox = optionEls.some((el) => {
      if (el.matches('input[type="checkbox"], [role="checkbox"]')) return true;
      return Boolean(el.querySelector('input[type="checkbox"], [role="checkbox"]'));
    });
    return hasCheckbox ? 'noul' : 'choice';
  }

  function extractFrame(savedSelectors) {
    clearOptionTags();
    ns.clearHighlights?.();

    let container = null;
    let optionEls = [];
    let usedSavedSelectors = false;

    if (savedSelectors?.optionSelector) {
      const scope = savedSelectors.containerSelector
        ? document.querySelector(savedSelectors.containerSelector)
        : document;
      if (scope) {
        const matched = [...scope.querySelectorAll(savedSelectors.optionSelector)].filter(isElementVisible);
        if (matched.length >= 2) {
          container = scope === document ? document.body : scope;
          optionEls = matched;
          usedSavedSelectors = true;
        }
      }
    }

    if (optionEls.length < 2) {
      const heuristic = detectHeuristicCandidates();
      if (heuristic) {
        container = heuristic.container;
        optionEls = heuristic.optionEls;
      }
    }

    if (optionEls.length < 2) {
      return null;
    }

    // Deduplicate and cap at 25 options
    const seenTexts = new Set();
    const uniqueEls = [];
    const options = [];

    for (const el of optionEls) {
      if (uniqueEls.length >= 25) break;
      const text = getCleanElementText(el);
      if (!text || seenTexts.has(text)) continue;
      seenTexts.add(text);
      const id = `opt_${options.length}`;
      el.setAttribute('data-abde-opt-id', id);
      uniqueEls.push(el);
      options.push({ id, text: text.slice(0, 800) });
    }

    if (options.length < 2) return null;

    const questionText = extractQuestionStem(container, uniqueEls);
    const mode = detectMode(uniqueEls);

    return {
      pageTitle: cleanText(document.title),
      url: location.href,
      questionText,
      mode,
      options,
      usedSavedSelectors,
    };
  }

  function createQuestionObserver(containerSelector, onChange) {
    let debounceTimer = null;
    let lastSignature = '';

    const EXT_SELECTOR = '#abde-floating-root, #abde-picker-banner, #abde-highlight-styles, .abde-badge';
    const SKIP_TEXT_SELECTOR = `${EXT_SELECTOR}, script, style, noscript`;

    const isExtensionNode = (node) => {
      if (!node) return false;
      const el = node.nodeType === 1 ? node : node.parentElement;
      return Boolean(el && el.closest(EXT_SELECTOR));
    };

    const computeSignature = () => {
      const root = (containerSelector && document.querySelector(containerSelector)) || document.body;
      if (!root) return '';
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const chunks = [];
      let current;
      while ((current = walker.nextNode())) {
        const parent = current.parentElement;
        if (parent && parent.closest(SKIP_TEXT_SELECTOR)) continue;
        const t = cleanText(current.nodeValue);
        if (t) chunks.push(t);
      }
      const raw = cleanText(chunks.join(' '));
      return `${raw.length}:${raw.slice(0, 400)}`;
    };

    lastSignature = computeSignature();

    const observer = new MutationObserver((mutations) => {
      const relevant = mutations.some((m) => {
        if (isExtensionNode(m.target)) return false;
        if (m.type === 'childList') {
          const changedNodes = [...m.addedNodes, ...m.removedNodes];
          if (changedNodes.length > 0 && changedNodes.every(isExtensionNode)) {
            return false;
          }
        }
        return true;
      });
      if (!relevant) return;

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const nextSig = computeSignature();
        if (nextSig && nextSig !== lastSignature) {
          lastSignature = nextSig;
          onChange(nextSig);
        }
      }, 500);
    });

    const targetNode = (containerSelector && document.querySelector(containerSelector)) || document.body;
    if (targetNode) {
      observer.observe(targetNode, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    return () => {
      clearTimeout(debounceTimer);
      observer.disconnect();
    };
  }

  ns.generateRobustSelector = generateRobustSelector;
  ns.inferOptionListSelector = inferOptionListSelector;
  ns.extractFrame = extractFrame;
  ns.createQuestionObserver = createQuestionObserver;
})();
