import * as THREE from '/vendor/three.module.min.js';

const f = (n) => n.toFixed(5);

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, alpha) {
  return a + (b - a) * alpha;
}

/**
 * Modular Three.js controller wrapping the original verbatim Scarf Character
 * from reference/Scarf Character in 3D.html (same WebP image, depth map,
 * GLSL shader, neck pivot, eye blink shader, scarf, proportions, and click reactions).
 */
export function createScarfCharacterController({ container, stateManager, onStateFrame, framing = 'hero' }) {
  if (!container) {
    return null;
  }

  const charData = window.DocuCallCharacterData;
  if (!Array.isArray(charData) || charData.length === 0) {
    return null;
  }

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  container.replaceChildren(renderer.domElement);

  const raycaster = new THREE.Raycaster();
  const canvas = renderer.domElement;

  let meshes = [];
  let resizeObserver = null;
  let disposed = false;
  let paused = false;
  let clock = new THREE.Clock();
  let lastTime = 0;

  // Pointer & click reaction state (preserved from original reference)
  let targetPointerY = 0;
  let smoothPointerY = 0;
  let targetPointerX = 0;
  let smoothPointerX = 0;
  let clickAction = '';
  let clickStart = -9;

  // Audio-driven animation inputs (real LiveKit streams only)
  let aiAudioLevel = 0;
  let userAudioLevel = 0;
  let smoothMouth = 0;
  let smoothHeadX = 0;
  let smoothHeadY = 0;
  let smoothHeadZ = 0;
  let smoothPosY = 0;
  let introProgress = 0;

  async function buildCharacterMesh(o) {
    const [img, dep] = await Promise.all([loadImage(o.img), loadImage(o.dep)]);
    const tex = new THREE.Texture(img);
    tex.needsUpdate = true;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;

    const c = document.createElement('canvas');
    c.width = dep.width;
    c.height = dep.height;
    const g = c.getContext('2d');
    g.drawImage(dep, 0, 0);
    const D = g.getImageData(0, 0, c.width, c.height).data;

    const u = o.h / o.H;
    const ww = o.W * u;
    const geo = new THREE.PlaneGeometry(ww, o.h, 220, Math.round((220 * o.H) / o.W));
    const p = geo.attributes.position;
    const uv = geo.attributes.uv;

    for (let i = 0; i < p.count; i += 1) {
      const x = Math.round(uv.getX(i) * (c.width - 1));
      const y = Math.round((1 - uv.getY(i)) * (c.height - 1));
      p.setZ(i, ((D[(y * c.width + x) * 4] / 255) * 1.3 * o.h) / 5);
    }

    const uniforms = {
      map: { value: tex },
      t: { value: 0 },
      look: { value: new THREE.Vector3() },
      blink: { value: 0 },
      mouth: { value: 0 },
    };

    const lids = o.eyes
      .map(
        (e, i) =>
          `lid(col,vec2(${f(e[0])},${f(e[1])}),vec2(${f(e[2])},${f(e[3])}),at(vec2(${f(o.skin[i][0])},${f(o.skin[i][1])})).rgb);`
      )
      .join('');

    const material = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      side: THREE.DoubleSide,
      vertexShader: `uniform float t;uniform vec3 look;varying vec2 q;
void main(){q=vec2(uv.x*${f(o.W)},(1.-uv.y)*${f(o.H)});vec3 v=position;
float h=1.-smoothstep(${f(o.head[0])},${f(o.head[1])},q.y);vec3 piv=vec3(${f((o.pivot[0] - o.W / 2) * u)},${f((o.H / 2 - o.pivot[1]) * u)},.35);
vec3 r=v-piv;float a=look.x*h,b=look.y*h,e=look.z*h;
r.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*r.xz;r.yz=mat2(cos(b),sin(b),-sin(b),cos(b))*r.yz;r.xy=mat2(cos(e),sin(e),-sin(e),cos(e))*r.xy;
v=piv+r;v.y+=sin(t*2.)*.01*smoothstep(${f(o.breath[0])},${f(o.breath[1])},q.y);
gl_Position=projectionMatrix*modelViewMatrix*vec4(v,1.);}`,
      fragmentShader: `uniform sampler2D map;uniform float blink;uniform float mouth;varying vec2 q;
vec4 at(vec2 s){return texture2D(map,vec2(s.x/${f(o.W)},1.-s.y/${f(o.H)}));}
void lid(inout vec4 col,vec2 c,vec2 r,vec3 skin){vec2 d=(q-c)/r;float l=length(d);if(l>1.15||blink<.01)return;
float edge=-1.15+2.1*blink+(1.-d.x*d.x)*.2*blink;float m=1.-smoothstep(.95,1.15,l);
if(d.y<edge)col.rgb=mix(col.rgb,skin*(1.-.06*d.y),m);
col.rgb=mix(col.rgb,vec3(.2,.1,.08),m*(1.-smoothstep(.04,.14,abs(d.y-edge))));}
void main(){vec2 p=q;float dx=q.x-370.;float s=393.-.09*dx-.0062*dx*dx;float d=mouth*max(0.,1.-dx*dx/2116.);float gap=0.;if(q.y>s&&d>.01){p.y=q.y-d*(1.-smoothstep(s+22.,s+36.,q.y));gap=(1.-smoothstep(s-1.5,s+.5,p.y))*min(d,1.);}vec4 col=at(p);if(col.a<.04)discard;${lids}col.rgb=mix(col.rgb,vec3(.14,.04,.04),gap);gl_FragColor=col;}`,
    });

    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(o.x, -o.h / 2 + 1.95, -0.5);
    scene.add(mesh);
    return { uniforms, mesh, geo, material, tex };
  }

  function pick(e) {
    if (!meshes.length) {
      return null;
    }
    const b = canvas.getBoundingClientRect();
    if (b.width <= 0 || b.height <= 0) {
      return null;
    }
    raycaster.setFromCamera(
      {
        x: ((e.clientX - b.left) / b.width) * 2 - 1,
        y: 1 - ((e.clientY - b.top) / b.height) * 2,
      },
      cam
    );
    const hit = raycaster.intersectObject(meshes[0].mesh)[0];
    if (!hit) {
      return null;
    }
    const x = hit.uv.x * 736;
    const y = (1 - hit.uv.y) * 736;
    return y > 500 || (x > 185 && x < 555 && y > 70) ? { x, y } : null;
  }

  function onPointerMove(e) {
    const q = pick(e);
    if (q) {
      targetPointerY = clamp((q.y - 290) / 200, -1, 1);
      targetPointerX = clamp((q.x - 368) / 240, -1, 1);
      canvas.style.cursor = 'pointer';
    } else {
      targetPointerX = 0;
      targetPointerY = 0;
      canvas.style.cursor = 'default';
    }
  }

  function onPointerLeave() {
    targetPointerX = 0;
    targetPointerY = 0;
  }

  function onPointerDown(e) {
    onPointerMove(e);
    const q = pick(e);
    if (!q) {
      return;
    }
    clickAction = q.y < 200 ? 'nod' : q.y < 400 ? 'blink' : q.y < 560 ? 'tilt' : 'hop';
    clickStart = clock.getElapsedTime();
  }

  function onVisibilityChange() {
    paused = document.hidden;
  }

  function onContextLost(e) {
    e.preventDefault();
    paused = true;
  }

  function onContextRestored() {
    paused = false;
  }

  function resize() {
    if (disposed) {
      return;
    }
    const w = container.clientWidth || 320;
    const h = container.clientHeight || 320;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    if (framing === 'hero') {
      // Closer cinematic framing so the original scarf character fills most of the viewport height
      const V = Math.max(4.55, 3.8 / cam.aspect);
      const yOffset = cam.aspect < 0.78 ? 0.08 : V / 2 - 2.02;
      cam.position.set(0, yOffset, V / 0.62);
    } else {
      const V = Math.max(5.2, 4.35 / cam.aspect);
      cam.position.set(0, cam.aspect < 0.82 ? 0.1 : V / 2 - 2.05, V / 0.56);
    }
    cam.updateProjectionMatrix();
  }

  function updateFrame() {
    if (disposed || paused) {
      return;
    }

    const t = clock.getElapsedTime();
    const dt = Math.min(0.05, Math.max(0.001, t - lastTime));
    lastTime = t;
    const damp = 1 - Math.exp(-9 * dt);
    const fastDamp = 1 - Math.exp(-20 * dt);

    if (typeof onStateFrame === 'function') {
      onStateFrame(dt, t);
    }

    const state = stateManager ? stateManager.getState() : 'idle';
    const reducedMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    introProgress = Math.min(1, introProgress + dt * 1.4);
    const easedIntro = 1 - Math.pow(1 - introProgress, 3);

    smoothPointerX = lerp(smoothPointerX, targetPointerX, 0.08);
    smoothPointerY = lerp(smoothPointerY, targetPointerY, 0.08);

    const a = t - clickStart;
    const p = a >= 0 && a < 1.4 ? Math.sin((Math.PI * a) / 1.4) : 0;

    // Gentle periodic nod/tilt only when idle or connected
    const k = t % 10;
    const late = t > 10 && !reducedMotion && state === 'idle' ? 1 : 0;
    const idleNod = late && k < 1.4 ? Math.sin((Math.PI * k) / 1.4) : 0;
    const idleTilt = late && k > 1.8 && k < 3.4 ? Math.sin((Math.PI * (k - 1.8)) / 1.6) : 0;

    // State-driven target transforms
    let targetX = smoothPointerX * 0.07;
    let targetY = smoothPointerY * 0.11;
    let targetZ = Math.sin(t * 0.8) * 0.015;
    let targetMouth = 0;
    let targetPosY = (1 - easedIntro) * -0.22;

    if (state === 'connecting' || state === 'reconnecting') {
      targetY += Math.sin(t * 2.2) * 0.04;
      targetZ += Math.sin(t * 1.6) * 0.04;
    } else if (state === 'idle') {
      targetY += Math.sin((k / 1.4) * Math.PI * 4) * 0.09 * idleNod;
      targetZ += idleTilt * 0.11;
    } else if (state === 'listening') {
      targetY += -0.025 + Math.sin(t * 1.1) * 0.015;
      targetZ += 0.035;
    } else if (state === 'user_speaking') {
      const react = clamp(userAudioLevel, 0, 1);
      targetY += -0.04 - react * 0.07;
      targetZ += 0.045 + Math.sin(t * 3.2) * 0.02 * react;
    } else if (state === 'thinking') {
      targetX += Math.sin(t * 1.3) * 0.06;
      targetY += 0.06 + Math.sin(t * 1.8) * 0.025;
      targetZ += -0.08 + Math.sin(t * 0.9) * 0.03;
    } else if (state === 'speaking') {
      const speech = clamp(aiAudioLevel, 0, 1);
      // Real audio-envelope-driven mouth opening (0..12.5)
      targetMouth = speech * 12.5;
      targetY += Math.sin(t * 4.2) * 0.055 * speech;
      targetZ += Math.sin(t * 2.7) * 0.04 * speech;
      targetPosY += speech * 0.035;
    } else if (state === 'interrupted') {
      targetMouth = 0;
      targetY += -0.06;
      targetZ += 0.03;
    } else if (state === 'error') {
      targetMouth = 0;
      targetY += 0.09;
      targetZ += -0.04;
    } else if (state === 'ended') {
      targetMouth = 0;
      targetY += Math.sin(t * 1.4) * 0.04;
      targetPosY += -0.06;
    }

    if (clickAction === 'nod' && p > 0) {
      targetY += Math.sin((a / 1.4) * Math.PI * 4) * 0.12 * p;
    } else if (clickAction === 'tilt' && p > 0) {
      targetZ += p * 0.16;
    } else if (clickAction === 'hop' && p > 0) {
      targetPosY += p * 0.16;
    }

    smoothHeadX = lerp(smoothHeadX, targetX, damp);
    smoothHeadY = lerp(smoothHeadY, targetY, damp);
    smoothHeadZ = lerp(smoothHeadZ, targetZ, damp);
    smoothPosY = lerp(smoothPosY, targetPosY, damp);
    smoothMouth = state === 'speaking' ? lerp(smoothMouth, targetMouth, fastDamp) : lerp(smoothMouth, 0, fastDamp);

    const blinkCycle = t % 3.6;
    const autoBlink =
      clickAction === 'blink' && a >= 0 && a < 0.6
        ? Math.abs(Math.sin((a / 0.6) * Math.PI * 2))
        : blinkCycle < 0.18
          ? Math.sin((blinkCycle / 0.18) * Math.PI)
          : 0;

    meshes.forEach(({ uniforms, mesh }) => {
      uniforms.look.value.set(smoothHeadX, smoothHeadY, smoothHeadZ);
      uniforms.blink.value = state === 'thinking' ? Math.max(autoBlink, 0.22) : autoBlink;
      uniforms.t.value = reducedMotion ? 0 : t;
      uniforms.mouth.value = Math.max(0, smoothMouth);
      mesh.position.y = smoothPosY;
    });

    renderer.render(scene, cam);
  }

  async function initialize() {
    if (disposed) {
      return;
    }
    const built = await Promise.all(charData.map(buildCharacterMesh));
    if (disposed) {
      built.forEach((m) => {
        m.geo.dispose();
        m.material.dispose();
        m.tex.dispose();
      });
      return;
    }
    meshes = built;
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);
    document.addEventListener('visibilitychange', onVisibilityChange);

    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    resize();

    clock = new THREE.Clock();
    lastTime = 0;
    renderer.setAnimationLoop(updateFrame);
  }

  function setAiAudioLevel(level) {
    aiAudioLevel = clamp(Number(level) || 0, 0, 1);
  }

  function setUserAudioLevel(level) {
    userAudioLevel = clamp(Number(level) || 0, 0, 1);
  }

  function triggerReaction(name) {
    clickAction = name;
    clickStart = clock.getElapsedTime();
  }

  function dispose() {
    disposed = true;
    renderer.setAnimationLoop(null);
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    meshes.forEach((m) => {
      scene.remove(m.mesh);
      m.geo.dispose();
      m.material.dispose();
      m.tex.dispose();
    });
    meshes = [];
    renderer.dispose();
    if (canvas.parentNode === container) {
      container.removeChild(canvas);
    }
  }

  return {
    initialize,
    setAiAudioLevel,
    setUserAudioLevel,
    triggerReaction,
    resize,
    dispose,
  };
}
