'use strict';

(function initDocuCallUI(global) {
  function announce(message) {
    const region = document.getElementById('live-announcer');
    if (!region) {
      return;
    }
    region.textContent = '';
    window.setTimeout(() => {
      region.textContent = String(message || '');
    }, 10);
  }

  function setHidden(el, hidden) {
    if (!el) {
      return;
    }
    el.hidden = Boolean(hidden);
  }

  global.DocuCallUI = {
    announce,
    setHidden,
  };
})(window);
