'use strict';

(function initCommandPalette() {
  const COMMANDS = [
    { label: 'Overview Dashboard', href: '/', shortcut: 'G O' },
    { label: 'Documents Library', href: '/documents', shortcut: 'G D' },
    { label: 'Upload Document', href: '/documents/upload', shortcut: 'U' },
    { label: 'Voice Assistant', href: '/voice', shortcut: 'V' },
    { label: 'Session History', href: '/history', shortcut: 'G H' },
    { label: 'Settings', href: '/settings', shortcut: 'G S' },
    { label: 'Toggle Theme', action: 'toggle-theme', shortcut: 'T' },
  ];

  let overlay = null;
  let input = null;
  let listEl = null;
  let filtered = [...COMMANDS];
  let activeIndex = 0;
  let lastFocus = null;

  function buildPalette() {
    if (overlay) {
      return;
    }
    overlay = document.createElement('div');
    overlay.className = 'cmd-overlay';
    overlay.hidden = true;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Command palette');

    const dialog = document.createElement('div');
    dialog.className = 'cmd-dialog';

    input = document.createElement('input');
    input.type = 'search';
    input.className = 'cmd-input';
    input.placeholder = 'Search commands or pages…';
    input.setAttribute('aria-label', 'Search commands');

    listEl = document.createElement('div');
    listEl.className = 'cmd-list';
    listEl.setAttribute('role', 'listbox');

    const footer = document.createElement('div');
    footer.className = 'cmd-footer';
    footer.innerHTML = '<span>↑↓ Navigate &middot; Enter Select</span><span>Esc Close</span>';

    dialog.appendChild(input);
    dialog.appendChild(listEl);
    dialog.appendChild(footer);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        close();
      }
    });

    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      filtered = q
        ? COMMANDS.filter((c) => c.label.toLowerCase().includes(q))
        : [...COMMANDS];
      activeIndex = 0;
      renderList();
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeIndex = (activeIndex + 1) % Math.max(1, filtered.length);
        renderList();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIndex = (activeIndex - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length);
        renderList();
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        execute(filtered[activeIndex]);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
    });
  }

  function execute(cmd) {
    close();
    if (cmd.action === 'toggle-theme') {
      const btn = document.getElementById('theme-toggle-btn');
      if (btn) {
        btn.click();
      }
      return;
    }
    if (cmd.href) {
      window.location.href = cmd.href;
    }
  }

  function renderList() {
    if (!listEl) {
      return;
    }
    listEl.replaceChildren();
    if (filtered.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'form-help';
      empty.style.padding = '16px';
      empty.textContent = 'No matching commands.';
      listEl.appendChild(empty);
      return;
    }
    filtered.forEach((cmd, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cmd-item${idx === activeIndex ? ' is-active' : ''}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', idx === activeIndex ? 'true' : 'false');

      const label = document.createElement('span');
      label.textContent = cmd.label;

      const shortcut = document.createElement('span');
      shortcut.className = 'cmd-shortcut';
      shortcut.textContent = cmd.shortcut || '';

      btn.appendChild(label);
      btn.appendChild(shortcut);
      btn.addEventListener('click', () => execute(cmd));
      listEl.appendChild(btn);
    });
  }

  function open() {
    buildPalette();
    lastFocus = document.activeElement;
    filtered = [...COMMANDS];
    activeIndex = 0;
    input.value = '';
    renderList();
    overlay.hidden = false;
    input.focus();

    if (window.gsap && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      const dialog = overlay.querySelector('.cmd-dialog');
      window.gsap.fromTo(dialog, { opacity: 0, y: -12, scale: 0.98 }, { opacity: 1, y: 0, scale: 1, duration: 0.22, ease: 'power3.out' });
    }
  }

  function close() {
    if (!overlay || overlay.hidden) {
      return;
    }
    overlay.hidden = true;
    if (lastFocus && typeof lastFocus.focus === 'function') {
      lastFocus.focus();
    }
  }

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (overlay && !overlay.hidden) {
        close();
      } else {
        open();
      }
    } else if (e.key === 'Escape' && overlay && !overlay.hidden) {
      close();
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    const trigger = document.getElementById('cmd-open-btn');
    if (trigger) {
      trigger.addEventListener('click', open);
    }
  });

  window.DocuCallCommandPalette = { open, close };
})();
