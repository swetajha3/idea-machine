// Idea Machine — front-end logic.
// The browser never sees the API key: it only talks to our own /api/generate.

(function () {
  'use strict';

  const TITLE_LIMIT = 70;
  const HISTORY_KEY = 'im-history';
  const THEME_KEY = 'im-theme';
  const HISTORY_MAX = 5;
  const REQUEST_TIMEOUT_MS = 45000;

  const TYPE_LABELS = { song: 'Song', film: 'Short film' };
  const TONE_LABELS = { emotional: 'Emotional', dreamy: 'Dreamy', dark: 'Dark', hype: 'Hype', funny: 'Funny' };
  const LOADING_STEPS = {
    all: ['Writing your titles…', 'Crafting the description…', 'Picking hashtags…', 'Almost there…'],
    titles: ['Writing new titles…'],
    description: ['Rewriting the description…'],
    hashtags: ['Finding fresh hashtags…'],
  };

  // ---------- Elements ----------
  const $ = (id) => document.getElementById(id);
  const form = $('idea-form');
  const topicEl = $('topic');
  const artistEl = $('artist');
  const topicCounter = $('topic-counter');
  const topicError = $('topic-error');
  const generateBtn = $('generate-btn');
  const resultsEl = $('results');
  const statusEl = $('status');
  const emptyState = $('empty-state');
  const errorState = $('error-state');
  const errorMessage = $('error-message');
  const retryBtn = $('retry-btn');
  const output = $('output');
  const loadingText = $('loading-text');
  const loadingLabel = $('loading-label');
  const titleList = $('title-list');
  const descriptionEl = $('description');
  const hashtagsEl = $('hashtags');
  const hashtagCount = $('hashtag-count');
  const demoBadge = $('demo-badge');
  const recentBox = $('recent');
  const recentList = $('recent-list');
  const themeToggle = $('theme-toggle');

  const cards = {
    titles: $('card-titles'),
    description: $('card-description'),
    hashtags: $('card-hashtags'),
  };

  // ---------- State ----------
  let current = null;      // { id, input, result, demo, time }
  let lastAction = null;   // what "Try again" should repeat
  let busy = false;
  let loadingTimer = null;

  const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- Safe localStorage ----------
  function storageGet(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }
  function storageSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* storage full or blocked — the app still works without it */
    }
  }

  // ---------- Theme ----------
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    const next = theme === 'dark' ? 'light' : 'dark';
    themeToggle.setAttribute('aria-label', `Switch to ${next} theme`);
  }
  themeToggle.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
  });
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

  // ---------- Inputs ----------
  function getInput() {
    return {
      topic: topicEl.value.trim(),
      type: form.elements.type.value || 'song',
      tone: form.elements.tone.value || 'emotional',
      artist: artistEl.value.trim(),
    };
  }

  function setInput(input) {
    topicEl.value = input.topic || '';
    artistEl.value = input.artist || '';
    const typeRadio = form.querySelector(`input[name="type"][value="${input.type}"]`);
    const toneRadio = form.querySelector(`input[name="tone"][value="${input.tone}"]`);
    if (typeRadio) typeRadio.checked = true;
    if (toneRadio) toneRadio.checked = true;
    updateCounter();
    clearTopicError();
  }

  function updateCounter() {
    const n = topicEl.value.length;
    topicCounter.textContent = `${n} / 500`;
    topicCounter.classList.toggle('is-near', n > 450);
  }

  function showTopicError() {
    topicError.hidden = false;
    topicEl.setAttribute('aria-invalid', 'true');
    topicEl.focus();
  }
  function clearTopicError() {
    topicError.hidden = true;
    topicEl.removeAttribute('aria-invalid');
  }

  topicEl.addEventListener('input', () => {
    updateCounter();
    if (topicEl.value.trim()) clearTopicError();
  });

  // Keyboard shortcut: Ctrl+Enter / Cmd+Enter
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  $('shortcut-hint').textContent = isMac ? '⌘ ↵' : 'Ctrl ↵';
  generateBtn.setAttribute('aria-keyshortcuts', isMac ? 'Meta+Enter' : 'Control+Enter');
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      generateAll();
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    generateAll();
  });

  // Example topics in the empty state
  document.querySelectorAll('.example').forEach((btn) => {
    btn.addEventListener('click', () => {
      setInput({ topic: btn.dataset.topic, type: btn.dataset.type, tone: btn.dataset.tone, artist: artistEl.value });
      topicEl.focus();
      announce('Example added. Press Generate when ready.');
    });
  });

  // ---------- Generating ----------
  function generateAll() {
    if (busy) return;
    const input = getInput();
    if (!input.topic) {
      showTopicError();
      return;
    }
    run({ section: 'all', input });
  }

  function regenerateSection(section) {
    if (busy || !current) return;
    if (section === 'all') {
      // Use what is in the form now (the user may have tweaked it)
      const input = getInput();
      if (!input.topic) {
        showTopicError();
        return;
      }
      run({ section: 'all', input });
      return;
    }
    run({ section, input: current.input, previous: current.result[section] });
  }

  async function run(action) {
    lastAction = action;
    setBusy(true, action.section);
    hide(errorState);

    try {
      const data = await callApi(action);
      const result = { titles: data.titles, description: data.description, hashtags: data.hashtags };

      if (action.section === 'all') {
        current = { id: Date.now(), input: action.input, result, demo: !!data.demo, time: Date.now() };
      } else {
        current.result = { ...current.result, [action.section]: result[action.section] };
        current.demo = !!data.demo;
      }

      saveToHistory(current);
      setBusy(false);
      render(action.section);
      announce(action.section === 'all' ? 'Your results are ready.' : `New ${action.section} are ready.`);
    } catch (err) {
      setBusy(false);
      showError(err.message || 'Something went wrong. Please try again.');
    }
  }

  async function callApi({ section, input, previous }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    let res;
    try {
      res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, section, previous }),
        signal: controller.signal,
      });
    } catch (e) {
      throw new Error(
        e.name === 'AbortError'
          ? 'That took too long. Please try again.'
          : "Couldn't connect. Check your internet connection and try again."
      );
    } finally {
      clearTimeout(timer);
    }

    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      /* not JSON — handled below */
    }

    if (!res.ok || !data || data.error) {
      throw new Error((data && data.error) || 'Something went wrong on our side. Please try again.');
    }
    if (!Array.isArray(data.titles) || typeof data.description !== 'string' || !Array.isArray(data.hashtags)) {
      throw new Error('The results came back incomplete. Please try again.');
    }
    return data;
  }

  // ---------- Loading state ----------
  function setBusy(isBusy, section) {
    busy = isBusy;
    generateBtn.disabled = isBusy;
    document.querySelectorAll('[data-regen]').forEach((b) => { b.disabled = isBusy; });
    resultsEl.setAttribute('aria-busy', String(isBusy));
    clearInterval(loadingTimer);

    if (!isBusy) {
      hide(loadingText);
      Object.values(cards).forEach((c) => c.classList.remove('is-loading'));
      return;
    }

    // Show the loading message (rotating through a few friendly steps)
    const steps = LOADING_STEPS[section] || LOADING_STEPS.all;
    let i = 0;
    loadingLabel.textContent = steps[0];
    announce(steps[0]);
    show(loadingText);
    if (steps.length > 1) {
      loadingTimer = setInterval(() => {
        i = Math.min(i + 1, steps.length - 1);
        loadingLabel.textContent = steps[i];
      }, 2200);
    }

    hide(emptyState);
    show(output);

    const sections = section === 'all' ? ['titles', 'description', 'hashtags'] : [section];
    sections.forEach(showSkeleton);

    if (section === 'all' && window.innerWidth < 900) {
      resultsEl.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    }
  }

  function showSkeleton(section) {
    cards[section].classList.add('is-loading');
    if (section === 'titles') {
      titleList.replaceChildren(...Array.from({ length: 5 }, () => {
        const li = el('li');
        li.append(el('span', 'skeleton skeleton-title'));
        return li;
      }));
    } else if (section === 'description') {
      const stack = el('div', 'skeleton-stack');
      [92, 100, 96, 70, 0, 100, 88, 54].forEach((w) => {
        const line = el('span', 'skeleton');
        line.style.width = w ? `${w}%` : '0';
        if (!w) line.style.height = '0.4rem';
        stack.append(line);
      });
      descriptionEl.replaceChildren(stack);
    } else if (section === 'hashtags') {
      hashtagCount.textContent = '';
      hashtagsEl.replaceChildren(...Array.from({ length: 12 }, () => {
        const li = el('li');
        li.append(el('span', 'skeleton skeleton-chip'));
        return li;
      }));
    }
  }

  // ---------- Rendering ----------
  function render(section = 'all') {
    if (!current) return;
    const { result } = current;
    hide(emptyState);
    hide(errorState);
    show(output);
    demoBadge.hidden = !current.demo;

    const sections = section === 'all' ? ['titles', 'description', 'hashtags'] : [section];
    sections.forEach((s) => {
      if (s === 'titles') renderTitles(result.titles);
      if (s === 'description') descriptionEl.textContent = result.description;
      if (s === 'hashtags') renderHashtags(result.hashtags);
      fadeIn(cards[s]);
    });

    renderRecent();
  }

  function renderTitles(titles) {
    titleList.replaceChildren(...titles.map((title, i) => {
      const length = Array.from(title).length;
      const tooLong = length > TITLE_LIMIT;

      const li = el('li', 'title-item' + (tooLong ? ' is-long' : ''));
      const text = el('span', 'title-text', title);

      const side = el('div', 'title-side');
      const count = el('span', 'char-count' + (tooLong ? ' is-long' : ''), tooLong ? `${length} chars · may be cut off` : `${length} chars`);
      count.title = tooLong ? 'YouTube may cut off titles longer than 70 characters' : 'Character count';

      const copyBtn = el('button', 'btn btn-secondary btn-small', 'Copy');
      copyBtn.type = 'button';
      copyBtn.dataset.label = 'Copy';
      copyBtn.setAttribute('aria-label', `Copy title ${i + 1}`);
      copyBtn.addEventListener('click', () => copyText(title, copyBtn));

      side.append(count, copyBtn);
      li.append(text, side);
      return li;
    }));
  }

  function renderHashtags(tags) {
    hashtagCount.textContent = `(${tags.length})`;
    hashtagsEl.replaceChildren(...tags.map((tag) => el('li', 'hashtag', tag)));
  }

  function fadeIn(node) {
    node.classList.remove('fade-in');
    void node.offsetWidth; // restart the animation
    node.classList.add('fade-in');
  }

  // ---------- Errors ----------
  function showError(message) {
    errorMessage.textContent = message;
    if (current) {
      render(); // put the previous results back so nothing is lost
    } else {
      hide(output);
      show(emptyState);
    }
    show(errorState);
    resultsEl.prepend(errorState);
    errorState.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
  }

  retryBtn.addEventListener('click', () => {
    if (!lastAction || busy) return;
    hide(errorState);
    if (lastAction.section === 'all') {
      generateAll();
    } else {
      run(lastAction);
    }
  });

  // ---------- Copy ----------
  async function copyText(text, button) {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (e) {
      // Fallback for older browsers / non-secure pages
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      area.remove();
    }

    if (!button) return;
    const label = button.dataset.label || 'Copy';
    clearTimeout(button._copyTimer);
    button.textContent = ok ? 'Copied ✓' : 'Copy failed';
    button.classList.toggle('is-copied', ok);
    announce(ok ? 'Copied to clipboard.' : 'Copy failed. Please select the text and copy it manually.');
    button._copyTimer = setTimeout(() => {
      button.textContent = label;
      button.classList.remove('is-copied');
    }, 1600);
  }

  $('copy-description-btn').addEventListener('click', (e) => {
    if (current) copyText(current.result.description, e.currentTarget);
  });
  $('copy-hashtags-btn').addEventListener('click', (e) => {
    if (current) copyText(current.result.hashtags.join(' '), e.currentTarget);
  });
  $('copy-all-btn').addEventListener('click', (e) => {
    if (!current) return;
    const { titles, description, hashtags } = current.result;
    const block = [
      'TITLES',
      ...titles.map((t, i) => `${i + 1}. ${t}`),
      '',
      'DESCRIPTION',
      description,
      '',
      'HASHTAGS',
      hashtags.join(' '),
    ].join('\n');
    copyText(block, e.currentTarget);
  });

  document.querySelectorAll('[data-regen]').forEach((btn) => {
    btn.addEventListener('click', () => regenerateSection(btn.dataset.regen));
  });

  // ---------- Recent (last 5, saved in this browser) ----------
  function loadHistory() {
    const list = storageGet(HISTORY_KEY, []);
    if (!Array.isArray(list)) return [];
    return list.filter((h) =>
      h && h.input && typeof h.input.topic === 'string' && h.result &&
      Array.isArray(h.result.titles) && typeof h.result.description === 'string' && Array.isArray(h.result.hashtags)
    );
  }

  function saveToHistory(entry) {
    const list = loadHistory().filter((h) => h.id !== entry.id);
    list.unshift(entry);
    storageSet(HISTORY_KEY, list.slice(0, HISTORY_MAX));
  }

  function renderRecent() {
    const list = loadHistory();
    recentBox.hidden = list.length === 0;
    recentList.replaceChildren(...list.map((entry) => {
      const li = el('li');
      const btn = el('button', 'recent-item' + (current && current.id === entry.id ? ' is-active' : ''));
      btn.type = 'button';
      if (current && current.id === entry.id) btn.setAttribute('aria-current', 'true');
      const meta = `${TYPE_LABELS[entry.input.type] || ''} · ${TONE_LABELS[entry.input.tone] || ''} · ${timeAgo(entry.time)}`;
      btn.setAttribute('aria-label', `Reopen: ${entry.input.topic} (${meta})`);
      btn.append(el('span', 'recent-topic', entry.input.topic), el('span', 'recent-meta', meta));
      btn.addEventListener('click', () => {
        if (busy) return;
        current = entry;
        setInput(entry.input);
        render();
        announce('Reopened a recent result.');
        if (window.innerWidth < 900) {
          resultsEl.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        }
      });
      li.append(btn);
      return li;
    }));
  }

  function timeAgo(time) {
    const mins = Math.round((Date.now() - time) / 60000);
    if (!time || isNaN(mins)) return '';
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.round(mins / 60);
    if (hours < 24) return `${hours} h ago`;
    return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  }

  // ---------- Helpers ----------
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text; // textContent = safe, never runs as HTML
    return node;
  }
  function show(node) { node.hidden = false; }
  function hide(node) { node.hidden = true; }
  function announce(message) {
    statusEl.textContent = '';
    setTimeout(() => { statusEl.textContent = message; }, 30);
  }

  // ---------- Start ----------
  updateCounter();
  renderRecent();
})();
