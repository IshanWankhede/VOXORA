'use strict';

(function initVoiceTranscript() {
  const MAX_SEGMENTS = 120;
  const listEl = document.getElementById('voice-transcript-list');
  const emptyEl = document.getElementById('voice-transcript-empty');
  const liveCaptionEl = document.getElementById('voice-live-caption');
  const segments = new Map();

  function renderSegment({ id, role, text }) {
    if (!listEl) {
      return;
    }
    if (emptyEl) {
      emptyEl.hidden = true;
    }

    let entry = segments.get(id);
    if (!entry) {
      const container = document.createElement('article');
      container.className = `transcript-item ${role === 'user' ? 'transcript-item-user' : 'transcript-item-assistant'}`;
      container.setAttribute('data-segment-id', id);

      const label = document.createElement('span');
      label.className = 'transcript-role';
      label.textContent = role === 'user' ? 'You' : 'AI';

      const body = document.createElement('p');
      body.className = 'transcript-text';
      body.textContent = text;

      container.appendChild(label);
      container.appendChild(body);
      listEl.appendChild(container);

      entry = { container, body };
      segments.set(id, entry);

      while (segments.size > MAX_SEGMENTS) {
        const oldestKey = segments.keys().next().value;
        const oldest = segments.get(oldestKey);
        if (oldest && oldest.container) {
          oldest.container.remove();
        }
        segments.delete(oldestKey);
      }
    } else {
      entry.body.textContent = text;
    }

    if (liveCaptionEl && text && text.trim()) {
      liveCaptionEl.textContent = text.trim();
    }

    listEl.scrollTop = listEl.scrollHeight;
  }

  async function handleStream(reader, participantInfo) {
    if (!reader || !reader.info) {
      return;
    }
    const id =
      (reader.info.attributes && reader.info.attributes['lk.segment_id']) ||
      reader.info.id ||
      `seg_${Date.now()}`;
    const identity = participantInfo && participantInfo.identity ? String(participantInfo.identity) : '';
    const role = identity.startsWith('u_') ? 'user' : 'assistant';

    let text = '';
    if (typeof reader.readAll === 'function') {
      text = await reader.readAll();
      renderSegment({ id, role, text });
    } else if (Symbol.asyncIterator in reader) {
      for await (const chunk of reader) {
        text += chunk;
        renderSegment({ id, role, text });
      }
    }
  }

  function clear() {
    segments.clear();
    if (listEl) {
      listEl.replaceChildren();
    }
    if (emptyEl) {
      emptyEl.hidden = false;
    }
  }

  window.DocuCallVoiceTranscript = { handleStream, renderSegment, clear };
})();
