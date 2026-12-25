import { createScarfCharacterController } from '/js/three/character-controller.js';

window.DocuCallCharacter = {
  createScarfCharacterController,
};

window.dispatchEvent(new CustomEvent('docucall:character-ready'));
