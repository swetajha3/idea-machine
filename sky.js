// Idea Machine — the 3D sky (three.js).
//
// What's in here:
//   1. A painted sky: blue above, golden near the horizon, a soft sun glow.
//   2. Layered clouds drawn with a noise shader (no images), at different depths.
//   3. Pigeons built in code, each with a real bone skeleton
//      (body, head, tail, and shoulder → elbow → wrist on each wing).
//      Their wings flap with a wave from shoulder to tip, fold a little on the
//      upstroke, and the birds alternate flapping and gliding like real pigeons.
//   4. Scrolling (progress 0 → 1, sent by scroll.js) moves the camera down
//      through the cloud deck while the colours turn from golden sky to maroon.
//
// It's decorative only: without WebGL a CSS sky shows instead, and with
// "reduce motion" turned on nothing moves (the colours just change with scroll).

import * as THREE from 'three';

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const rand = (min, max) => min + Math.random() * (max - min);
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const color = (hex) => new THREE.Color(hex);

/* ------------------------------------------------------------------ */
/* Colour palettes: the golden sky, and where it ends (maroon / ivory) */
/* ------------------------------------------------------------------ */

const PALETTES = {
  sky: {
    top: color('#3b5b86'), mid: color('#a3b4c2'), horizon: color('#f0b04f'), sun: color('#ffe6a8'),
    cloudLight: color('#ffe3a6'), cloudShadow: color('#4a5470'), fog: color('#e8c98e'),
    hemiSky: color('#ffe9c4'), hemiGround: color('#4a5266'), key: color('#ffd9a0'),
  },
  light: {
    top: color('#eadbd0'), mid: color('#f3e8de'), horizon: color('#ecd3c6'), sun: color('#fff7ef'),
    cloudLight: color('#ffffff'), cloudShadow: color('#d6b9b0'), fog: color('#f2e6dc'),
    hemiSky: color('#fff4ec'), hemiGround: color('#c9aaa2'), key: color('#fff0e6'),
  },
};

/* ------------------------------------------------------------------ */
/* Shaders                                                             */
/* ------------------------------------------------------------------ */

const NOISE = /* glsl */ `
  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
    return v;
  }
`;

// Full-screen sky gradient + sun glow (drawn first, behind everything)
const skyMaterial = new THREE.ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  uniforms: {
    uTop: { value: new THREE.Color() },
    uMid: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSun: { value: new THREE.Color() },
    uSunPos: { value: new THREE.Vector2(0.72, 0.6) },
    uSunStrength: { value: 1 },
    uShift: { value: 0 },
    uAspect: { value: 1 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uTop, uMid, uHorizon, uSun;
    uniform vec2 uSunPos;
    uniform float uSunStrength, uShift, uAspect, uTime;
    varying vec2 vUv;
    ${NOISE}
    void main() {
      float y = vUv.y + uShift;
      vec3 col = mix(uHorizon, uMid, smoothstep(0.15, 0.6, y));
      col = mix(col, uTop, smoothstep(0.55, 1.1, y));
      vec2 d = (vUv - uSunPos) * vec2(uAspect, 1.0);
      float g = exp(-length(d) * 3.0);
      col += uSun * (g * 0.75 + pow(g, 8.0) * 1.1) * uSunStrength;
      float wisp = fbm(vec2(vUv.x * 3.0 + uTime * 0.004, y * 9.0));
      col = mix(col, uSun, smoothstep(0.55, 0.85, wisp) * 0.12 * uSunStrength * smoothstep(0.35, 0.9, y));
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }
  `,
});

function makeCloudMaterial(seed, scale) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uScale: { value: new THREE.Vector2(scale[0], scale[1]) },
      uLight: { value: new THREE.Color() },
      uShadow: { value: new THREE.Color() },
      uFog: { value: new THREE.Color() },
      uFogNear: { value: 600 },
      uFogFar: { value: 2600 },
      uDensity: { value: 0.36 },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vDepth;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime, uSeed, uFogNear, uFogFar, uDensity, uOpacity;
      uniform vec2 uScale;
      uniform vec3 uLight, uShadow, uFog;
      varying vec2 vUv;
      varying float vDepth;
      ${NOISE}
      void main() {
        // Cheap checks first: soft plane edges and the fade as the camera passes through
        float ex = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
        float ey = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
        float near = smoothstep(90.0, 420.0, vDepth);
        if (ex * ey * near < 0.005) discard;
        vec2 p = vUv * uScale + vec2(uSeed * 7.1, uSeed * 3.3) + vec2(uTime * 0.012, 0.0);
        float n0 = fbm(p);
        vec2 warp = vec2(n0 * 1.4, n0 * 0.8);
        float n = fbm(p + warp);
        float d = n * ex * ey * 1.75;
        float a = smoothstep(uDensity, uDensity + 0.11, d);
        a *= near;
        if (a < 0.01) discard;
        // Light from above: brighter where the cloud thins out upwards
        float above = fbm(p + vec2(0.0, 0.14) + warp);
        float lit = clamp(0.48 + (n - above) * 4.8 + (vUv.y - 0.45) * 0.9, 0.0, 1.0);
        lit = smoothstep(0.0, 1.0, lit);
        vec3 col = mix(uShadow, uLight, lit);
        col += uLight * (1.0 - smoothstep(0.0, 0.55, a)) * 0.35; // bright sunlit rims
        col = mix(col, uFog, smoothstep(uFogNear, uFogFar, vDepth) * 0.85);
        gl_FragColor = vec4(col, a * uOpacity);
        #include <colorspace_fragment>
      }
    `,
  });
}

// x, y, z = centre; w, h = size; dark = how stormy (0 golden … 1 dark)
const CLOUDS = [
  // far horizon, golden
  { x: -300, y: -40, z: -1900, w: 3600, h: 900, seed: 1.3, dark: 0.0, scale: [4.2, 1.4] },
  { x: 600, y: 80, z: -1550, w: 2600, h: 760, seed: 2.7, dark: 0.1, scale: [3.6, 1.4] },
  // big dramatic clouds
  { x: -760, y: 230, z: -1050, w: 1800, h: 760, seed: 4.2, dark: 0.6, scale: [2.8, 1.5] },
  { x: 820, y: 190, z: -950, w: 1600, h: 680, seed: 5.9, dark: 0.5, scale: [2.6, 1.4] },
  { x: 0, y: -250, z: -1150, w: 2800, h: 700, seed: 7.4, dark: 0.2, scale: [3.8, 1.3] },
  // near framing clouds
  { x: -560, y: -210, z: -380, w: 1050, h: 440, seed: 8.8, dark: 0.35, scale: [2.4, 1.3] },
  { x: 600, y: 240, z: -330, w: 950, h: 400, seed: 9.6, dark: 0.65, scale: [2.4, 1.3] },
  // the cloud deck the camera dives through
  { x: -150, y: -360, z: -430, w: 1900, h: 700, seed: 11.1, dark: 0.15, scale: [3.2, 1.4] },
  { x: 220, y: -470, z: -640, w: 2100, h: 760, seed: 12.5, dark: 0.3, scale: [3.4, 1.4] },
  { x: -100, y: -590, z: -850, w: 2300, h: 800, seed: 13.9, dark: 0.45, scale: [3.4, 1.4] },
  // below the deck: the maroon world
  { x: 0, y: -900, z: -1750, w: 3400, h: 950, seed: 15.2, dark: 0.5, scale: [4.0, 1.3] },
  { x: -650, y: -760, z: -1350, w: 1900, h: 640, seed: 16.6, dark: 0.6, scale: [3.0, 1.3] },
];

/* ------------------------------------------------------------------ */
/* The pigeon: geometry + skeleton built in code                       */
/* ------------------------------------------------------------------ */

// Bone indices
const ROOT = 0, HEAD = 1, TAIL = 2, L_SH = 3, L_EL = 4, L_WR = 5, R_SH = 6, R_EL = 7, R_WR = 8;
const WING = { 1: [L_SH, L_EL, L_WR], [-1]: [R_SH, R_EL, R_WR] };

// Bird faces +X, up is +Y, left wing points +Z. Body length ≈ 1.
export function buildPigeonGeometry() {
  const P = [], C = [], SI = [], SW = [];
  const tmp = new THREE.Color();

  function pushVertex(p, col, bones) {
    P.push(p.x, p.y, p.z);
    C.push(col.r, col.g, col.b);
    const b = bones.concat([[0, 0], [0, 0], [0, 0]]).slice(0, 4);
    for (const [i, w] of b) { SI.push(i); SW.push(w); }
  }

  // Add a three.js primitive, colouring and weighting each vertex by position
  function addPrimitive(geo, colourAt, bonesAt) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const pos = g.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      pushVertex(v, colourAt(v, tmp), bonesAt(v));
    }
  }

  const BODY = color('#8b93a3'), BELLY = color('#a9b0bc'), BACK = color('#7a8293');
  const NECK_GREEN = color('#4f8c76'), NECK_PURPLE = color('#7b5a92'), HEAD_C = color('#6c7485');
  const WING_C = color('#9aa2b1'), BAR = color('#404652'), PRIMARY = color('#3c424f'), EDGE = color('#6a7180');

  // Body: round chest, tapering towards the tail
  function taperBody(g) {
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const k = x < 0 ? 1 + (x / 0.42) * 0.5 : 1 + (x / 0.42) * 0.08;
      pos.setY(i, pos.getY(i) * k + (x < 0 ? x * 0.06 : 0));
      pos.setZ(i, pos.getZ(i) * k);
    }
    return g;
  }
  addPrimitive(
    taperBody(new THREE.SphereGeometry(1, 24, 16).scale(0.42, 0.2, 0.18)),
    (v, c) => c.copy(v.y < -0.06 ? BELLY : v.y > 0.1 ? BACK : BODY),
    () => [[ROOT, 1]]
  );
  // Neck: iridescent green/purple
  addPrimitive(
    new THREE.SphereGeometry(1, 14, 10).scale(0.15, 0.135, 0.12).translate(0.3, 0.08, 0),
    (v, c) => c.copy(NECK_GREEN).lerp(NECK_PURPLE, clamp(0.5 + v.z * 3 - (v.y - 0.08) * 3, 0, 1)),
    (v) => (v.x < 0.3 ? [[ROOT, 0.6], [HEAD, 0.4]] : [[HEAD, 0.7], [ROOT, 0.3]])
  );
  // Head
  addPrimitive(
    new THREE.SphereGeometry(1, 14, 10).scale(0.1, 0.092, 0.084).translate(0.43, 0.15, 0),
    (v, c) => c.copy(HEAD_C),
    () => [[HEAD, 1]]
  );
  // Beak (pale cere at the base, dark tip)
  addPrimitive(
    new THREE.ConeGeometry(0.024, 0.1, 6).rotateZ(-Math.PI / 2).translate(0.56, 0.135, 0),
    (v, c) => c.copy(v.x < 0.53 ? color('#d8d1c6') : color('#2f2f35')),
    () => [[HEAD, 1]]
  );
  // Orange eyes
  for (const side of [1, -1]) {
    addPrimitive(
      new THREE.SphereGeometry(0.018, 6, 5).translate(0.485, 0.17, side * 0.068),
      (v, c) => c.copy(color('#e0802c')),
      () => [[HEAD, 1]]
    );
  }

  // Tail: a fan with a dark band at the end
  const tailRows = [
    { x: -0.3, w: 0.08, y: 0.04, c: BODY },
    { x: -0.52, w: 0.14, y: 0.03, c: color('#7c8494') },
    { x: -0.74, w: 0.2, y: 0.015, c: color('#6f7787') },
    { x: -0.9, w: 0.24, y: 0.0, c: color('#353a45') },
  ];
  for (let i = 0; i < tailRows.length - 1; i++) {
    const a = tailRows[i], b = tailRows[i + 1];
    const wa = i === 0 ? [[ROOT, 0.5], [TAIL, 0.5]] : [[TAIL, 1]];
    const wb = [[TAIL, 1]];
    const v = (r, s) => new THREE.Vector3(r.x, r.y, s * r.w);
    const quad = [[v(a, 1), a.c, wa], [v(b, 1), b.c, wb], [v(b, -1), b.c, wb], [v(a, -1), a.c, wa]];
    for (const idx of [0, 1, 2, 0, 2, 3]) pushVertex(...quad[idx]);
  }

  // Wings: span stations (s) × chord points (c), weighted to shoulder/elbow/wrist
  const key = {
    s: [0, 0.35, 0.6, 0.8, 1],
    le: [0.17, 0.22, 0.17, 0.04, -0.24], // leading edge (x)
    te: [-0.26, -0.29, -0.27, -0.29, -0.31], // trailing edge (x)
    y: [0.1, 0.12, 0.12, 0.11, 0.1],
  };
  const at = (arr, s) => {
    for (let i = 0; i < key.s.length - 1; i++) {
      if (s <= key.s[i + 1]) return lerp(arr[i], arr[i + 1], (s - key.s[i]) / (key.s[i + 1] - key.s[i]));
    }
    return arr[arr.length - 1];
  };
  const SPAN = [0, 0.12, 0.24, 0.35, 0.45, 0.55, 0.63, 0.71, 0.79, 0.86, 0.93, 1];
  const CHORD = [0, 0.2, 0.4, 0.55, 0.7, 0.85, 1];

  function wingWeights(side, s) {
    const [sh, el, wr] = WING[side];
    if (s < 0.3) return [[sh, 1]];
    if (s < 0.42) { const t = (s - 0.3) / 0.12; return [[sh, 1 - t], [el, t]]; }
    if (s < 0.58) return [[el, 1]];
    if (s < 0.7) { const t = (s - 0.58) / 0.12; return [[el, 1 - t], [wr, t]]; }
    return [[wr, 1]];
  }
  function wingColour(s, c, out) {
    out.copy(WING_C);
    if (s > 0.08 && s < 0.5 && (Math.abs(c - 0.4) < 0.01 || Math.abs(c - 0.7) < 0.01)) out.copy(BAR); // two wing bars
    if (s > 0.6) out.lerp(PRIMARY, smoothstep(0.6, 0.95, s)); // dark flight feathers
    if (c > 0.99) out.lerp(EDGE, 0.5);
    return out.clone();
  }

  for (const side of [1, -1]) {
    const grid = SPAN.map((s, i) =>
      CHORD.map((c) => {
        let x = lerp(at(key.le, s), at(key.te, s), c);
        if (c === 1 && s > 0.55 && i % 2 === 1) x -= 0.05; // feather tips on the trailing edge
        const y = at(key.y, s) + 0.03 * Math.sin(Math.PI * c); // camber
        const z = side * (0.12 + s * 0.95);
        return [new THREE.Vector3(x, y, z), wingColour(s, c, new THREE.Color()), wingWeights(side, s)];
      })
    );
    for (let i = 0; i < SPAN.length - 1; i++) {
      for (let j = 0; j < CHORD.length - 1; j++) {
        const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
        for (const v of [a, b, c, a, c, d]) pushVertex(...v);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  geo.computeVertexNormals();
  return geo;
}

export function buildSkeleton() {
  const bone = (x, y, z) => {
    const b = new THREE.Bone();
    b.position.set(x, y, z);
    return b;
  };
  const root = bone(0, 0, 0);
  const head = bone(0.32, 0.1, 0);
  const tail = bone(-0.3, 0.03, 0);
  root.add(head, tail);
  const wing = (side) => {
    const sh = bone(0, 0.1, side * 0.12);
    const el = bone(0, 0.02, side * 0.342);
    const wr = bone(0, 0, side * 0.2755);
    root.add(sh);
    sh.add(el);
    el.add(wr);
    return [sh, el, wr];
  };
  return [root, head, tail, ...wing(1), ...wing(-1)];
}

// Wing pose from the flap phase: shoulder leads, elbow and wrist follow (a wave to the tip)
export function poseWings(bird, t) {
  const b = bird.bones;
  const p = bird.power;
  const ph = bird.phase;
  const glide = 0.2 + Math.sin(t * 1.3 + bird.seed) * 0.03; // held slightly up, in a shallow V
  const shoulder = lerp(glide, 0.1 + 0.88 * Math.sin(ph), p);
  const elbow = p * Math.sin(ph - 0.7) * 0.38;
  const wrist = p * Math.sin(ph - 1.3) * 0.55 - (1 - p) * 0.06;
  const fold = p * Math.max(0, Math.cos(ph)) * 0.6; // tuck in on the upstroke

  b[L_SH].rotation.set(-shoulder, 0, 0);
  b[L_EL].rotation.set(-elbow, -fold * 0.6, 0);
  b[L_WR].rotation.set(-wrist, -fold * 1.1, 0);
  b[R_SH].rotation.set(shoulder, 0, 0);
  b[R_EL].rotation.set(elbow, fold * 0.6, 0);
  b[R_WR].rotation.set(wrist, fold * 1.1, 0);

  b[TAIL].rotation.z = 0.04 - bird.body.rotation.z * 0.5;
  b[TAIL].scale.z = 1 + (1 - p) * 0.3; // fan the tail when gliding
  b[HEAD].rotation.z = -bird.body.rotation.z * 0.75; // pigeons keep the head steady
}

/* ------------------------------------------------------------------ */
/* Scene                                                               */
/* ------------------------------------------------------------------ */

function start() {
  const holder = document.querySelector('.sky');
  if (!holder) return;

  const canvas = document.createElement('canvas');
  canvas.className = 'sky-canvas';
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  } catch (e) {
    return; // no WebGL: the CSS sky stays
  }
  holder.prepend(canvas);
  const small = () => window.innerWidth < 700;
  // The sky is drawn at a reduced resolution and scaled up by the browser (the clouds are soft,
  // so this is invisible). If frames get slow, the resolution drops further; it recovers when smooth.
  const dpr = window.devicePixelRatio || 1;
  const maxScale = Math.min(dpr, small() ? 1 : 0.9);
  const minScale = 0.6;
  let scale = Math.min(maxScale, 0.75);
  let ceiling = maxScale; // the highest scale that has proven smooth
  renderer.setPixelRatio(scale);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xffffff, 700, 2600);
  const camera = new THREE.PerspectiveCamera(45, 1, 1, 6000);

  // Sky backdrop
  const skyQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), skyMaterial);
  skyQuad.frustumCulled = false;
  skyQuad.renderOrder = -10;
  scene.add(skyQuad);

  // Clouds
  const clouds = CLOUDS.map((def) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(def.w, def.h), makeCloudMaterial(def.seed, def.scale));
    mesh.position.set(def.x, def.y, def.z);
    scene.add(mesh);
    return { def, mesh };
  });

  // Light for the pigeons
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 2.2);
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(300, 500, 200);
  scene.add(hemi, key);

  // Pigeons
  const pigeonGeometry = buildPigeonGeometry();
  const pigeonMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: false,
    roughness: 0.75,
    metalness: 0,
    side: THREE.DoubleSide,
  });

  const CAMERA_START = new THREE.Vector3(0, 0, 300);
  const viewHalf = (z) => {
    const halfH = Math.max(50, CAMERA_START.z - z) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return { halfH, halfW: halfH * camera.aspect };
  };

  function createPigeon(firstTime) {
    const mesh = new THREE.SkinnedMesh(pigeonGeometry, pigeonMaterial);
    const bones = buildSkeleton();
    mesh.add(bones[0]);
    mesh.bind(new THREE.Skeleton(bones));
    mesh.frustumCulled = false;

    const body = new THREE.Group();
    body.add(mesh);
    const pivot = new THREE.Group();
    pivot.add(body);
    scene.add(pivot);

    const bird = { mesh, bones, body, pivot, phase: rand(0, Math.PI * 2), seed: rand(0, 100) };
    launch(bird, firstTime);
    return bird;
  }

  function launch(bird, firstTime) {
    bird.size = rand(8.5, 13);
    bird.mesh.scale.setScalar(bird.size);
    bird.z = rand(-650, 40);
    const { halfW, halfH } = viewHalf(bird.z);
    bird.dir = Math.random() < 0.5 ? 1 : -1;
    bird.margin = bird.size * 2.5;
    bird.x = firstTime ? rand(-halfW * 0.95, halfW * 0.95) : -bird.dir * (halfW + bird.margin);
    // mostly above or below the title; the odd far bird crosses the middle
    const band = Math.random();
    bird.y = band < 0.45 ? rand(halfH * 0.32, halfH * 0.8)
      : band < 0.85 ? rand(-halfH * 0.8, -halfH * 0.38)
      : rand(-halfH * 0.3, halfH * 0.3);
    bird.minY = -halfH * 0.85;
    bird.maxY = halfH * 0.85;
    bird.speed = rand(55, 90);
    bird.vz = rand(-28, 28);
    bird.vy = 0;
    bird.freq = rand(3.4, 4.4); // wingbeats per second
    bird.state = Math.random() < 0.7 ? 'flap' : 'glide';
    bird.stateLeft = rand(0.5, 3);
    bird.power = bird.state === 'flap' ? 1 : 0;
    bird.wait = firstTime ? 0 : rand(0.5, 5);
    bird.pivot.visible = bird.wait <= 0;
  }

  function updatePigeon(bird, dt, t) {
    if (bird.wait > 0) {
      bird.wait -= dt;
      if (bird.wait <= 0) bird.pivot.visible = true;
      return;
    }

    // Flap / glide rhythm
    bird.stateLeft -= dt;
    if (bird.y > bird.maxY) bird.state = 'glide';
    else if (bird.y < bird.minY) bird.state = 'flap';
    else if (bird.stateLeft <= 0) bird.state = bird.state === 'flap' ? 'glide' : 'flap';
    if (bird.stateLeft <= 0) bird.stateLeft = bird.state === 'flap' ? rand(1.8, 4) : rand(0.8, 2.2);

    const flapping = bird.state === 'flap';
    bird.power = lerp(bird.power, flapping ? 1 : 0, Math.min(1, dt * 3));
    bird.phase += dt * bird.freq * Math.PI * 2 * (0.25 + 0.75 * bird.power);

    bird.vy = lerp(bird.vy, flapping ? 14 : -18, Math.min(1, dt * 1.2));
    const vx = bird.dir * bird.speed * (1 - bird.vy * 0.004);
    bird.x += vx * dt;
    bird.y += bird.vy * dt;
    bird.z += bird.vz * dt;
    if (bird.z > 60 || bird.z < -680) bird.vz *= -1;

    // Body lifts on each downstroke
    const bob = -Math.cos(bird.phase) * 0.07 * bird.size * bird.power;
    bird.pivot.position.set(bird.x, bird.y + bob, bird.z);
    bird.pivot.rotation.y = Math.atan2(-bird.vz, vx);
    bird.body.rotation.z = clamp(Math.atan2(bird.vy, Math.abs(vx)) * 1.1, -0.4, 0.4); // pitch
    bird.body.rotation.x = Math.sin(t * 0.7 + bird.seed) * 0.09 * bird.dir; // gentle bank

    poseWings(bird, t);

    const { halfW } = viewHalf(bird.z);
    if (Math.sign(bird.x) === bird.dir && Math.abs(bird.x) > halfW + bird.margin + 20) launch(bird, false);
  }

  const pigeons = Array.from({ length: small() ? 6 : 10 }, () => createPigeon(true));

  // Camera path through the clouds as you scroll
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const camPath = new THREE.CatmullRomCurve3([V(0, 0, 300), V(0, -140, 60), V(0, -400, -300), V(0, -660, -700), V(0, -780, -1000)]);
  const lookPath = new THREE.CatmullRomCurve3([V(0, -10, -400), V(0, -200, -600), V(0, -540, -900), V(0, -820, -1500), V(0, -880, -1800)]);
  const camPos = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };

  // Colours for the current scroll position
  const mix = (key, endPalette, t) => PALETTES.sky[key].clone().lerp(endPalette[key], t);
  const endPalette = PALETTES.light; // the descent always ends in the warm ivory world

  let progress = window.__descent || 0;
  const motion = () => !reducedMotion.matches;

  function updateScene(t) {
    const p = progress;
    const m = smoothstep(0.25, 0.85, p);

    // Camera (stays put when reduced motion is on)
    const travel = motion() ? p : 0;
    camPath.getPoint(travel, camPos);
    lookPath.getPoint(travel, lookAt);
    pointer.sx = lerp(pointer.sx, pointer.x, 0.04);
    pointer.sy = lerp(pointer.sy, pointer.y, 0.04);
    camera.position.copy(camPos).add(new THREE.Vector3(pointer.sx * 14, -pointer.sy * 9, 0));
    camera.lookAt(lookAt);

    // Sky
    const u = skyMaterial.uniforms;
    u.uTop.value.copy(mix('top', endPalette, m));
    u.uMid.value.copy(mix('mid', endPalette, m));
    u.uHorizon.value.copy(mix('horizon', endPalette, m));
    u.uSun.value.copy(mix('sun', endPalette, m));
    u.uSunStrength.value = 1 - m * 0.85;
    u.uSunPos.value.set(0.72, 0.6 + travel * 0.6);
    u.uShift.value = -travel * 0.35;
    u.uAspect.value = camera.aspect;
    u.uTime.value = t;

    // Clouds
    const light = mix('cloudLight', endPalette, m);
    const shadow = mix('cloudShadow', endPalette, m);
    const fog = mix('fog', endPalette, m);
    for (const { def, mesh } of clouds) {
      const cu = mesh.material.uniforms;
      cu.uTime.value = t + def.seed * 10;
      cu.uLight.value.copy(light).lerp(shadow, def.dark * 0.45);
      cu.uShadow.value.copy(shadow).multiplyScalar(1 - def.dark * 0.35);
      cu.uFog.value.copy(fog);
      // keep clouds facing the camera (billboards), only turning around the vertical axis
      mesh.rotation.y = Math.atan2(camera.position.x - mesh.position.x, camera.position.z - mesh.position.z) * 0.3;
    }

    // Lights and fog for the pigeons
    hemi.color.copy(mix('hemiSky', endPalette, m));
    hemi.groundColor.copy(mix('hemiGround', endPalette, m));
    key.color.copy(mix('key', endPalette, m));
    scene.fog.color.copy(fog);
  }

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();

  // ---- Render loop (sleeps once you're down in the app, to save battery) ----
  let last = performance.now();
  let running = false;
  let restFor = 0;

  // Adaptive quality: average the frame time over ~0.5s windows
  let sampleTime = 0;
  let sampleFrames = 0;
  let smoothWindows = 0;
  function adapt(rawMs) {
    if (rawMs > 250) return; // tab switch or wake-up gap, not a slow frame
    sampleTime += rawMs;
    sampleFrames++;
    if (sampleFrames < 30) return;
    const avg = sampleTime / sampleFrames;
    sampleTime = 0;
    sampleFrames = 0;
    let next = scale;
    if (avg > 21) {
      ceiling = Math.max(minScale, scale * 0.95); // this scale was too heavy: don't come back to it
      next = Math.max(minScale, scale * 0.8);
      smoothWindows = 0;
    } else if (avg < 17.5 && ++smoothWindows >= 4 && scale < ceiling) {
      next = Math.min(ceiling, scale * 1.1);
      smoothWindows = 0;
    }
    if (Math.abs(next - scale) > 0.01) {
      scale = next;
      renderer.setPixelRatio(scale);
      resize();
    }
  }

  function frame(now) {
    adapt(now - last);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    if (motion()) for (const b of pigeons) updatePigeon(b, dt, t);
    updateScene(motion() ? t : 0);
    renderer.render(scene, camera);

    const settled = progress >= 0.999 && Math.abs(pointer.sx - pointer.x) < 0.01;
    restFor = settled ? restFor + dt : 0;
    if (!motion() || restFor > 0.6 || document.hidden) {
      renderer.setAnimationLoop(null);
      running = false;
    }
  }
  function wake() {
    if (running) return;
    running = true;
    last = performance.now();
    renderer.setAnimationLoop(frame);
  }

  // Reduced motion: pose the pigeons once, gliding, and draw still frames
  if (!motion()) {
    for (const b of pigeons) {
      b.power = 0;
      b.pivot.position.set(b.x, b.y, b.z);
      b.pivot.rotation.y = b.dir === 1 ? 0 : Math.PI;
      poseWings(b, 0);
    }
  }

  window.addEventListener('descent', (e) => {
    progress = e.detail;
    wake();
  });
  window.addEventListener('resize', () => { resize(); wake(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  if (window.matchMedia('(pointer: fine)').matches) {
    window.addEventListener('pointermove', (e) => {
      if (!motion()) return;
      pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
      wake();
    });
  }
  reducedMotion.addEventListener('change', wake);

  wake();
  requestAnimationFrame(() => document.documentElement.classList.add('sky-3d'));
}

start();
