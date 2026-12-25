'use strict';

(function initHistoryUI() {
  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') || '' : '';
  }

  function formatDuration(seconds) {
    const s = Math.max(0, Number(seconds) || 0);
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}m ${rem}s`;
  }

  function formatDate(value) {
    if (!value) {
      return 'Unknown date';
    }
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) {
      return 'Unknown date';
    }
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  const listSection = document.querySelector('[data-page="history-list"]');
  if (listSection) {
    const PAGE_LIMIT = 9;
    const loadingEl = document.getElementById('history-loading');
    const errorEl = document.getElementById('history-error');
    const emptyEl = document.getElementById('history-empty');
    const searchEmptyEl = document.getElementById('history-search-empty');
    const listEl = document.getElementById('history-list');
    const totalBadge = document.getElementById('history-total-badge');
    const filterForm = document.getElementById('history-filter-form');
    const searchInput = document.getElementById('history-search');
    const statusSelect = document.getElementById('history-status');
    const sortSelect = document.getElementById('history-sort');
    const paginationEl = document.getElementById('history-pagination');
    const prevBtn = document.getElementById('history-prev-btn');
    const nextBtn = document.getElementById('history-next-btn');
    const pageInfoEl = document.getElementById('history-page-info');

    let currentPage = 1;
    let totalPages = 1;
    let currentItems = [];

    function renderCards(items) {
      listEl.replaceChildren();
      const query = searchInput ? searchInput.value.trim().toLowerCase() : '';
      const filtered = query
        ? items.filter((sess) => {
            const docNames = (sess.documents || []).map((d) => d.name).join(' ').toLowerCase();
            return docNames.includes(query) || String(sess.sessionId || '').toLowerCase().includes(query);
          })
        : items;

      if (items.length === 0) {
        listEl.hidden = true;
        searchEmptyEl.hidden = true;
        emptyEl.hidden = false;
        return;
      }

      if (filtered.length === 0) {
        listEl.hidden = true;
        emptyEl.hidden = true;
        searchEmptyEl.hidden = false;
        return;
      }

      emptyEl.hidden = true;
      searchEmptyEl.hidden = true;

      filtered.forEach((sess) => {
        const card = document.createElement('article');
        card.className = 'history-card';

        const head = document.createElement('div');
        head.className = 'history-card-head';

        const titleLink = document.createElement('a');
        titleLink.className = 'history-card-title';
        titleLink.href = `/history/${encodeURIComponent(sess.sessionId)}`;
        titleLink.textContent = sess.documents && sess.documents.length > 0
          ? sess.documents.map((d) => d.name).join(', ')
          : `Session ${String(sess.sessionId || '').slice(0, 8)}`;

        const statusBadge = document.createElement('span');
        statusBadge.className = sess.status === 'active' ? 'badge badge-active' : 'badge';
        statusBadge.textContent = sess.status;

        head.appendChild(titleLink);
        head.appendChild(statusBadge);

        const meta = document.createElement('div');
        meta.className = 'history-card-meta';

        const dateSpan = document.createElement('span');
        dateSpan.textContent = formatDate(sess.startedAt || sess.createdAt);
        meta.appendChild(dateSpan);

        const durSpan = document.createElement('span');
        durSpan.textContent = `· ${formatDuration(sess.duration)}`;
        meta.appendChild(durSpan);

        const langBadge = document.createElement('span');
        langBadge.className = 'badge';
        const usedLangs = Array.isArray(sess.languagesUsed) && sess.languagesUsed.length > 0
          ? sess.languagesUsed.join(', ')
          : (sess.language || 'auto');
        langBadge.textContent = usedLangs;

        const footer = document.createElement('div');
        footer.className = 'history-card-footer';

        const viewLink = document.createElement('a');
        viewLink.href = `/history/${encodeURIComponent(sess.sessionId)}`;
        viewLink.className = 'btn btn-ghost';
        viewLink.setAttribute('data-cursor', 'interactive');
        viewLink.setAttribute('data-cursor-label', 'VIEW');
        viewLink.textContent = 'View';

        const actions = document.createElement('div');
        actions.className = 'cluster';
        actions.appendChild(viewLink);

        if (!['pending', 'active'].includes(sess.status)) {
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn btn-danger';
          delBtn.textContent = 'Delete';
          delBtn.addEventListener('click', async () => {
            delBtn.disabled = true;
            try {
              const delRes = await fetch(`/api/v1/sessions/${encodeURIComponent(sess.sessionId)}`, {
                method: 'DELETE',
                headers: { 'X-CSRF-Token': getCsrfToken() },
              });
              if (delRes.status === 204 || delRes.status === 404) {
                loadSessions(currentPage);
              }
            } finally {
              delBtn.disabled = false;
            }
          });
          actions.appendChild(delBtn);
        }

        footer.appendChild(langBadge);
        footer.appendChild(actions);

        card.appendChild(head);
        card.appendChild(meta);
        card.appendChild(footer);
        listEl.appendChild(card);
      });

      listEl.hidden = false;
    }

    async function loadSessions(page = 1) {
      currentPage = Math.max(1, page);
      loadingEl.hidden = false;
      errorEl.hidden = true;
      emptyEl.hidden = true;
      searchEmptyEl.hidden = true;
      listEl.hidden = true;

      const params = new URLSearchParams({
        page: String(currentPage),
        limit: String(PAGE_LIMIT),
        sort: sortSelect ? sortSelect.value : '-createdAt',
      });
      if (statusSelect && statusSelect.value) {
        params.set('status', statusSelect.value);
      }

      try {
        const res = await fetch(`/api/v1/sessions?${params.toString()}`);
        if (!res.ok) {
          throw new Error('Failed to load sessions');
        }
        const payload = await res.json();
        currentItems = Array.isArray(payload.data) ? payload.data : [];
        const pagination = payload.pagination || {};
        totalPages = Math.max(1, Number(pagination.totalPages) || 1);
        const total = Number(pagination.total);

        if (totalBadge && Number.isFinite(total)) {
          totalBadge.textContent = `${total} ${total === 1 ? 'session' : 'sessions'}`;
          totalBadge.hidden = false;
        }

        renderCards(currentItems);

        if (paginationEl) {
          paginationEl.hidden = totalPages <= 1;
          if (pageInfoEl) {
            pageInfoEl.textContent = `Page ${currentPage} of ${totalPages}`;
          }
          if (prevBtn) {
            prevBtn.disabled = currentPage <= 1;
          }
          if (nextBtn) {
            nextBtn.disabled = currentPage >= totalPages;
          }
        }
      } catch {
        errorEl.hidden = false;
        if (paginationEl) {
          paginationEl.hidden = true;
        }
      } finally {
        loadingEl.hidden = true;
      }
    }

    if (filterForm) {
      filterForm.addEventListener('submit', (e) => {
        e.preventDefault();
        loadSessions(1);
      });
    }

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        renderCards(currentItems);
      });
    }

    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        if (currentPage > 1) {
          loadSessions(currentPage - 1);
        }
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        if (currentPage < totalPages) {
          loadSessions(currentPage + 1);
        }
      });
    }

    loadSessions(1);
  }

  const detailSection = document.querySelector('[data-page="session-detail"]');
  if (detailSection) {
    const sessionId = detailSection.getAttribute('data-session-id') || '';
    const loadingEl = document.getElementById('session-detail-loading');
    const errorEl = document.getElementById('session-detail-error');
    const cardEl = document.getElementById('session-detail-card');
    const statusEl = document.getElementById('session-detail-status');
    const durationEl = document.getElementById('session-detail-duration');
    const reasonEl = document.getElementById('session-detail-reason');
    const docsEl = document.getElementById('session-detail-docs');
    const deleteBtn = document.getElementById('session-delete-btn');
    const transcriptCardEl = document.getElementById('session-transcript-card');
    const transcriptEmptyEl = document.getElementById('session-transcript-empty');
    const transcriptListEl = document.getElementById('session-transcript-list');

    async function loadDetail() {
      try {
        const [sessRes, msgRes] = await Promise.all([
          fetch(`/api/v1/sessions/${encodeURIComponent(sessionId)}`),
          fetch(`/api/v1/sessions/${encodeURIComponent(sessionId)}/messages`),
        ]);
        if (!sessRes.ok) {
          throw new Error('Not found');
        }
        const sess = (await sessRes.json()).data;

        statusEl.textContent = `Status: ${sess.status}`;
        durationEl.textContent = formatDuration(sess.duration);
        if (sess.endReason) {
          reasonEl.textContent = `Ended: ${sess.endReason}`;
          reasonEl.hidden = false;
        }
        docsEl.textContent = (sess.documents || []).map((d) => d.name).join(', ');
        cardEl.hidden = false;
        if (!['pending', 'active'].includes(sess.status)) {
          deleteBtn.hidden = false;
        }

        const messages = msgRes.ok ? ((await msgRes.json()).data || []) : [];
        transcriptListEl.replaceChildren();
        if (messages.length === 0) {
          transcriptEmptyEl.hidden = false;
        } else {
          messages.forEach((m) => {
            const row = document.createElement('article');
            row.className = 'card-raised stack-sm';

            const role = document.createElement('p');
            role.className = 'metric-label';
            role.textContent = `${m.role === 'user' ? 'You' : 'AI'}${m.interrupted ? ' (interrupted)' : ''}${m.language ? ` · ${m.language}` : ''}`;

            const body = document.createElement('p');
            body.className = 'page-subtitle';
            body.textContent = m.text;
            if (m.language) {
              body.setAttribute('lang', m.language);
            }

            row.appendChild(role);
            row.appendChild(body);
            transcriptListEl.appendChild(row);
          });
          transcriptEmptyEl.hidden = true;
        }
        transcriptCardEl.hidden = false;
      } catch {
        errorEl.hidden = false;
      } finally {
        loadingEl.hidden = true;
      }
    }

    deleteBtn.addEventListener('click', async () => {
      deleteBtn.disabled = true;
      try {
        const res = await fetch(`/api/v1/sessions/${encodeURIComponent(sessionId)}`, {
          method: 'DELETE',
          headers: { 'X-CSRF-Token': getCsrfToken() },
        });
        if (res.status === 204 || res.status === 404) {
          window.location.assign('/history');
        }
      } finally {
        deleteBtn.disabled = false;
      }
    });

    loadDetail();
  }
})();
