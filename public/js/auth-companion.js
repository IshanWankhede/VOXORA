import * as THREE from '/vendor/three.module.min.js';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Original VOXORA Auth Companion: "The Living Folio"
 * Sculptural folded-document planes orbiting a luminous intelligence core.
 * Reacts to pointer movement, input focus, typing cadence, errors, and auth success.
 */
function initAuthCompanion() {
  const container = document.getElementById('auth-companion-canvas');
  if (!container) {
    return;
  }

  const reduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
  camera.position.set(0, 0.15, 6.2);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch {
    container.setAttribute('data-webgl', 'fallback');
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.replaceChildren(renderer.domElement);

  const root = new THREE.Group();
  scene.add(root);

  // Subtle architectural orbital rings
  const outerRingGeo = new THREE.RingGeometry(1.88, 1.895, 96);
  const outerRingMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
  });
  const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
  outerRing.rotation.x = Math.PI * 0.36;
  outerRing.rotation.y = Math.PI * 0.12;
  root.add(outerRing);

  const innerRingGeo = new THREE.RingGeometry(1.36, 1.372, 80);
  const innerRingMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.11,
    side: THREE.DoubleSide,
  });
  const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
  innerRing.rotation.x = -Math.PI * 0.28;
  innerRing.rotation.z = Math.PI * 0.2;
  root.add(innerRing);

  // Central intelligence nucleus (wireframe icosahedron + inner luminous core)
  const coreGroup = new THREE.Group();
  root.add(coreGroup);

  const cageGeo = new THREE.IcosahedronGeometry(0.62, 1);
  const cageEdges = new THREE.EdgesGeometry(cageGeo);
  const cageMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.62,
  });
  const cageMesh = new THREE.LineSegments(cageEdges, cageMat);
  coreGroup.add(cageMesh);

  const innerCoreGeo = new THREE.OctahedronGeometry(0.28, 0);
  const innerCoreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.9,
    wireframe: true,
  });
  const innerCore = new THREE.Mesh(innerCoreGeo, innerCoreMat);
  coreGroup.add(innerCore);

  // Sculptural Folio Planes (representing documents becoming intelligence)
  const folios = [];
  const folioSpecs = [
    { w: 1.05, h: 1.42, radius: 1.18, angle: 0.2, y: 0.14, tilt: 0.26, opacity: 0.52 },
    { w: 0.92, h: 1.28, radius: 1.26, angle: 2.35, y: -0.1, tilt: -0.22, opacity: 0.44 },
    { w: 0.84, h: 1.16, radius: 1.12, angle: 4.35, y: 0.08, tilt: 0.18, opacity: 0.38 },
  ];

  folioSpecs.forEach((spec, idx) => {
    const folioGroup = new THREE.Group();
    const planeGeo = new THREE.PlaneGeometry(spec.w, spec.h, 1, 1);
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0x0d0d0d,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    const fillMesh = new THREE.Mesh(planeGeo, fillMat);
    folioGroup.add(fillMesh);

    const borderGeo = new THREE.EdgesGeometry(planeGeo);
    const borderMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: spec.opacity,
    });
    const borderMesh = new THREE.LineSegments(borderGeo, borderMat);
    folioGroup.add(borderMesh);

    // Architectural text-line strata on the folio face
    const linePoints = [];
    for (let l = 0; l < 4; l += 1) {
      const ly = spec.h * 0.26 - l * 0.16;
      const lw = spec.w * (l === 3 ? 0.38 : 0.62);
      linePoints.push(
        new THREE.Vector3(-spec.w * 0.31, ly, 0.005),
        new THREE.Vector3(-spec.w * 0.31 + lw, ly, 0.005)
      );
    }
    const strataGeo = new THREE.BufferGeometry().setFromPoints(linePoints);
    const strataMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: spec.opacity * 0.55,
    });
    const strata = new THREE.LineSegments(strataGeo, strataMat);
    folioGroup.add(strata);

    folioGroup.userData = {
      baseAngle: spec.angle,
      baseRadius: spec.radius,
      baseY: spec.y,
      baseTilt: spec.tilt,
      phase: idx * 1.9,
      borderMat,
      strataMat,
      baseOpacity: spec.opacity,
    };

    root.add(folioGroup);
    folios.push(folioGroup);
  });

  // Interaction & reactive state
  let pointerX = 0;
  let pointerY = 0;
  let smoothPointerX = 0;
  let smoothPointerY = 0;
  let focusLevel = 0;
  let targetFocus = 0;
  let typingEnergy = 0;
  let errorFlash = 0;
  let successProgress = 0;
  let isSuccess = false;
  let isError = false;
  let rafId = null;

  function syncThemeColors() {
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    const ink = isLight ? 0x0a0a0a : 0xffffff;
    const fill = isLight ? 0xf2f2f2 : 0x0d0d0d;
    outerRingMat.color.setHex(ink);
    innerRingMat.color.setHex(ink);
    cageMat.color.setHex(ink);
    innerCoreMat.color.setHex(ink);
    folios.forEach((f) => {
      f.children[0].material.color.setHex(fill);
      f.userData.borderMat.color.setHex(ink);
      f.userData.strataMat.color.setHex(ink);
    });
  }

  syncThemeColors();

  const themeObserver = new MutationObserver(syncThemeColors);
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  function onPointerMove(e) {
    const rect = container.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    pointerX = clamp((e.clientX - cx) / (window.innerWidth * 0.45), -1, 1);
    pointerY = clamp((e.clientY - cy) / (window.innerHeight * 0.45), -1, 1);
  }

  window.addEventListener('pointermove', onPointerMove, { passive: true });

  window.addEventListener('voxora:auth-state', (e) => {
    const detail = (e && e.detail) || {};
    const state = detail.state || 'idle';
    if (state === 'focus') {
      targetFocus = 1;
      isError = false;
    } else if (state === 'blur') {
      targetFocus = 0;
    } else if (state === 'typing') {
      targetFocus = 1;
      typingEnergy = Math.min(1, typingEnergy + 0.45);
      isError = false;
    } else if (state === 'submitting') {
      targetFocus = 1;
      typingEnergy = 0.7;
      isError = false;
    } else if (state === 'error') {
      isError = true;
      errorFlash = 1;
    } else if (state === 'success') {
      isSuccess = true;
      isError = false;
    }
  });

  function resize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  const clock = new THREE.Clock();

  function renderFrame() {
    const t = clock.getElapsedTime();

    smoothPointerX = lerp(smoothPointerX, pointerX, 0.06);
    smoothPointerY = lerp(smoothPointerY, pointerY, 0.06);
    focusLevel = lerp(focusLevel, targetFocus, 0.07);
    typingEnergy = lerp(typingEnergy, 0, 0.08);
    errorFlash = lerp(errorFlash, 0, 0.06);
    if (isSuccess) {
      successProgress = lerp(successProgress, 1, 0.06);
    }

    // Root responds to pointer + focus + error tremor
    const tremor = errorFlash > 0.02 ? Math.sin(t * 48) * 0.06 * errorFlash : 0;
    root.rotation.y = smoothPointerX * 0.34 + focusLevel * 0.16 + tremor;
    root.rotation.x = -smoothPointerY * 0.22;
    root.position.y = Math.sin(t * 0.9) * 0.06 + successProgress * 0.35;

    // Core rotation & pulse
    const speed = 0.25 + typingEnergy * 0.9 + successProgress * 1.2;
    coreGroup.rotation.y += 0.008 * speed;
    coreGroup.rotation.x = Math.sin(t * 0.5) * 0.25;
    const coreScale = 1 + typingEnergy * 0.12 + focusLevel * 0.06 + successProgress * 0.18;
    coreGroup.scale.setScalar(coreScale);

    // Amber tint on error flash, high-contrast ink otherwise
    if (isError && errorFlash > 0.05) {
      cageMat.color.setHex(0xf59e0b);
      cageMat.opacity = 0.62 + errorFlash * 0.35;
    } else {
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      cageMat.color.setHex(isLight ? 0x0a0a0a : 0xffffff);
      cageMat.opacity = 0.58 + focusLevel * 0.24 + typingEnergy * 0.15;
    }

    outerRing.rotation.z = t * 0.08;
    innerRing.rotation.z = -t * 0.11;

    // Orbiting document folios
    folios.forEach((folio) => {
      const u = folio.userData;
      const orbitAngle = u.baseAngle + t * (0.14 + typingEnergy * 0.15) - focusLevel * 0.35;
      const radius = u.baseRadius * (1 - focusLevel * 0.14 + successProgress * 0.25);
      folio.position.x = Math.cos(orbitAngle) * radius;
      folio.position.z = Math.sin(orbitAngle) * radius * 0.72;
      folio.position.y = u.baseY + Math.sin(t * 1.1 + u.phase) * 0.09;

      folio.lookAt(0, folio.position.y * 0.4, 0);
      folio.rotateZ(u.baseTilt * (1 - focusLevel * 0.5));
      folio.rotateX(typingEnergy * 0.08);

      u.borderMat.opacity = u.baseOpacity + focusLevel * 0.22 + typingEnergy * 0.2;
      u.strataMat.opacity = (u.baseOpacity + typingEnergy * 0.25) * 0.6;
    });

    renderer.render(scene, camera);

    if (!reduced) {
      rafId = window.requestAnimationFrame(renderFrame);
    }
  }

  renderFrame();

  window.addEventListener(
    'pagehide',
    () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
      ro.disconnect();
      themeObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      renderer.dispose();
    },
    { once: true }
  );
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAuthCompanion);
} else {
  initAuthCompanion();
}
