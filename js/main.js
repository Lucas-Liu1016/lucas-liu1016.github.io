(function () {
  'use strict';

  var body = document.body;
  var root = document.documentElement;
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
  var sidebar = document.getElementById('sidebar');
  var overlay = document.querySelector('[data-sidebar-overlay]');
  var toggles = Array.prototype.slice.call(document.querySelectorAll('[data-sidebar-toggle]'));
  var closeButtons = Array.prototype.slice.call(document.querySelectorAll('[data-sidebar-close]'));
  var searchOpeners = Array.prototype.slice.call(document.querySelectorAll('[data-search-open]'));
  var searchInput = document.getElementById('site-search');
  var mobileQuery = window.matchMedia('(max-width: 980px)');
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SIDEBAR_TRANSITION = 360;

  function isMobile() {
    return mobileQuery.matches;
  }

  function isSidebarOpen() {
    return body.classList.contains('sidebar-open');
  }

  function setExpanded(open) {
    toggles.forEach(function (button) {
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      button.setAttribute('aria-label', open ? t('sidebarClose', 'Close index') : t('sidebarOpen', 'Open index'));
    });
  }

  function focusableInSidebar() {
    if (!sidebar) return [];
    var selector = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.prototype.slice.call(sidebar.querySelectorAll(selector)).filter(function (element) {
      return element.offsetWidth > 0 || element.offsetHeight > 0 || element.getClientRects().length > 0;
    });
  }

  function setSidebar(open, options) {
    if (!sidebar) return;
    var opts = options || {};

    if (!isMobile()) {
      body.classList.remove('sidebar-open');
      sidebar.inert = false;
      setExpanded(false);
      if (overlay) overlay.setAttribute('aria-hidden', 'true');
      if (open && opts.focusSearch && searchInput) {
        searchInput.focus();
      }
      return;
    }

    body.classList.toggle('sidebar-open', open);
    setExpanded(open);
    sidebar.inert = !open;
    if (overlay) overlay.setAttribute('aria-hidden', open ? 'false' : 'true');

    if (open) {
      if (opts.focusSearch && searchInput) {
        window.setTimeout(function () {
          if (isSidebarOpen()) {
            searchInput.focus();
            searchInput.select();
          }
        }, reduceMotion ? 0 : SIDEBAR_TRANSITION);
      } else if (opts.moveFocus) {
        window.setTimeout(function () {
          if (!isSidebarOpen()) return;
          var closeButton = sidebar.querySelector('[data-sidebar-close]');
          if (closeButton) closeButton.focus();
        }, reduceMotion ? 0 : SIDEBAR_TRANSITION);
      }
    } else if (sidebar.contains(document.activeElement)) {
      var nextFocus = toggles[0] || searchOpeners[0];
      if (nextFocus) nextFocus.focus();
    }
  }

  function syncSidebar() {
    if (!sidebar) return;
    if (isMobile()) {
      var open = isSidebarOpen();
      sidebar.inert = !open;
      if (!open && overlay) overlay.setAttribute('aria-hidden', 'true');
      setExpanded(open);
    } else {
      body.classList.remove('sidebar-open');
      sidebar.inert = false;
      setExpanded(false);
      if (overlay) overlay.setAttribute('aria-hidden', 'true');
    }
  }

  syncSidebar();
  if (mobileQuery.addEventListener) {
    mobileQuery.addEventListener('change', syncSidebar);
  } else if (mobileQuery.addListener) {
    mobileQuery.addListener(syncSidebar);
  }

  toggles.forEach(function (button) {
    button.addEventListener('click', function () {
      if (isSidebarOpen()) {
        setSidebar(false);
      } else {
        setSidebar(true, { moveFocus: true });
      }
    });
  });

  closeButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      setSidebar(false);
    });
  });

  if (overlay) {
    overlay.addEventListener('click', function () {
      setSidebar(false);
    });
  }

  searchOpeners.forEach(function (button) {
    button.addEventListener('click', function () {
      if (!searchInput) {
        setSidebar(true, { moveFocus: true });
        return;
      }
      if (isMobile()) {
        setSidebar(true, { focusSearch: true });
      } else {
        searchInput.focus();
        searchInput.select();
      }
    });
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && isSidebarOpen() && isMobile()) {
      setSidebar(false);
    }
  });

  if (sidebar) {
    sidebar.addEventListener('keydown', function (event) {
      if (event.key !== 'Tab' || !isMobile() || !isSidebarOpen()) return;
      var items = focusableInSidebar();
      if (!items.length) return;
      var first = items[0];
      var last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  /* Reading progress, topbar state and back-to-top */
  var progress = document.querySelector('[data-reading-progress]');
  var article = document.querySelector('.post-content');
  var topbar = document.querySelector('.topbar');
  var backTop = document.querySelector('[data-back-to-top]');
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll('.post-toc a[href^="#"]'));
  var tocLookup = new Map();
  var tocHeadings = [];

  tocLinks.forEach(function (link) {
    var raw = link.getAttribute('href').slice(1);
    var id = raw;
    try {
      id = decodeURIComponent(raw);
    } catch (error) {
      id = raw;
    }
    if (!id) return;
    var heading = document.getElementById(id);
    if (heading) {
      tocLookup.set(heading, link);
      tocHeadings.push(heading);
    }
  });
  tocHeadings.sort(function (a, b) {
    return a.getBoundingClientRect().top - b.getBoundingClientRect().top;
  });

  var activeTocLink = null;

  function updateToc() {
    if (!tocHeadings.length) return;
    var active = null;
    for (var i = 0; i < tocHeadings.length; i += 1) {
      if (tocHeadings[i].getBoundingClientRect().top <= 150) {
        active = tocHeadings[i];
      } else {
        break;
      }
    }
    // Headings near the end of a post can never reach the 150px line
    // because the page stops scrolling before they get there.
    if (
      window.pageYOffset > 0 &&
      window.innerHeight + window.pageYOffset >= document.documentElement.scrollHeight - 2
    ) {
      active = tocHeadings[tocHeadings.length - 1];
    }
    if (active === activeTocLink) return;
    activeTocLink = active;
    tocLinks.forEach(function (link) {
      link.classList.remove('is-active');
      link.removeAttribute('aria-current');
    });
    if (active) {
      var link = tocLookup.get(active);
      if (link) {
        link.classList.add('is-active');
        link.setAttribute('aria-current', 'location');
      }
    }
  }

  function updateProgress() {
    if (!progress || !article) return;
    var rect = article.getBoundingClientRect();
    var top = rect.top + window.pageYOffset;
    var total = article.offsetHeight;
    var viewport = window.innerHeight;
    var end = top + total - viewport;
    if (end <= top) {
      progress.style.width = '0%';
      return;
    }
    var ratio = (window.pageYOffset - top) / (end - top);
    ratio = Math.min(1, Math.max(0, ratio));
    progress.style.width = (ratio * 100).toFixed(2) + '%';
  }

  function updateBackTop() {
    if (!backTop) return;
    backTop.classList.toggle('is-visible', window.pageYOffset > 420);
  }

  function updateTopbar() {
    if (!topbar) return;
    topbar.classList.toggle('is-scrolled', window.pageYOffset > 8);
  }

  var scrollQueued = false;
  function onScroll() {
    if (scrollQueued) return;
    scrollQueued = true;
    window.requestAnimationFrame(function () {
      scrollQueued = false;
      updateProgress();
      updateTopbar();
      updateBackTop();
      updateToc();
    });
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);

  if (backTop) {
    backTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  updateProgress();
  updateTopbar();
  updateBackTop();
  updateToc();

  /* Code blocks: language label + copy button */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () {
        return true;
      }).catch(function () {
        return legacyCopy(text);
      });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (error) {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }

  function enhanceCodeBlocks() {
    var blocks = document.querySelectorAll('.post-content pre');
    Array.prototype.forEach.call(blocks, function (pre) {
      if (pre.closest('.code-block')) return;

      var code = pre.querySelector('code');
      var classes = Array.prototype.slice.call((code ? code.classList : []));
      if (pre.classList) classes = classes.concat(Array.prototype.slice.call(pre.classList));
      var languageClass = classes.find(function (name) {
        return name.indexOf('language-') === 0;
      });
      var language = languageClass ? languageClass.slice('language-'.length) : '';
      if (!language || language === 'plaintext') language = languageClass ? t('plaintext', 'Plain text') : t('code', 'Code');

      var wrapper = document.createElement('div');
      wrapper.className = 'code-block';
      pre.parentNode.insertBefore(wrapper, pre);

      var bar = document.createElement('div');
      bar.className = 'code-bar';
      var label = document.createElement('span');
      label.className = 'code-lang';
      label.textContent = language;
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'code-copy';
      button.textContent = t('copy', 'Copy');
      button.setAttribute('aria-label', t('copyAria', 'Copy code'));
      bar.appendChild(label);
      bar.appendChild(button);
      wrapper.appendChild(bar);
      wrapper.appendChild(pre);

      var resetTimer = 0;
      button.addEventListener('click', function () {
        var source = code || pre;
        copyText(source.textContent).then(function (ok) {
          window.clearTimeout(resetTimer);
          button.classList.remove('is-copied', 'is-failed');
          button.classList.add(ok ? 'is-copied' : 'is-failed');
          button.textContent = ok ? t('copied', 'Copied') : t('copyFailed', 'Copy failed');
          resetTimer = window.setTimeout(function () {
            button.classList.remove('is-copied', 'is-failed');
            button.textContent = t('copy', 'Copy');
          }, 1800);
        });
      });
    });
  }

  /* Reveal elements as they enter the viewport */
  function setupReveal() {
    var items = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
    if (!items.length) return;

    var useObserver = !reduceMotion && 'IntersectionObserver' in window;
    items.forEach(function (item) {
      if (useObserver) {
        item.classList.add('reveal-ready');
      } else {
        item.classList.add('is-revealed');
      }
    });
    if (!useObserver) return;

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      });
    }, {
      rootMargin: '0px 0px -7% 0px',
      threshold: 0.06
    });

    items.forEach(function (item) {
      observer.observe(item);
    });
  }

  enhanceCodeBlocks();
  setupReveal();
})();
