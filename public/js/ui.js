'use strict';

(function initVOXORAUI(global) {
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

  global.VOXORAUI = {
    announce,
    setHidden,
  };
})(window);
