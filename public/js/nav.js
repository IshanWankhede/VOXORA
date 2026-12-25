'use strict';

(function initDrawerNavigation() {
  const sidebar = document.getElementById('sidebar');
  const openButton = document.getElementById('drawer-open-btn');
  const closeButton = document.getElementById('drawer-close-btn');
  const backdrop = document.getElementById('drawer-backdrop');

  if (!sidebar || !openButton || !closeButton || !backdrop) {
    return;
  }

  const mobileQuery = window.matchMedia('(max-width: 767px)');
  let lastFocused = null;

  function isOpen() {
    return sidebar.classList.contains('is-open');
  }

  function syncAria() {
    if (mobileQuery.matches) {
      sidebar.setAttribute('aria-hidden', isOpen() ? 'false' : 'true');
    } else {
      sidebar.removeAttribute('aria-hidden');
    }
  }

  function openDrawer() {
    if (!mobileQuery.matches || isOpen()) {
      return;
    }
    lastFocused = document.activeElement;
    sidebar.classList.add('is-open');
    backdrop.classList.add('is-open');
    openButton.setAttribute('aria-expanded', 'true');
    sidebar.setAttribute('aria-hidden', 'false');
    closeButton.focus();
    if (window.DocuCallUI) {
      window.DocuCallUI.announce('Navigation menu opened');
    }
  }

  function closeDrawer(restoreFocus) {
    if (!isOpen()) {
      return;
    }
    sidebar.classList.remove('is-open');
    backdrop.classList.remove('is-open');
    openButton.setAttribute('aria-expanded', 'false');
    syncAria();
    if (restoreFocus && lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus();
    } else if (restoreFocus) {
      openButton.focus();
    }
    if (window.DocuCallUI) {
      window.DocuCallUI.announce('Navigation menu closed');
    }
  }

  openButton.addEventListener('click', openDrawer);
  closeButton.addEventListener('click', () => closeDrawer(true));
  backdrop.addEventListener('click', () => closeDrawer(true));

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen()) {
      event.preventDefault();
      closeDrawer(true);
    }
  });

  sidebar.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      if (mobileQuery.matches) {
        closeDrawer(false);
      }
    });
  });

  mobileQuery.addEventListener('change', () => {
    if (!mobileQuery.matches) {
      closeDrawer(false);
    }
    syncAria();
  });

  syncAria();
})();

(function initLogoutButton() {
  const logoutBtn = document.getElementById('logout-btn');
  if (!logoutBtn) {
    return;
  }

  logoutBtn.addEventListener('click', async () => {
    const csrfMeta = document.querySelector('meta[name="csrf-token"]');
    const csrfToken = csrfMeta ? csrfMeta.getAttribute('content') || '' : '';

    logoutBtn.disabled = true;
    try {
      const res = await fetch('/api/v1/auth/logout', {
        method: 'POST',
        headers: {
          'X-CSRF-Token': csrfToken,
        },
      });
      if (res.ok || res.status === 401) {
        window.location.assign('/login');
      }
    } finally {
      logoutBtn.disabled = false;
    }
  });
})();
