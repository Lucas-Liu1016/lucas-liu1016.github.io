(function () {
  'use strict';

  var i18n = (function () {
    try {
      var element = document.getElementById('atlas-i18n');
      return element ? JSON.parse(element.textContent || '{}') : {};
    } catch (error) {
      return {};
    }
  })();

  function t(key, fallback) {
    return i18n[key] || fallback;
  }

  function fmt(template) {
    var args = Array.prototype.slice.call(arguments, 1);
    var index = 0;
    return String(template).replace(/%s/g, function () {
      return index < args.length ? args[index++] : '%s';
    });
  }

  var root = document.querySelector('[data-search-root]');
  if (!root) return;

  var form = root.querySelector('[data-search-form]');
  var input = root.querySelector('[data-search-input]');
  var clearButton = root.querySelector('[data-search-clear]');
  var panel = root.querySelector('[data-search-panel]');
  var status = root.querySelector('[data-search-status]');
  var results = root.querySelector('[data-search-results]');
  var meta = document.querySelector('meta[name="atlas-search-index"]');

  if (!input || !panel || !status || !results) return;

  var indexUrl = (meta && meta.getAttribute('content')) || '/search.json';
  var limit = parseInt(input.getAttribute('data-limit'), 10);
  if (!limit || limit < 1) limit = 8;

  var state = {
    loaded: false,
    items: []
  };
  var pending = null;
  var debounceTimer = 0;
  var currentResults = [];
  var activeIndex = -1;
  var composing = false;

  function normalize(value) {
    var text = String(value == null ? '' : value);
    try {
      text = text.normalize('NFKC');
    } catch (error) {
      /* older engines */
    }
    return text.toLowerCase();
  }

  function splitTerms(query) {
    var seen = Object.create(null);
    return normalize(query).split(/\s+/).filter(function (term) {
      if (!term || seen[term]) return false;
      seen[term] = true;
      return true;
    }).slice(0, 8);
  }

  function openPanel() {
    panel.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function closePanel() {
    panel.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    currentResults.forEach(function (link) {
      link.classList.remove('is-active');
    });
    activeIndex = -1;
  }

  function updateClear() {
    if (!clearButton) return;
    clearButton.hidden = input.value.length === 0;
  }

  function loadIndex() {
    if (state.loaded) return Promise.resolve(state.items);
    if (pending) return pending;

    pending = window.fetch(indexUrl, { credentials: 'same-origin' })
      .then(function (response) {
        if (!response.ok) throw new Error('Search index request failed: ' + response.status);
        return response.json();
      })
      .then(function (data) {
        state.items = data && Array.isArray(data.items) ? data.items : [];
        state.loaded = true;
        pending = null;
        return state.items;
      }, function (error) {
        pending = null;
        throw error;
      });

    return pending;
  }

  function scoreItem(item, terms) {
    var title = normalize(item.title);
    var tags = normalize((item.tags || []).join(' '));
    var categories = normalize((item.categories || []).join(' '));
    var content = normalize(item.content);
    var score = 0;

    for (var i = 0; i < terms.length; i += 1) {
      var term = terms[i];
      var hit = false;
      if (title.indexOf(term) !== -1) { score += 12; hit = true; }
      if (tags.indexOf(term) !== -1) { score += 5; hit = true; }
      if (categories.indexOf(term) !== -1) { score += 3; hit = true; }
      if (content.indexOf(term) !== -1) { score += 1; hit = true; }
      if (!hit) return 0;
    }

    return score;
  }

  function highlight(container, text, terms) {
    var value = String(text == null ? '' : text);
    if (!terms.length || !value) {
      container.textContent = value;
      return;
    }

    var lower = value.toLowerCase();
    var ranges = [];
    terms.forEach(function (term) {
      var from = 0;
      while (from < lower.length) {
        var index = lower.indexOf(term, from);
        if (index === -1) break;
        ranges.push([index, index + term.length]);
        from = index + term.length;
      }
    });

    if (!ranges.length) {
      container.textContent = value;
      return;
    }

    ranges.sort(function (a, b) {
      return a[0] - b[0];
    });

    var merged = [];
    ranges.forEach(function (range) {
      var last = merged[merged.length - 1];
      if (last && range[0] <= last[1]) {
        last[1] = Math.max(last[1], range[1]);
      } else {
        merged.push([range[0], range[1]]);
      }
    });

    var cursor = 0;
    merged.forEach(function (range) {
      if (range[0] > cursor) {
        container.appendChild(document.createTextNode(value.slice(cursor, range[0])));
      }
      var mark = document.createElement('mark');
      mark.textContent = value.slice(range[0], range[1]);
      container.appendChild(mark);
      cursor = range[1];
    });
    if (cursor < value.length) {
      container.appendChild(document.createTextNode(value.slice(cursor)));
    }
  }

  function makeSnippet(item, terms) {
    var content = String(item.content || '').replace(/\s+/g, ' ').trim();
    if (!content) return '';
    var lower = content.toLowerCase();
    var hit = -1;
    terms.forEach(function (term) {
      var index = lower.indexOf(term);
      if (index !== -1 && (hit === -1 || index < hit)) hit = index;
    });
    var start = hit > 36 ? hit - 30 : 0;
    var end = Math.min(content.length, start + 108);
    var snippet = content.slice(start, end);
    if (start > 0) snippet = '…' + snippet;
    if (end < content.length) snippet = snippet + '…';
    return snippet;
  }

  function setActive(index) {
    activeIndex = index;
    currentResults.forEach(function (link, i) {
      link.classList.toggle('is-active', i === index);
    });
    if (index >= 0 && currentResults[index]) {
      input.setAttribute('aria-activedescendant', currentResults[index].id);
      currentResults[index].scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function buildResult(item, terms) {
    var listItem = document.createElement('li');
    listItem.className = 'search-result';

    var link = document.createElement('a');
    link.className = 'search-result-link';
    link.href = item.url || '/';

    var kind = document.createElement('span');
    kind.className = 'search-result-kind';
    kind.textContent = item.type === 'page' ? t('searchKindPage', 'Page') : t('searchKindPost', 'Post');

    var title = document.createElement('span');
    title.className = 'search-result-title';
    highlight(title, item.title || t('untitled', 'Untitled'), terms);

    var metaParts = [];
    if (item.date) metaParts.push(item.date);
    if (item.categories && item.categories.length) metaParts.push(item.categories.join(' · '));
    if (item.tags && item.tags.length) metaParts.push(item.tags.map(function (tag) { return '#' + tag; }).join(' '));

    link.appendChild(kind);
    link.appendChild(title);
    if (metaParts.length) {
      var metaLine = document.createElement('span');
      metaLine.className = 'search-result-meta';
      metaLine.textContent = metaParts.join('  ·  ');
      link.appendChild(metaLine);
    }

    var snippetText = makeSnippet(item, terms);
    if (snippetText) {
      var snippet = document.createElement('span');
      snippet.className = 'search-result-snippet';
      highlight(snippet, snippetText, terms);
      link.appendChild(snippet);
    }

    listItem.appendChild(link);
    return listItem;
  }

  function render(query) {
    var terms = splitTerms(query);
    if (!terms.length) {
      status.textContent = '';
      results.textContent = '';
      currentResults = [];
      closePanel();
      return;
    }

    var matches = state.items
      .map(function (item, index) {
        return { item: item, index: index, score: scoreItem(item, terms) };
      })
      .filter(function (entry) {
        return entry.score > 0;
      })
      .sort(function (a, b) {
        if (b.score !== a.score) return b.score - a.score;
        var aDate = String(a.item.date || '');
        var bDate = String(b.item.date || '');
        if (bDate !== aDate) return bDate.localeCompare(aDate);
        return a.index - b.index;
      });

    var total = matches.length;
    var shown = matches.slice(0, limit);

    results.textContent = '';
    currentResults = [];
    activeIndex = -1;
    input.removeAttribute('aria-activedescendant');

    shown.forEach(function (entry, index) {
      var node = buildResult(entry.item, terms);
      results.appendChild(node);
      var link = node.querySelector('a');
      if (link) {
        link.id = 'atlas-search-result-' + index;
        link.addEventListener('mouseenter', function () {
          setActive(index);
        });
        currentResults.push(link);
      }
    });

    if (!total) {
      status.textContent = t('searchEmpty', 'No matches. Try another keyword.');
      openPanel();
      return;
    }

    status.textContent = total > shown.length
      ? fmt(t('searchFoundLimited', '%s results, showing the first %s.'), total, shown.length)
      : (total === 1 ? t('searchFoundOne', '1 result.') : fmt(t('searchFound', '%s results.'), total));
    openPanel();
  }

  function executeSearch() {
    window.clearTimeout(debounceTimer);
    var query = input.value.trim();
    if (!query) {
      status.textContent = '';
      results.textContent = '';
      currentResults = [];
      closePanel();
      return;
    }

    openPanel();
    status.textContent = t('searchLoading', 'Searching…');
    results.textContent = '';
    currentResults = [];
    activeIndex = -1;
    input.removeAttribute('aria-activedescendant');

    loadIndex().then(function () {
      if (input.value.trim() === query) {
        render(query);
      }
    }, function () {
      if (input.value.trim() === query) {
        status.textContent = t('searchError', 'The search index is unavailable. Please try again later.');
        openPanel();
      }
    });
  }

  function scheduleSearch() {
    window.clearTimeout(debounceTimer);
    if (!input.value.trim()) {
      executeSearch();
      return;
    }
    debounceTimer = window.setTimeout(executeSearch, 160);
  }

  input.addEventListener('input', function () {
    updateClear();
    if (composing) return;
    scheduleSearch();
  });

  input.addEventListener('compositionstart', function () {
    composing = true;
  });

  input.addEventListener('compositionend', function () {
    composing = false;
    updateClear();
    scheduleSearch();
  });

  input.addEventListener('focus', function () {
    if (input.value.trim()) {
      scheduleSearch();
    } else {
      loadIndex().catch(function () {
        /* errors surface only when a search is attempted */
      });
    }
  });

  input.addEventListener('keydown', function (event) {
    if (event.isComposing || event.keyCode === 229) return;

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (panel.hidden || !currentResults.length) return;
      event.preventDefault();
      var next;
      if (event.key === 'ArrowDown') {
        next = activeIndex < currentResults.length - 1 ? activeIndex + 1 : 0;
      } else {
        next = activeIndex > 0 ? activeIndex - 1 : currentResults.length - 1;
      }
      setActive(next);
      return;
    }

    if (event.key === 'Enter') {
      var target = activeIndex >= 0 ? currentResults[activeIndex] : currentResults[0];
      if (target) {
        event.preventDefault();
        window.location.href = target.href;
      }
      return;
    }

    if (event.key === 'Escape') {
      if (!panel.hidden) {
        event.preventDefault();
        event.stopPropagation();
        closePanel();
        input.focus();
      }
    }
  });

  root.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !panel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closePanel();
      input.focus();
    }
  });

  if (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      executeSearch();
    });
  }

  if (clearButton) {
    clearButton.addEventListener('click', function () {
      input.value = '';
      updateClear();
      status.textContent = '';
      results.textContent = '';
      currentResults = [];
      activeIndex = -1;
      closePanel();
      input.focus();
    });
  }

  document.addEventListener('click', function (event) {
    if (panel.hidden) return;
    if (!root.contains(event.target)) closePanel();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.defaultPrevented || event.isComposing) return;
    var target = event.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;

    event.preventDefault();
    var mobile = window.matchMedia('(max-width: 980px)').matches;
    var drawerOpen = document.body.classList.contains('sidebar-open');
    if (mobile && !drawerOpen) {
      var opener = document.querySelector('[data-search-open]');
      if (opener) {
        opener.click();
      } else {
        input.focus();
      }
    } else {
      input.focus();
      input.select();
    }
  });

  updateClear();
})();
