'use strict';

(function initUploadUI() {
  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) {
      return '0 B';
    }
    const units = ['B', 'KB', 'MB', 'GB'];
    const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return `${(bytes / Math.pow(1024, idx)).toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
  }

  document.addEventListener('DOMContentLoaded', () => {
    const zone = document.querySelector('[data-upload-zone]');
    const input = document.getElementById('upload-file');
    const selected = document.getElementById('upload-selected');
    const nameEl = document.getElementById('upload-selected-name');
    const sizeEl = document.getElementById('upload-selected-size');
    const clearBtn = document.getElementById('upload-clear-btn');

    if (!zone || !input) {
      return;
    }

    function updatePreview() {
      const file = input.files && input.files[0];
      if (!selected || !nameEl || !sizeEl) {
        return;
      }
      if (!file) {
        selected.hidden = true;
        return;
      }
      nameEl.textContent = file.name;
      sizeEl.textContent = `${formatBytes(file.size)} · ready to upload`;
      selected.hidden = false;
    }

    ['dragenter', 'dragover'].forEach((evName) => {
      zone.addEventListener(evName, (e) => {
        e.preventDefault();
        zone.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach((evName) => {
      zone.addEventListener(evName, (e) => {
        e.preventDefault();
        zone.classList.remove('is-dragover');
      });
    });

    zone.addEventListener('drop', (e) => {
      const dt = e.dataTransfer;
      if (!dt || !dt.files || dt.files.length === 0) {
        return;
      }
      input.files = dt.files;
      updatePreview();
    });

    input.addEventListener('change', updatePreview);

    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        input.value = '';
        updatePreview();
      });
    }
  });
})();
