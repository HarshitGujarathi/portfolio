import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#faf6f0');

const fov = 30;
const camera = new THREE.PerspectiveCamera(fov, window.innerWidth / window.innerHeight, 10, 5000);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.42;

const keyLight = new THREE.DirectionalLight('#eef4ff', 1.4);
keyLight.position.set(-400, 500, 700);
scene.add(keyLight);

// State
let W = window.innerWidth;
let H = window.innerHeight;
let blockW = 0;
let blockH = 0;
let S = 1;
let navH = 0;
let panelW = 0;
let panelH = 0;
const gap = 14;

const pointer = new THREE.Vector2(0, 0);
const pointerWorld = new THREE.Vector3(0, 0, 0);
let pointerActive = false;
let pointerGlow = 0;

let openHovered = false;
let paperHovered = false;
let shattered = false;
let shatterProgress = 0;
let shatterDir = 0; // 1 = shattering, -1 = reassembling

const rootGroup = new THREE.Group();
scene.add(rootGroup);

// Shader uniform for lavender cursor glow
const glowUniforms = {
  uPointer: { value: new THREE.Vector3() },
  uGlow: { value: 0 },
  uScale: { value: 1 },
};

function makeGlassMaterial(irid = 0.55, withGlow = true) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#ede6dc'),
    roughness: 0.28,
    metalness: 0.02,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
    specularIntensity: 0.75,
    iridescence: irid,
    iridescenceIOR: 1.3,
    iridescenceThicknessRange: [250, 650],
    envMapIntensity: 1.0,
  });

  if (withGlow) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPointer = glowUniforms.uPointer;
      shader.uniforms.uGlow = glowUniforms.uGlow;
      shader.uniforms.uScale = glowUniforms.uScale;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorldPos;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uPointer;\nuniform float uGlow;\nuniform float uScale;\nvarying vec3 vWorldPos;')
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           float dGlow = length(vWorldPos.xy - uPointer.xy);
           float rad = 300.0 * uScale;
           totalEmissiveRadiance += vec3(0.42, 0.37, 0.62) * 0.16 * uGlow * exp(-1.6 * (dGlow / rad) * (dGlow / rad));`
        );
    };
  }
  return mat;
}

// Page Canvas Texture
const pageCanvas = document.createElement('canvas');
const pageCtx = pageCanvas.getContext('2d');
const pageTex = new THREE.CanvasTexture(pageCanvas);
pageTex.colorSpace = THREE.SRGBColorSpace;

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = text.split(' ');
  let line = '';
  let currY = y;
  for (let i = 0; i < words.length; i++) {
    const testLine = line + words[i] + ' ';
    if (ctx.measureText(testLine).width > maxWidth && i > 0) {
      ctx.fillText(line.trim(), x, currY);
      line = words[i] + ' ';
      currY += lineHeight;
    } else {
      line = testLine;
    }
  }
  ctx.fillText(line.trim(), x, currY);
}

function drawPageTexture() {
  const dpr = Math.max(window.devicePixelRatio || 1, 1.5);
  pageCanvas.width = Math.max(1, Math.floor(panelW * dpr));
  pageCanvas.height = Math.max(1, Math.floor(panelH * dpr));
  const ctx = pageCtx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, panelW, panelH);

  const px = panelW * 0.065;
  const maxW = panelW * 0.87;

  // Eyebrow
  ctx.fillStyle = 'rgba(28,25,23,0.65)';
  const eyeSize = Math.max(9, Math.min(12, panelW * 0.022));
  ctx.font = `600 ${eyeSize}px Inter, sans-serif`;
  wrapText(ctx, 'SOFTWARE DEVELOPER · E-COMMERCE ARCHITECT', px, panelH * 0.145, maxW, eyeSize * 1.35);

  // Headline
  const hSize = Math.min(panelW * 0.085, panelH * 0.16);
  const grad = ctx.createLinearGradient(0, panelH * 0.22, 0, panelH * 0.52);
  grad.addColorStop(0, '#1c1917');
  grad.addColorStop(1, '#44403c');
  ctx.fillStyle = grad;
  ctx.font = `600 ${hSize}px Inter, sans-serif`;
  ctx.fillText('Building software', px, panelH * 0.34);
  ctx.fillText('that scales.', px, panelH * 0.34 + hSize * 0.98);

  // Sub
  ctx.fillStyle = 'rgba(28,25,23,0.75)';
  const subSize = Math.max(10, Math.min(16, panelW * 0.026));
  ctx.font = `400 ${subSize}px Inter, sans-serif`;
  wrapText(
    ctx,
    '2.4+ years architecting data-driven e-commerce platforms, CRM pipelines, and behavioural analytics systems.',
    px,
    panelH * 0.56,
    maxW,
    subSize * 1.45
  );

  // Primary Pill
  const btnW = Math.max(108, 116 * S);
  const btnH = Math.max(36, 40 * S);
  const btnX = px;
  const btnY = panelH * 0.72;
  ctx.fillStyle = openHovered ? '#36d67e' : '#1c1917';
  ctx.beginPath();
  ctx.roundRect(btnX, btnY, btnW, btnH, Math.max(6, 6 * S));
  ctx.fill();
  ctx.fillStyle = openHovered ? '#09090b' : '#faf6f0';
  ctx.font = `500 ${Math.max(12, 13 * S)}px Inter, sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.fillText('Explore work', btnX + Math.max(14, 18 * S), btnY + btnH / 2);

  // Secondary Link
  const linkX = btnX + btnW + Math.max(12, 20 * S);
  ctx.fillStyle = 'rgba(28,25,23,0.92)';
  ctx.font = `500 ${Math.max(11, Math.min(14, panelW * 0.032))}px Inter, sans-serif`;
  const linkText = 'Read experience →';
  ctx.fillText(linkText, linkX, btnY + btnH / 2);
  ctx.textBaseline = 'alphabetic';
  if (paperHovered) {
    const m = ctx.measureText(linkText);
    ctx.fillRect(linkX, btnY + btnH * 0.72, m.width, 1.5);
  }

  // Footer
  ctx.fillStyle = 'rgba(28,25,23,0.48)';
  ctx.font = `400 ${11 * S}px Inter, sans-serif`;
  ctx.fillText('© Harshit Gujarathi', px, panelH * 0.93);
  const rightText = 'React · Node.js · Python · Shopify';
  const rw = ctx.measureText(rightText).width;
  ctx.fillText(rightText, panelW - px - rw, panelH * 0.93);

  pageTex.needsUpdate = true;
}

// Rounded polygon helper
function makeRoundedShape(pts, radius) {
  const shape = new THREE.Shape();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const v1 = new THREE.Vector2().subVectors(prev, curr).normalize();
    const v2 = new THREE.Vector2().subVectors(next, curr).normalize();
    const r = Math.min(radius, curr.distanceTo(prev) * 0.4, curr.distanceTo(next) * 0.4);
    const p1 = curr.clone().addScaledVector(v1, r);
    const p2 = curr.clone().addScaledVector(v2, r);
    if (i === 0) shape.moveTo(p1.x, p1.y);
    else shape.lineTo(p1.x, p1.y);
    shape.quadraticCurveTo(curr.x, curr.y, p2.x, p2.y);
  }
  shape.closePath();
  return shape;
}

// Inset polygon
function insetPoly(pts, d) {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  return pts.map((p) => {
    const dir = new THREE.Vector2(p.x - cx, p.y - cy).normalize();
    return new THREE.Vector2(p.x - dir.x * d, p.y - dir.y * d);
  });
}

// Pieces
const pieces = [];
const textMat = new THREE.MeshBasicMaterial({ map: pageTex, transparent: true });

// Nav Slab
const navMat = makeGlassMaterial(0.55, true);
const navMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), navMat);
rootGroup.add(navMesh);
pieces.push({
  mesh: navMesh,
  isNav: true,
  zOff: 0,
  zVel: 0,
  rotX: 0,
  rotY: 0,
  shatterVel: new THREE.Vector3(),
  shatterAxis: new THREE.Vector3(1, 0.3, 0.2).normalize(),
  shatterAngle: 2.4,
  stagger: 0,
});

// 5 Cell Shards
for (let i = 0; i < 5; i++) {
  const group = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.BufferGeometry(), makeGlassMaterial(0.55, true));
  const label = new THREE.Mesh(new THREE.BufferGeometry(), textMat);
  group.add(glass);
  group.add(label);
  rootGroup.add(group);
  pieces.push({
    mesh: group,
    glass,
    label,
    isNav: false,
    zOff: 0,
    zVel: 0,
    rotX: 0,
    rotY: 0,
    shatterVel: new THREE.Vector3(),
    shatterAxis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
    shatterAngle: 2.0 + Math.random() * 1.6,
    stagger: (i + 1) * 0.03,
  });
}

// Back Sliver
const backMat = makeGlassMaterial(0.35, false);
const backMesh = new THREE.Mesh(new THREE.BufferGeometry(), backMat);
backMesh.scale.set(0, 0, 0);
scene.add(backMesh);

function layout() {
  W = window.innerWidth;
  H = window.innerHeight;
  renderer.setSize(W, H);
  camera.aspect = W / H;
  const dist = H / (2 * Math.tan((fov * Math.PI) / 360));
  camera.position.set(0, 0, dist);
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();

  const isPhone = W < 640;
  const mx = isPhone ? 16 : W * 0.055;
  const my = isPhone ? 16 : H * 0.085;
  blockW = Math.max(100, W - mx * 2);
  blockH = Math.max(100, H - my * 2);
  S = Math.max(0.1, blockW / 1730);
  glowUniforms.uScale.value = S;

  navH = blockH * 0.108;
  panelW = blockW;
  panelH = blockH - navH - gap;

  // Nav mesh
  const navGeo = new THREE.ExtrudeGeometry(
    makeRoundedShape(
      [
        new THREE.Vector2(-blockW / 2, -navH / 2),
        new THREE.Vector2(blockW / 2, -navH / 2),
        new THREE.Vector2(blockW / 2, navH / 2),
        new THREE.Vector2(-blockW / 2, navH / 2),
      ],
      20 * S
    ),
    { depth: 13 * S, bevelEnabled: true, bevelThickness: 2.6 * S, bevelSize: 2.6 * S, bevelSegments: 3 }
  );
  navMesh.geometry.dispose();
  navMesh.geometry = navGeo;
  navMesh.position.set(0, blockH / 2 - navH / 2, 0);

  // Back sliver
  const k = W / 1918;
  const bPts = [
    new THREE.Vector2((0.147 - 0.5) * W, (0.5 - 0.243) * H),
    new THREE.Vector2((0.252 - 0.5) * W, (0.5 - 0.169) * H),
    new THREE.Vector2((0.287 - 0.5) * W, (0.5 - 0.277) * H),
    new THREE.Vector2((0.151 - 0.5) * W, (0.5 - 0.258) * H),
  ];
  backMesh.geometry.dispose();
  backMesh.geometry = new THREE.ExtrudeGeometry(makeRoundedShape(bPts, 14 * k), {
    depth: 11 * k,
    bevelEnabled: true,
    bevelThickness: 2 * k,
    bevelSize: 2 * k,
    bevelSegments: 3,
  });
  backMesh.rotation.set(0.08, -0.16, 0);

  // Position DOM overlays
  const navDom = document.getElementById('navDom');
  navDom.style.left = `${mx}px`;
  navDom.style.top = `${my}px`;
  navDom.style.width = `${blockW}px`;
  navDom.style.height = `${navH}px`;

  const panelDom = document.getElementById('panelDom');
  panelDom.style.width = `${panelW}px`;
  panelDom.style.height = `${panelH}px`;
  panelDom.style.left = `${mx}px`;
  panelDom.style.top = `${my + navH + gap}px`;

  drawPageTexture();
  rebuildCells(0);
}

function rebuildCells(t) {
  const portrait = H > W;
  const pt = (nx, ny) => {
    const x = portrait ? ny : nx;
    const y = portrait ? nx : ny;
    return new THREE.Vector2((x - 0.5) * panelW, (0.5 - y) * panelH - (navH + gap) / 2);
  };

  const tAB = pt(0.22 + Math.sin(t * 0.4) * 0.03, 0);
  const tBC = pt(0.515 + Math.sin(t * 0.35 + 1) * 0.03, 0);
  const tCE = pt(0.84 + Math.sin(t * 0.5 + 2) * 0.03, 0);
  const bAD = pt(0.34 + Math.sin(t * 0.45 + 3) * 0.03, 1);
  const bDE = pt(0.865 + Math.sin(t * 0.38 + 4) * 0.03, 1);

  const J0 = pt(0.385 + Math.sin(t * 0.32) * 0.03, 0.72 + Math.cos(t * 0.41) * 0.05);
  const J1 = pt(0.48 + Math.sin(t * 0.37 + 1.5) * 0.03, 0.62 + Math.cos(t * 0.33 + 1) * 0.05);
  const J2 = pt(0.716 + Math.sin(t * 0.42 + 2.5) * 0.03, 0.49 + Math.cos(t * 0.36 + 2) * 0.05);

  const TL = pt(0, 0), TR = pt(1, 0), BL = pt(0, 1), BR = pt(1, 1);
  const cells = [
    [TL, tAB, J0, bAD, BL],
    [tAB, tBC, J1, J0],
    [tBC, tCE, J2, J1],
    [J0, J1, J2, bDE, bAD],
    [tCE, TR, BR, bDE, J2],
  ];

  const halfGap = 7 * S;
  const depth = 13 * S;
  const panelCenterY = -(navH + gap) / 2;

  cells.forEach((rawPts, idx) => {
    const p = pieces[idx + 1];
    const pts = insetPoly(rawPts, halfGap);
    const shape = makeRoundedShape(pts, 20 * S);

    p.glass.geometry.dispose();
    p.glass.geometry = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 2.6 * S,
      bevelSize: 2.6 * S,
      bevelSegments: 3,
    });

    const labelGeo = new THREE.ShapeGeometry(shape);
    const pos = labelGeo.attributes.position;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      uvs[i * 2] = (vx + panelW / 2) / panelW;
      uvs[i * 2 + 1] = (vy - panelCenterY + panelH / 2) / panelH;
    }
    labelGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    p.label.geometry.dispose();
    p.label.geometry = labelGeo;
    p.label.position.z = depth + 2.8 * S;
  });
}

// Interaction
const raycaster = new THREE.Raycaster();
let hoveredPiece = null;

window.addEventListener('pointermove', (e) => {
  pointerActive = true;
  pointer.x = (e.clientX / W) * 2 - 1;
  pointer.y = -(e.clientY / H) * 2 + 1;
  pointerWorld.set(pointer.x * (W / 2), pointer.y * (H / 2), 0);
  glowUniforms.uPointer.value.copy(pointerWorld);
});

window.addEventListener('pointerleave', () => {
  pointerActive = false;
  hoveredPiece = null;
});

// Web Audio API: Synthesized Glass Shatter Sound
let audioCtx = null;
function playGlassShatter() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();

    const now = audioCtx.currentTime;

    // 1. Deep impact thud
    const thud = audioCtx.createOscillator();
    const thudGain = audioCtx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(140, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.28);
    thudGain.gain.setValueAtTime(0.65, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    thud.connect(thudGain).connect(audioCtx.destination);
    thud.start(now);
    thud.stop(now + 0.32);

    // 2. Long, strong, loud crack (high-pass filtered noise burst)
    const bufferSize = Math.floor(audioCtx.sampleRate * 1.15);
    const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (audioCtx.sampleRate * 0.28));
    }
    const noise = audioCtx.createBufferSource();
    noise.buffer = noiseBuffer;
    const hp = audioCtx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1200, now);
    const noiseGain = audioCtx.createGain();
    noiseGain.gain.setValueAtTime(0.85, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
    noise.connect(hp).connect(noiseGain).connect(audioCtx.destination);
    noise.start(now);

    // 3. Long cascading crystalline shard tinkles (~1.5s)
    const freqs = [1850, 2200, 2650, 3100, 3550, 4050, 4500, 4950, 5400, 5850, 6300, 6800, 7250, 7700];
    freqs.forEach((f, idx) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const t0 = now + idx * 0.065;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f + Math.random() * 320, t0);
      gain.gain.setValueAtTime(0.16, t0);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.45 + Math.random() * 0.35);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.85);
    });
  } catch {
    // Ignore audio errors if blocked by browser policy
  }
}

function spawnBloodDrops() {
  const layer = document.getElementById('bloodLayer');
  if (!layer || typeof gsap === 'undefined') return;
  layer.innerHTML = '';
  for (let i = 0; i < 14; i++) {
    const drop = document.createElement('div');
    drop.className = 'blood-drop';
    drop.style.left = `${8 + Math.random() * 84}%`;
    const scale = 0.7 + Math.random() * 0.9;
    drop.style.transform = `scale(${scale})`;
    layer.appendChild(drop);

    gsap.fromTo(
      drop,
      { y: -20, opacity: 0.95 },
      {
        y: window.innerHeight + 40,
        opacity: 0,
        duration: 1.4 + Math.random() * 1.2,
        delay: Math.random() * 0.45,
        ease: 'power2.in',
        onComplete: () => drop.remove(),
      }
    );
  }
}

let bloodHealed = false;

function spawnDropAt(x, y) {
  if (bloodHealed) return;
  const layer = document.getElementById('bloodLayer');
  if (!layer || typeof gsap === 'undefined') return;
  const drop = document.createElement('div');
  drop.className = 'blood-drop';
  drop.style.left = `${x}px`;
  drop.style.top = `${y}px`;
  const scale = 0.65 + Math.random() * 0.6;
  drop.style.transform = `scale(${scale})`;
  layer.appendChild(drop);

  gsap.fromTo(
    drop,
    { y: 0, opacity: 0.95 },
    {
      y: 120 + Math.random() * 140,
      opacity: 0,
      duration: 0.9 + Math.random() * 0.5,
      ease: 'power2.in',
      onComplete: () => drop.remove(),
    }
  );
}

document.querySelectorAll('.glass-section, .paper-chip').forEach((el) => {
  el.addEventListener('pointerenter', (e) => spawnDropAt(e.clientX, e.clientY));
  el.addEventListener('pointerdown', (e) => spawnDropAt(e.clientX, e.clientY));
});

function healAllBlood() {
  bloodHealed = true;
  const layer = document.getElementById('bloodLayer');
  const bloodVideo = document.getElementById('bloodVideo');
  if (bloodVideo) {
    bloodVideo.style.opacity = '0';
    setTimeout(() => (bloodVideo.style.display = 'none'), 450);
  }
  if (paperViewEl) {
    paperViewEl.style.backgroundColor = 'transparent';
  }
  if (layer) {
    layer.querySelectorAll('.blood-drop').forEach((d) => d.remove());
  }
  const contactBox = document.getElementById('contactBox');
  if (contactBox) contactBox.classList.add('bandaged');
  if (bandageBtn) {
    bandageBtn.classList.add('healed');
    bandageBtn.querySelector('.bandage-text').textContent = '✓ Bandage Applied — All bleeding stopped';
  }
}

// Real-time Canvas Dripping Blood Simulation
const bloodCanvas = document.getElementById('bloodCanvas');
const bCtx = bloodCanvas ? bloodCanvas.getContext('2d') : null;
const drips = Array.from({ length: 34 }, (_, i) => ({
  xFrac: (i + 0.5) / 34 + (Math.random() - 0.5) * 0.02,
  width: 8 + Math.random() * 18,
  speed: 0.6 + Math.random() * 0.85,
  len: 0,
}));

function renderBloodCanvas(scrollPct) {
  if (!bloodCanvas || !bCtx) return;
  if (bloodCanvas.width !== window.innerWidth || bloodCanvas.height !== window.innerHeight) {
    bloodCanvas.width = window.innerWidth;
    bloodCanvas.height = window.innerHeight;
  }
  bCtx.clearRect(0, 0, bloodCanvas.width, bloodCanvas.height);
  if (bloodHealed || scrollPct <= 0.01) return;

  const grad = bCtx.createLinearGradient(0, 0, 0, bloodCanvas.height);
  grad.addColorStop(0, 'rgba(105, 12, 12, 0.94)');
  grad.addColorStop(0.6, 'rgba(165, 22, 22, 0.9)');
  grad.addColorStop(1, 'rgba(210, 32, 32, 0.95)');

  drips.forEach((d) => {
    const targetLen = Math.min(bloodCanvas.height + 30, scrollPct * bloodCanvas.height * 1.15 * d.speed);
    d.len += (targetLen - d.len) * 0.12;
    const x = d.xFrac * bloodCanvas.width;
    const r = d.width / 2;

    bCtx.fillStyle = grad;
    bCtx.beginPath();
    bCtx.moveTo(x - r, 0);
    bCtx.lineTo(x + r, 0);
    bCtx.lineTo(x + r, d.len);
    bCtx.arc(x, d.len, r, 0, Math.PI);
    bCtx.closePath();
    bCtx.fill();

    // Glossy specular highlight on each drip
    bCtx.fillStyle = 'rgba(255, 180, 180, 0.28)';
    bCtx.beginPath();
    bCtx.ellipse(x - r * 0.35, Math.max(8, d.len - r * 0.2), r * 0.2, Math.min(18, d.len * 0.15), 0, 0, Math.PI * 2);
    bCtx.fill();
  });
}
const paperViewEl = document.getElementById('paperView');
let lastScrollDrop = 0;
function updateBloodOnScroll() {
  if (bloodHealed || !paperViewEl) return;
  const fill = document.getElementById('bloodFill');
  if (!fill) return;
  const maxScroll = paperViewEl.scrollHeight - paperViewEl.clientHeight;
  const pct = maxScroll > 0 ? Math.min(1, paperViewEl.scrollTop / maxScroll) : 0;
  fill.style.opacity = '1';
  fill.style.height = `${Math.min(100, pct * 125)}%`;
  paperViewEl.style.backgroundColor = `rgba(153, 27, 27, ${Math.min(0.55, pct * 0.65)})`;

  const now = performance.now();
  if (now - lastScrollDrop > 180) {
    lastScrollDrop = now;
    spawnDropAt(Math.random() * window.innerWidth, 20);
  }
}

if (paperViewEl) {
  paperViewEl.addEventListener('scroll', updateBloodOnScroll, { passive: true });
  paperViewEl.addEventListener('wheel', updateBloodOnScroll, { passive: true });
  paperViewEl.addEventListener('touchmove', updateBloodOnScroll, { passive: true });
}

const bandageBtn = document.getElementById('bandageBtn');
if (bandageBtn) {
  bandageBtn.addEventListener('click', healAllBlood);
}

function playMedikitOpen() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;

    // 1. Mechanical latch click
    const latch = audioCtx.createOscillator();
    const latchGain = audioCtx.createGain();
    latch.type = 'triangle';
    latch.frequency.setValueAtTime(880, now);
    latch.frequency.exponentialRampToValueAtTime(320, now + 0.08);
    latchGain.gain.setValueAtTime(0.85, now);
    latchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    latch.connect(latchGain).connect(audioCtx.destination);
    latch.start(now);
    latch.stop(now + 0.1);

    // 2. Soft lid-opening whoosh
    const bufLen = Math.floor(audioCtx.sampleRate * 0.45);
    const buf = audioCtx.createBuffer(1, bufLen, audioCtx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.sin((i / bufLen) * Math.PI);
    }
    const noise = audioCtx.createBufferSource();
    noise.buffer = buf;
    const bp = audioCtx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(450, now + 0.08);
    bp.frequency.exponentialRampToValueAtTime(1600, now + 0.5);
    const nGain = audioCtx.createGain();
    nGain.gain.setValueAtTime(0.65, now + 0.08);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    noise.connect(bp).connect(nGain).connect(audioCtx.destination);
    noise.start(now + 0.08);

    // 3. Clean healing chime
    [523.25, 659.25].forEach((freq, i) => {
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      const t0 = now + 0.45 + i * 0.1;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.45, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.4);
      osc.connect(g).connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.42);
    });
  } catch {
    // Ignore audio errors
  }
}

// Open Medikit on click with GSAP animation (takes ~0.9s) and wipe all blood
const contactBox = document.getElementById('contactBox');
let medikitOpened = false;
if (contactBox) {
  contactBox.addEventListener('click', () => {
    if (medikitOpened) return;
    medikitOpened = true;
    playMedikitOpen();
    const lid = contactBox.querySelector('.medikit-lid');
    if (typeof gsap !== 'undefined' && lid) {
      const tl = gsap.timeline({ onComplete: healAllBlood });
      tl.to(contactBox, { scale: 0.98, duration: 0.15, ease: 'power1.out' })
        .to(contactBox, { scale: 1, duration: 0.25, ease: 'back.out(2)' })
        .to(lid, {
          rotateX: 95,
          opacity: 0,
          duration: 0.85,
          ease: 'power3.inOut',
          onComplete: () => (lid.style.display = 'none'),
        });
    } else {
      healAllBlood();
    }
  });
}

function animatePaperSections() {
  if (typeof gsap === 'undefined') return;
  document.querySelectorAll('#paperView .glass-section').forEach((sec, idx) => {
    const fromX = idx % 2 === 0 ? -60 : 60;
    gsap.fromTo(
      sec,
      { x: fromX, opacity: 0 },
      {
        x: 0,
        opacity: 1,
        duration: 0.65,
        delay: idx * 0.08,
        ease: 'power3.out',
      }
    );
  });
}

function playPowerOnBoot(onDone) {
  const screen = document.getElementById('powerOnScreen');
  const fill = document.getElementById('powerFill');
  if (!screen || !fill || typeof gsap === 'undefined') {
    onDone();
    return;
  }
  const tl = gsap.timeline({
    onComplete: () => {
      gsap.to(screen, { opacity: 0, duration: 0.45, ease: 'power2.out', onComplete: onDone });
    },
  });
  tl.set(fill, { width: '0%' })
    .set('.switch-board, .power-text, .power-bar', { opacity: 0 })
    .set('.power-dev', { opacity: 0.2, scale: 0.9 })
    // 1. Slowly black out the screen
    .to(screen, { opacity: 1, duration: 0.75, ease: 'power2.inOut' })
    // 2. Master switch powers on
    .fromTo('.switch-board', { y: -14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.4, ease: 'power2.out' })
    // 3. Devices power on one by one
    .to('.power-dev', { opacity: 1, scale: 1, borderColor: '#059669', duration: 0.45, stagger: 0.18, ease: 'back.out(1.7)' })
    .to('.power-text, .power-bar', { opacity: 1, duration: 0.3 }, '-=0.2')
    // 4. Boot progress fills smoothly
    .to(fill, { width: '100%', duration: 1.3, ease: 'power2.inOut' });
}

function triggerShatter() {
  if (shattered) return;
  shattered = true;
  shatterDir = 1;
  playGlassShatter();
  spawnBloodDrops();
  pieces.forEach((p) => {
    p.shatterVel.set((Math.random() - 0.5) * 380 * S, -120 * S - Math.random() * 160 * S, (220 + Math.random() * 220) * S);
  });
  setTimeout(() => {
    playPowerOnBoot(() => {
      document.getElementById('paperView').classList.add('active');
      document.getElementById('paperView').setAttribute('aria-hidden', 'false');
      animatePaperSections();
    });
  }, 320);
}

function triggerBack() {
  if (!shattered) return;
  shattered = false;
  shatterDir = -1;
  document.getElementById('paperView').classList.remove('active');
  document.getElementById('paperView').setAttribute('aria-hidden', 'true');
}

document.getElementById('paperBtn').addEventListener('click', triggerShatter);
document.getElementById('openBtn').addEventListener('click', triggerShatter);
document.querySelectorAll('[data-action="shatter"]').forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); triggerShatter(); }));
document.getElementById('backBtn').addEventListener('click', triggerBack);

document.getElementById('openBtn').addEventListener('pointerenter', () => { openHovered = true; drawPageTexture(); });
document.getElementById('openBtn').addEventListener('pointerleave', () => { openHovered = false; drawPageTexture(); });
document.getElementById('paperBtn').addEventListener('pointerenter', () => { paperHovered = true; drawPageTexture(); });
document.getElementById('paperBtn').addEventListener('pointerleave', () => { paperHovered = false; drawPageTexture(); });

window.addEventListener('resize', layout);
layout();

// Animation Loop
let lastTime = performance.now();
let rebuildAcc = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  const t = now * 0.001;

  // Rebuild cut pattern (~45x/s desktop, ~24x/s mobile/tablet for smooth 60fps)
  rebuildAcc += dt;
  const rebuildInterval = W <= 900 ? 1 / 24 : 1 / 45;
  if (rebuildAcc >= rebuildInterval && !shattered) {
    rebuildAcc = 0;
    rebuildCells(t);
  }

  // Cursor glow fade
  pointerGlow += ((pointerActive && !shattered ? 1 : 0) - pointerGlow) * Math.min(1, dt * 8);
  glowUniforms.uGlow.value = pointerGlow;

  // Global tilt
  const targetRotY = pointerActive ? THREE.MathUtils.degToRad(pointer.x * 7 - 1.2) : 0;
  const targetRotX = pointerActive ? THREE.MathUtils.degToRad(-pointer.y * 5.5 + 0.8) : 0;
  const ease = 1 - Math.exp(-dt / 0.3);
  rootGroup.rotation.y += (targetRotY - rootGroup.rotation.y) * ease;
  rootGroup.rotation.x += (targetRotX - rootGroup.rotation.x) * ease;

  // Raycast hover
  if (pointerActive && !shattered) {
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(pieces.map((p) => (p.isNav ? p.mesh : p.glass)), false);
    hoveredPiece = hits.length ? pieces.find((p) => p.mesh === hits[0].object || p.glass === hits[0].object) : null;
  } else {
    hoveredPiece = null;
  }

  // Spring physics per piece
  pieces.forEach((p) => {
    const isHov = p === hoveredPiece;
    const targetZ = isHov ? (p.isNav ? 32 * S : 50 * S) : 0;
    const k = 170;
    const c = 19;
    const acc = k * (targetZ - p.zOff) - c * p.zVel;
    p.zVel += acc * dt;
    p.zOff += p.zVel * dt;

    const mat = p.isNav ? p.mesh.material : p.glass.material;
    mat.iridescence += ((isHov ? 1.0 : 0.55) - mat.iridescence) * Math.min(1, dt * 10);
    mat.envMapIntensity += ((isHov ? 1.9 : 1.0) - mat.envMapIntensity) * Math.min(1, dt * 10);

    if (shatterDir !== 0) {
      shatterProgress = THREE.MathUtils.clamp(shatterProgress + shatterDir * (dt / 0.72), 0, 1);
      const u = shatterProgress;
      const e = shatterDir === 1 ? u * u * u : 1 - Math.pow(1 - u, 3);
      p.mesh.position.set(p.shatterVel.x * e, p.shatterVel.y * e - 300 * S * e * e, p.zOff + p.shatterVel.z * e);
      p.mesh.setRotationFromAxisAngle(p.shatterAxis, p.shatterAngle * e);
    } else {
      p.mesh.position.z = p.zOff;
    }
  });

  // Back sliver idle wobble + scale
  const backTarget = shattered ? 1 : 0;
  const s = backMesh.scale.x + (backTarget - backMesh.scale.x) * Math.min(1, dt * 8);
  backMesh.scale.set(s, s, s);
  backMesh.rotation.z = Math.sin(t * 2.0) * 0.035;

  // Scrub #bloodVideo forward on scroll down and reverse on scroll up
  if (shattered && !bloodHealed && paperViewEl) {
    const maxScroll = paperViewEl.scrollHeight - paperViewEl.clientHeight;
    const pct = maxScroll > 0 ? Math.min(1, paperViewEl.scrollTop / maxScroll) : 0;
    const bloodVideo = document.getElementById('bloodVideo');
    if (bloodVideo) {
      bloodVideo.style.opacity = pct > 0.01 ? '0.82' : '0';
      if (bloodVideo.duration && Number.isFinite(bloodVideo.duration)) {
        const targetTime = pct * bloodVideo.duration;
        if (Math.abs(bloodVideo.currentTime - targetTime) > 0.03) {
          bloodVideo.currentTime = targetTime;
        }
      }
    }
  }

  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
