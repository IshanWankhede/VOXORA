import { createScarfCharacterController } from '/js/three/character-controller.js';

window.VOXORACharacter = {
  createScarfCharacterController,
};

window.dispatchEvent(new CustomEvent('VOXORA:character-ready'));
