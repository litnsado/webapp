/* ================================================================
   ROOTS — UI runtime
   Service worker, dock routing, bottom sheets, toasts, helpers.
   ================================================================ */

(function () {
  'use strict';

  const ROOTS = (window.ROOTS = window.ROOTS || {});

  const $  = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const ROOT_BASE = new URL('../', document.currentScript.src);
  const pagePath = location.pathname.slice(ROOT_BASE.pathname.length - 1) || '/';

  function initUserBar() {
    const bar = document.createElement('div');
    bar.className = 'roots-userbar';
    bar.innerHTML = `
      <a class="roots-userbar__link" href="${new URL('account.html', ROOT_BASE).href}" aria-label="Open account">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8" r="3.4"/><path d="M5 19c.7-3.5 3.1-5.3 7-5.3s6.3 1.8 7 5.3"/></svg>
        <span class="roots-userbar__prefix">SIGNED IN AS</span>
        <strong class="roots-userbar__name" id="roots-user-name">Guest</strong>
      </a>`;
    document.body.prepend(bar);

    const nameEl = bar.querySelector('#roots-user-name');
    async function refreshUserBar() {
      if (typeof ROOTS.getAuthState !== 'function') return;
      const state = await ROOTS.getAuthState().catch(() => null);
      const user = state?.user;
      const profile = await ROOTS.getMyProfile(true).catch(() => null);
      const profileName = profile?.nickname?.trim()
        || [profile?.first_name, profile?.second_name].filter(Boolean).join(' ').trim();
      const metadataName = user?.user_metadata?.full_name
        || user?.user_metadata?.name
        || user?.user_metadata?.preferred_username;
      const googleEmail = user?.identities?.find((identity) => identity.provider === 'google')?.identity_data?.email;
      const accountEmail = user?.email || googleEmail;
      const name = accountEmail || profileName || metadataName || 'Guest';
      nameEl.textContent = name;
      bar.querySelector('.roots-userbar__link').setAttribute('aria-label', `Open account. Signed in as ${name}`);
    }

    ROOTS.refreshUserBar = refreshUserBar;
    Promise.resolve(ROOTS.ready).then(refreshUserBar);
    ROOTS.client?.auth?.onAuthStateChange((event) => {
      if (['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED', 'INITIAL_SESSION'].includes(event)) {
        window.setTimeout(refreshUserBar, 0);
      }
    });
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(new URL('service-worker.js', ROOT_BASE).href, { scope: ROOT_BASE.pathname }).catch(() => {});
    });
  }

  const sheetState = new WeakMap();

  function openSheet(id) {
    const sheet = document.getElementById(`sheet-${id}`);
    const scrim = $('[data-sheet-scrim]');
    if (!sheet) return;

    const lastFocus = document.activeElement;
    sheetState.set(sheet, { lastFocus });

    if (scrim) scrim.hidden = false;
    sheet.hidden = false;

    requestAnimationFrame(() => {
      if (scrim) scrim.classList.add('is-open');
      sheet.classList.add('is-open');
    });

    document.body.style.overflow = 'hidden';

    const focusable = sheet.querySelector(
      'input, button, [href], select, textarea, [tabindex]:not([tabindex="-1"])'
    );
    if (focusable) setTimeout(() => focusable.focus(), 260);
  }

  function closeSheet(sheetOrId) {
    const sheet = typeof sheetOrId === 'string'
      ? document.getElementById(`sheet-${sheetOrId}`)
      : sheetOrId;
    if (!sheet) return;

    const scrim = $('[data-sheet-scrim]');
    sheet.classList.remove('is-open');
    if (scrim) scrim.classList.remove('is-open');
    document.body.style.overflow = '';

    setTimeout(() => {
      sheet.hidden = true;
      if (scrim && !$$('.sheet.is-open').length) scrim.hidden = true;

      const st = sheetState.get(sheet);
      if (st?.lastFocus?.focus) st.lastFocus.focus();
      sheetState.delete(sheet);
    }, 340);
  }

  function initSheets() {
    document.addEventListener('click', (e) => {
      const opener = e.target.closest('[data-open-sheet]');
      if (opener) {
        e.preventDefault();
        openSheet(opener.dataset.openSheet);
        return;
      }

      const closer = e.target.closest('[data-close-sheet]');
      if (closer) {
        e.preventDefault();
        closeSheet(closer.closest('.sheet'));
        return;
      }

      if (e.target.matches('[data-sheet-scrim]')) {
        const open = $$('.sheet.is-open')[0];
        if (open) closeSheet(open);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const open = $$('.sheet.is-open')[0];
      if (open) closeSheet(open);
    });
  }

  let toastEl = null;
  let toastTimer = null;

  function toast(message, variant = 'default', ms = 3200) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastEl);
    }

    toastEl.textContent = message;
    toastEl.dataset.variant = variant;
    toastEl.classList.add('is-visible');

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible');
    }, ms);
  }

  const DOCK_MATCHERS = [
    { test: /^\/(index\.html)?$/,  href: './index.html' },
    { test: /^\/directory\.html/,  href: './directory.html' },
    { test: /^\/memories\.html/,   href: './memories.html' },
    { test: /^\/account\.html/,    href: './account.html' }
  ];

  function setDockActive() {
    const path = pagePath;
    const match = DOCK_MATCHERS.find((m) => m.test.test(path));
    if (!match) return;

    $$('.dock__item').forEach((item) => {
      const isActive = item.getAttribute('href') === match.href;
      item.classList.toggle('is-active', isActive);
      if (isActive) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
  }

  function applyDockVisibility() {
    if (/^\/onboard\.html/.test(pagePath)) {
      const dock = $('.dock');
      if (dock) dock.hidden = true;
      document.body.classList.add('no-dock');
    }
  }

  const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function initials(profile) {
    if (!profile) return '';
    const a = (profile.first_name || '').trim();
    const b = (profile.second_name || '').trim();
    return ((a[0] || '') + (b[0] || '')).toUpperCase() || '?';
  }

  function fullName(profile) {
    if (!profile) return '';
    return [profile.first_name, profile.second_name]
      .map((s) => (s || '').trim())
      .filter(Boolean)
      .join(' ');
  }

  function displayName(profile) {
    if (!profile) return '';
    const nick = (profile.nickname || '').trim();
    return nick ? `${fullName(profile)} (${nick})` : fullName(profile);
  }

  function formatClassJourney(history = []) {
    if (!Array.isArray(history) || !history.length) return '';

    const byClass = new Map();
    history.forEach((h) => byClass.set(Number(h.class_no), h));

    const parts = [];

    const sections = new Set();
    for (let c = 6; c <= 10; c++) {
      const s = byClass.get(c)?.section;
      if (s) sections.add(s);
    }
    if (sections.size) {
      parts.push(`Classes 6-10 ${[...sections].sort().join('/')}`);
    }

    const groups = new Set();
    for (let c = 11; c <= 12; c++) {
      const g = byClass.get(c)?.group_name;
      if (g) groups.add(g);
    }
    if (groups.size) {
      parts.push(`11-12 ${[...groups].sort().join('/')}`);
    }

    return parts.join(' - ');
  }

  function monthName(index1to12) {
    const n = Number(index1to12);
    if (!Number.isFinite(n) || n < 1 || n > 12) return '';
    return MONTHS[n - 1];
  }

  function birthdayLabel(profile) {
    const d = profile?.birth_day;
    const m = monthName(profile?.birth_month);
    if (!d || !m) return '';
    return `${d} ${m}`;
  }

  function upcomingBirthdays(profiles, withinDays = 30) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const out = [];

    for (const p of profiles || []) {
      const day = Number(p.birth_day);
      const monthIdx = MONTHS.findIndex(
        (m) => m.toLowerCase() === String(p.birth_month || '').toLowerCase()
      );
      if (!day || monthIdx < 0) continue;

      let next = new Date(today.getFullYear(), monthIdx, day);
      if (next < today) next = new Date(today.getFullYear() + 1, monthIdx, day);

      const days = Math.round((next - today) / 86400000);
      if (days <= withinDays) {
        out.push({ profile: p, date: next, days, isToday: days === 0 });
      }
    }

    return out.sort((a, b) => a.days - b.days);
  }

  function boot() {
    initSheets();
    setDockActive();
    applyDockVisibility();
    initUserBar();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  Object.assign(ROOTS, {
    $, $$,
    sheet: { open: openSheet, close: closeSheet },
    toast,

    escapeHtml,
    initials,
    fullName,
    displayName,
    formatClassJourney,
    monthName,
    birthdayLabel,
    upcomingBirthdays,

    MONTHS
  });
})();
