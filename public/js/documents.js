'use strict';

(function initDocumentsUI() {
  function getCsrfToken() {
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta ? meta.getAttribute('content') || '' : '';
  }

  function formatBytes(bytes) {
    const value = Number(bytes || 0);
    if (value < 1024) {
      return `${value} B`;
    }
    if (value < 1024 * 1024) {
      return `${(value / 1024).toFixed(1)} KB`;
    }
    return `${(value / (1024 * 1024)).toFixed(2)} MB`;
  }

  const listSection = document.querySelector('[data-page="documents-list"]');
  if (listSection) {
    const form = document.getElementById('documents-filter-form');
    const searchInput = document.getElementById('document-search');
    const statusSelect = document.getElementById('document-status');
    const loadingEl = document.getElementById('documents-loading');
    const errorEl = document.getElementById('documents-error');
    const emptyEl = document.getElementById('documents-empty');
    const listEl = document.getElementById('documents-list');

    async function loadList() {
      loadingEl.hidden = false;
      errorEl.hidden = true;
      emptyEl.hidden = true;
      listEl.hidden = true;
      listEl.replaceChildren();

      const params = new URLSearchParams();
      if (searchInput.value.trim()) {
        params.set('q', searchInput.value.trim());
      }
      if (statusSelect.value) {
        params.set('status', statusSelect.value);
      }

      try {
        const res = await fetch(`/api/v1/documents?${params.toString()}`);
        if (!res.ok) {
          throw new Error('Failed to fetch documents');
        }
        const payload = await res.json();
        const items = Array.isArray(payload.data) ? payload.data : [];

        if (items.length === 0) {
          emptyEl.hidden = false;
          return;
        }

        items.forEach((doc) => {
          const card = document.createElement('article');
          card.className = 'card stack-sm';

          const header = document.createElement('div');
          header.className = 'cluster';

          const link = document.createElement('a');
          link.href = `/documents/${encodeURIComponent(doc.id)}`;
          link.textContent = doc.name;
          header.appendChild(link);

          const badge = document.createElement('span');
          badge.className = doc.status === 'ready' ? 'badge badge-active' : 'badge';
          badge.textContent = doc.status;
          header.appendChild(badge);

          const meta = document.createElement('p');
          meta.className = 'page-subtitle';
          meta.textContent = `${formatBytes(doc.sizeBytes)} · ${doc.chunkCount || 0} chunks`;

          card.appendChild(header);
          card.appendChild(meta);
          listEl.appendChild(card);
        });

        listEl.hidden = false;
      } catch {
        errorEl.hidden = false;
      } finally {
        loadingEl.hidden = true;
      }
    }

    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        loadList();
      });
    }

    loadList();
  }

  const uploadSection = document.querySelector('[data-page="documents-upload"]');
  if (uploadSection) {
    const form = document.getElementById('upload-form');
    const fileInput = document.getElementById('upload-file');
    const submitBtn = document.getElementById('upload-submit');
    const feedbackEl = document.getElementById('upload-feedback');
    const errorEl = document.getElementById('upload-error');

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      feedbackEl.hidden = true;
      errorEl.hidden = true;

      const file = fileInput.files && fileInput.files[0];
      if (!file) {
        errorEl.textContent = 'Please select a PDF, DOCX, or TXT file.';
        errorEl.hidden = false;
        return;
      }

      const formData = new FormData();
      formData.append('file', file);
      submitBtn.disabled = true;

      function inferMimeType(name, rawType) {
        if (rawType) return rawType;
        const lower = String(name || '').toLowerCase();
        if (lower.endsWith('.pdf')) return 'application/pdf';
        if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        if (lower.endsWith('.txt')) return 'text/plain';
        return 'application/octet-stream';
      }

      try {
        const declaredMime = inferMimeType(file.name, file.type);
        let sigRes;
        try {
          sigRes = await fetch('/api/v1/documents/upload-signature', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-CSRF-Token': getCsrfToken(),
            },
            body: JSON.stringify({
              originalName: file.name,
              mimeType: declaredMime,
              sizeBytes: file.size,
            }),
          });
        } catch {
          errorEl.textContent = 'Network error while preparing upload. Please try again.';
          errorEl.hidden = false;
          return;
        }

        const sigPayload = await sigRes.json().catch(() => ({}));
        if (!sigRes.ok) {
          errorEl.textContent =
            (sigPayload.error && sigPayload.error.message) ||
            'Could not initialize document upload. Please try again.';
          errorEl.hidden = false;
          return;
        }

        let res;
        let payload;
        if (sigPayload.data && sigPayload.data.mode === 'direct') {
          const directForm = new FormData();
          const fields = sigPayload.data.fields || {};
          for (const [k, v] of Object.entries(fields)) {
            if (k !== 'resource_type') {
              directForm.append(k, String(v));
            }
          }
          directForm.append('file', file);

          let cloudRes;
          try {
            cloudRes = await fetch(sigPayload.data.uploadUrl, {
              method: 'POST',
              body: directForm,
            });
          } catch {
            errorEl.textContent = 'Unable to reach document storage service. Please try again.';
            errorEl.hidden = false;
            return;
          }

          if (!cloudRes.ok) {
            errorEl.textContent = `Document storage rejected the upload (HTTP ${cloudRes.status}). Please try again.`;
            errorEl.hidden = false;
            return;
          }

          try {
            res = await fetch('/api/v1/documents/complete-upload', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'X-CSRF-Token': getCsrfToken(),
              },
              body: JSON.stringify({
                uploadToken: sigPayload.data.uploadToken,
                storageKey: sigPayload.data.storageKey,
                originalName: file.name,
                mimeType: declaredMime,
                sizeBytes: file.size,
              }),
            });
          } catch {
            errorEl.textContent = 'Network error while finalizing upload. Please try again.';
            errorEl.hidden = false;
            return;
          }
          payload = await res.json().catch(() => ({}));
        } else {
          try {
            res = await fetch('/api/v1/documents', {
              method: 'POST',
              headers: {
                'X-CSRF-Token': getCsrfToken(),
              },
              body: formData,
            });
          } catch {
            errorEl.textContent = 'Network error during upload. Please try again.';
            errorEl.hidden = false;
            return;
          }
          payload = await res.json().catch(() => ({}));
        }

        if (res.status === 202 && payload.data && payload.data.id) {
          feedbackEl.textContent = `Uploaded "${payload.data.name}" (${payload.data.status}).`;
          feedbackEl.hidden = false;
          window.location.assign(`/documents/${encodeURIComponent(payload.data.id)}`);
          return;
        }

        errorEl.textContent =
          (payload.error && payload.error.message) ||
          'Upload verification failed. Please try again.';
        errorEl.hidden = false;
      } catch {
        errorEl.textContent = 'Unexpected error during upload. Please try again.';
        errorEl.hidden = false;
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  const detailSection = document.querySelector('[data-page="document-detail"]');
  if (detailSection) {
    const documentId = detailSection.getAttribute('data-document-id') || '';
    const loadingEl = document.getElementById('doc-detail-loading');
    const errorEl = document.getElementById('doc-detail-error');
    const cardEl = document.getElementById('doc-detail-card');
    const nameEl = document.getElementById('doc-detail-name');
    const statusEl = document.getElementById('doc-detail-status');
    const stageEl = document.getElementById('doc-detail-stage');
    const mimeEl = document.getElementById('doc-detail-mime');
    const sizeEl = document.getElementById('doc-detail-size');
    const metaEl = document.getElementById('doc-detail-meta');
    const warningsEl = document.getElementById('doc-detail-warnings');
    const failureEl = document.getElementById('doc-detail-failure');
    const previewCardEl = document.getElementById('doc-preview-card');
    const previewTextEl = document.getElementById('doc-preview-text');
    const chunksCardEl = document.getElementById('doc-chunks-card');
    const chunksListEl = document.getElementById('doc-chunks-list');
    const searchCardEl = document.getElementById('doc-search-card');
    const searchFormEl = document.getElementById('doc-search-form');
    const searchQueryEl = document.getElementById('doc-search-query');
    const searchEmptyEl = document.getElementById('doc-search-empty');
    const searchResultsEl = document.getElementById('doc-search-results');
    const reprocessBtn = document.getElementById('doc-reprocess-btn');
    const deleteBtn = document.getElementById('doc-delete-btn');
    let pollTimer = null;

    function stopPolling() {
      if (pollTimer) {
        window.clearTimeout(pollTimer);
        pollTimer = null;
      }
    }

    function schedulePolling(doc) {
      stopPolling();
      if (doc.status === 'queued' || doc.status === 'processing') {
        pollTimer = window.setTimeout(() => {
          loadDetail(true);
        }, 2500);
      }
    }

    async function loadChunks(doc) {
      if (!chunksCardEl || !chunksListEl) {
        return;
      }
      if (doc.status !== 'ready' || !doc.chunkCount) {
        chunksCardEl.hidden = true;
        chunksListEl.replaceChildren();
        return;
      }

      try {
        const res = await fetch(
          `/api/v1/knowledge/documents/${encodeURIComponent(documentId)}/chunks?page=1&limit=20`
        );
        if (!res.ok) {
          chunksCardEl.hidden = true;
          return;
        }
        const payload = await res.json();
        const items = Array.isArray(payload.data) ? payload.data : [];
        chunksListEl.replaceChildren();

        items.forEach((chunk) => {
          const item = document.createElement('article');
          item.className = 'card-raised stack-sm';

          const meta = document.createElement('p');
          meta.className = 'metric-label';
          meta.textContent = `Chunk #${chunk.index} · Page ${chunk.page}${chunk.heading ? ` · ${chunk.heading}` : ''}`;

          const body = document.createElement('p');
          body.className = 'page-subtitle';
          body.textContent = chunk.text;

          item.appendChild(meta);
          item.appendChild(body);
          chunksListEl.appendChild(item);
        });

        chunksCardEl.hidden = items.length === 0;
      } catch {
        chunksCardEl.hidden = true;
      }
    }

    async function loadDetail(silent) {
      if (!silent) {
        loadingEl.hidden = false;
        errorEl.hidden = true;
        cardEl.hidden = true;
      }

      try {
        const res = await fetch(`/api/v1/documents/${encodeURIComponent(documentId)}`);
        if (!res.ok) {
          throw new Error('Not found');
        }
        const payload = await res.json();
        const doc = payload.data;

        nameEl.textContent = doc.name;
        statusEl.textContent = `Status: ${doc.status}`;
        statusEl.className = doc.status === 'ready' ? 'badge badge-active' : 'badge';

        if (doc.stage) {
          stageEl.textContent = `Stage: ${doc.stage}`;
          stageEl.hidden = false;
        } else {
          stageEl.hidden = true;
        }

        mimeEl.textContent = doc.mimeType;
        sizeEl.textContent = formatBytes(doc.sizeBytes);
        metaEl.textContent = `Characters: ${doc.charCount || 0} · Chunks: ${doc.chunkCount || 0}`;

        if (Array.isArray(doc.warnings) && doc.warnings.length > 0) {
          warningsEl.textContent = `Warnings: ${doc.warnings.join(', ')}`;
          warningsEl.hidden = false;
        } else {
          warningsEl.hidden = true;
        }

        if (doc.error && doc.error.message) {
          failureEl.textContent = `${doc.error.code}: ${doc.error.message}`;
          failureEl.hidden = false;
        } else {
          failureEl.hidden = true;
        }

        if (typeof doc.preview === 'string' && doc.preview.length > 0) {
          previewTextEl.textContent = doc.preview;
          previewCardEl.hidden = false;
        } else {
          previewCardEl.hidden = true;
        }

        cardEl.hidden = false;
        reprocessBtn.hidden = false;
        deleteBtn.hidden = false;
        if (searchCardEl) {
          searchCardEl.hidden = doc.status !== 'ready';
        }
        schedulePolling(doc);
        loadChunks(doc);
      } catch {
        stopPolling();
        errorEl.hidden = false;
      } finally {
        loadingEl.hidden = true;
      }
    }

    reprocessBtn.addEventListener('click', async () => {
      reprocessBtn.disabled = true;
      try {
        const res = await fetch(`/api/v1/documents/${encodeURIComponent(documentId)}/reprocess`, {
          method: 'POST',
          headers: {
            'X-CSRF-Token': getCsrfToken(),
          },
        });
        if (res.status === 202) {
          await loadDetail(true);
        }
      } finally {
        reprocessBtn.disabled = false;
      }
    });

    deleteBtn.addEventListener('click', async () => {
      stopPolling();
      deleteBtn.disabled = true;
      try {
        const res = await fetch(`/api/v1/documents/${encodeURIComponent(documentId)}`, {
          method: 'DELETE',
          headers: {
            'X-CSRF-Token': getCsrfToken(),
          },
        });
        if (res.status === 204 || res.status === 404) {
          window.location.assign('/documents');
          return;
        }
      } finally {
        deleteBtn.disabled = false;
      }
    });

    if (searchFormEl) {
      searchFormEl.addEventListener('submit', async (event) => {
        event.preventDefault();
        const query = String(searchQueryEl.value || '').trim();
        if (!query) {
          return;
        }
        searchEmptyEl.hidden = true;
        searchResultsEl.replaceChildren();

        try {
          const res = await fetch('/api/v1/knowledge/search', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-CSRF-Token': getCsrfToken(),
            },
            body: JSON.stringify({
              query,
              documentIds: [documentId],
              topK: 5,
            }),
          });
          if (!res.ok) {
            searchEmptyEl.textContent = 'Search failed. Please try again.';
            searchEmptyEl.hidden = false;
            return;
          }
          const payload = await res.json();
          const results = (payload.data && payload.data.results) || [];
          if (results.length === 0) {
            searchEmptyEl.textContent = 'No matching chunks found above threshold.';
            searchEmptyEl.hidden = false;
            return;
          }
          results.forEach((hit) => {
            const card = document.createElement('article');
            card.className = 'card-raised stack-sm';

            const meta = document.createElement('p');
            meta.className = 'metric-label';
            meta.textContent = `[${hit.label} ${hit.documentName} p.${hit.page}] score ${hit.score}`;

            const body = document.createElement('p');
            body.className = 'page-subtitle';
            body.textContent = hit.text;

            card.appendChild(meta);
            card.appendChild(body);
            searchResultsEl.appendChild(card);
          });
        } catch {
          searchEmptyEl.textContent = 'Network error during search.';
          searchEmptyEl.hidden = false;
        }
      });
    }

    loadDetail(false);
  }
})();
