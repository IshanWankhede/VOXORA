# Three.js Character System

VOXORA's voice session features an interactive, audio-reactive 3D character rendered in the browser with **Three.js** (`three@0.170.0`), served from `/vendor/three.module.min.js`.

## Architecture

| File | Role |
|---|---|
| `public/js/three/character-data.js` | Character asset definitions (WebP image + depth map data) exposed on `window.DocuCallCharacterData` |
| `public/js/three/character-controller.js` | ES module creating the `THREE.Scene`, `PerspectiveCamera`, `WebGLRenderer`, depth-displacement GLSL shader, neck pivot, eye blink shader, pointer tracking, click reactions, and audio-driven animation loop |
| `public/js/three/character-bridge.js` | ES module bridging `createScarfCharacterController` to `window.DocuCallCharacter` and dispatching `docucall:character-ready` |
| `public/js/three/character-state-manager.js` | Maps voice session states (`idle`, `connecting`, `listening`, `thinking`, `speaking`, `muted`, `error`) to character posture/expression targets |
| `public/js/three/character-audio-analyzer.js` | Extracts real-time RMS audio levels from live microphone and remote agent LiveKit tracks |

## Rendering & Shader Pipeline

1. **Camera & Renderer:** `PerspectiveCamera(30, aspect, 0.1, 60)` with `WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })`, pixel ratio capped at `2`.
2. **Depth-Displaced Mesh:** Loads the character's color texture and depth map (`THREE.Texture`, `LinearFilter`, no mipmaps) into a custom GLSL shader material to produce 3D parallax and subtle depth relief.
3. **Rigging & Expression:**
   - **Neck pivot & head rotation:** Smoothly interpolated (`lerp`) across X/Y/Z axes in response to pointer movement and voice state.
   - **Eye blink shader:** Periodic natural blinking controlled in the fragment/vertex uniforms.
   - **Click interactions:** `THREE.Raycaster` detects clicks on the character canvas and triggers playful reaction animations.
4. **Lifecycle & Performance:**
   - `ResizeObserver` keeps canvas dimensions synchronized with `#voice-character-container`.
   - Supports `pause()` / `resume()` and clean `dispose()` on session end to release WebGL resources.

## Audio-Reactive Behavior

- Driven **only by real LiveKit audio streams** (no fake/simulated audio levels when idle):
  - **AI Speaking:** `aiAudioLevel` drives `smoothMouth` opening and subtle head emphasis.
  - **User Listening:** `userAudioLevel` provides subtle attentive head/posture responsiveness.
  - **Thinking / Connecting:** Smooth breathing/idle motion without mouth movement.
- Integrated with `public/js/voice/session.js` and `public/js/voice/ui.js` so the character state, 9-bar waveform, and HUD state label stay synchronized.
