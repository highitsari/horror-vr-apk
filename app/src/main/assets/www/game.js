// Hollow Woods: Gorilla Tag style WebXR fangame with PeerJS multiplayer. Static ES module, no build step.
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';

const R = 0.3;
const EYE = 1.6;
const HEIGHT = 1.8;
const GRAVITY = -12;
const WALK_SPEED = 4.5;
const JUMP_SPEED = 5.5;
const MAX_RELEASE_SPEED = 12;
const LOOK_SENS = 0.0022;
const SPAWN = new THREE.Vector3(0, 0, 8);
const PIXEL_SCALE = 3;        // internal render is 1/3 resolution for the PS1 look
const TAG_RANGE = 0.7;
const TAG_COOLDOWN = 1.0;
const STALK_SPEED = 2.4;
const JUMP_RANGE = 1.6;
const STALK_START_DELAY = 12; // seconds of lobby time before the stalker activates
const SEND_INTERVAL = 0.1;
const NAME_KEY = 'gtag_name';

// ---------- Display name ----------
// Browsers on Quest do not expose the Meta account name to web pages, so the default is
// a saved name from localStorage, or a generated PlayerNNNN. Players can change it any time.
let myName = localStorage.getItem(NAME_KEY) || ('Player' + Math.floor(1000 + Math.random() * 9000));

function setName(n) {
  const clean = (n || '').replace(/[<>]/g, '').trim().slice(0, 16);
  if (!clean) return;
  myName = clean;
  localStorage.setItem(NAME_KEY, clean);
}

// ---------- Scene ----------
const FOG_HORROR = new THREE.Color(0x1b2a22);
const FOG_IT = new THREE.Color(0x4a0606);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(FOG_HORROR.clone(), 18, 70);
scene.background = scene.fog.color;

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setPixelRatio(1);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 400);
camera.position.y = EYE;

const player = new THREE.Group();
player.position.copy(SPAWN);
player.add(camera);
scene.add(player);

// ---------- PS1 look: low-res buffer + vertex snapping ----------
const psUniforms = { uRes: { value: new THREE.Vector2(1, 1) } };

function ps1(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRes = psUniforms.uRes;
    shader.vertexShader = 'uniform vec2 uRes;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec3 ndc = gl_Position.xyz / gl_Position.w;
      ndc.xy = floor(ndc.xy * uRes * 0.5) / (uRes * 0.5);
      gl_Position = vec4(ndc * gl_Position.w, gl_Position.w);`
    );
  };
  material.customProgramCacheKey = () => 'ps1snap';
  return material;
}

function lambert(color, extra) {
  return ps1(new THREE.MeshLambertMaterial({ color, ...(extra || {}) }));
}

function resize() {
  const w = Math.ceil(window.innerWidth / PIXEL_SCALE);
  const h = Math.ceil(window.innerHeight / PIXEL_SCALE);
  renderer.setSize(w, h, false);
  psUniforms.uRes.value.set(w, h);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
resize();

scene.add(new THREE.HemisphereLight(0xcfe6ff, 0x2a3a2a, 1.0));
const sun = new THREE.DirectionalLight(0xffffff, 0.8);
sun.position.set(30, 60, 20);
scene.add(sun);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), lambert(0x3b5a3a));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// Red volumetric mist planes, shown mainly when the local player is IT.
const mists = [];
for (let i = 0; i < 14; i++) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 3),
    ps1(new THREE.MeshBasicMaterial({ color: 0x8a0a0a, transparent: true, opacity: 0, depthWrite: false }))
  );
  m.position.set((Math.random() - 0.5) * 60, 1.5, (Math.random() - 0.5) * 60);
  m.rotation.y = Math.random() * Math.PI;
  scene.add(m);
  mists.push({ mesh: m, phase: Math.random() * 10 });
}

// ---------- Map ----------
const colliders = []; // { min, max }

let seed = 1337;
function rand() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}

function addBlock(x, y, z, w, h, d, color) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert(color));
  mesh.position.set(x, y + h / 2, z);
  scene.add(mesh);
  colliders.push({
    min: new THREE.Vector3(x - w / 2, y, z - d / 2),
    max: new THREE.Vector3(x + w / 2, y + h, z + d / 2),
  });
}

function addTree(x, z) {
  const trunkH = 3 + rand() * 1.5;
  addBlock(x, 0, z, 0.6, trunkH, 0.6, 0x5a3a22);
  const crown = new THREE.Mesh(
    new THREE.ConeGeometry(1.6 + rand() * 0.6, 3 + rand() * 1.5, 6),
    lambert(0x1f4f24, { flatShading: true })
  );
  crown.position.set(x, trunkH + 1.5, z);
  scene.add(crown);
}

for (let i = 0; i < 140; i++) {
  const x = (rand() - 0.5) * 160;
  const z = (rand() - 0.5) * 160;
  if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 8) continue;
  addTree(x, z);
}

const rockColors = [0x7a7a7a, 0x5d4a43, 0x8c8478];
for (let i = 0; i < 40; i++) {
  const x = (rand() - 0.5) * 80;
  const z = (rand() - 0.5) * 80;
  if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 8) continue;
  const w = 1.5 + rand() * 2;
  const d = 1.5 + rand() * 2;
  const h = 0.5 + rand() * 2.5;
  addBlock(x, 0, z, w, h, d, rockColors[i % rockColors.length]);
}

for (let i = 0; i < 5; i++) {
  addBlock(6, 0, -4 - i * 2, 2, 0.5 * (i + 1), 2, 0x8a6a45);
}

for (let i = 0; i < 4; i++) {
  addBlock(-15, 0, -15, 3, 1.2 * (i + 1), 3, 0x666666);
}

// ---------- Gore: splatter particles and ground decals ----------
const particles = [];
const decals = [];
const particleGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
const bloodMat = ps1(new THREE.MeshBasicMaterial({ color: 0x8a0000 }));
const decalMat = ps1(new THREE.MeshBasicMaterial({ color: 0x3d0000, transparent: true, opacity: 0.9, depthWrite: false }));

function splat(pos) {
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(particleGeo, bloodMat);
    m.position.copy(pos).add(new THREE.Vector3(0, 1.0, 0));
    m.scale.setScalar(0.5 + Math.random());
    scene.add(m);
    const vel = new THREE.Vector3((Math.random() - 0.5) * 3, 1.5 + Math.random() * 3, (Math.random() - 0.5) * 3);
    particles.push({ mesh: m, vel, life: 1.6 });
  }
  const d = new THREE.Mesh(new THREE.CircleGeometry(0.35 + Math.random() * 0.4, 7), decalMat.clone());
  d.rotation.x = -Math.PI / 2;
  d.rotation.z = Math.random() * Math.PI;
  d.position.set(pos.x, 0.03, pos.z);
  scene.add(d);
  decals.push(d);
  if (decals.length > 80) scene.remove(decals.shift());
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.vel.y -= 9 * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    if (p.mesh.position.y < 0.03) {
      p.mesh.position.y = 0.03;
      p.vel.set(0, 0, 0);
    }
    p.life -= dt;
    if (p.life <= 0) {
      scene.remove(p.mesh);
      particles.splice(i, 1);
    }
  }
}

// ---------- Stalker (Gilla-style) ----------
const stalker = new THREE.Group();
const stalkerBody = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 2.4, 6), lambert(0x050505));
stalkerBody.position.y = 1.2;
stalker.add(stalkerBody);
const stalkerHead = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), lambert(0x0a0a0a));
stalkerHead.position.y = 2.5;
stalker.add(stalkerHead);
const eyeMat = ps1(new THREE.MeshBasicMaterial({ color: 0xff1a1a }));
for (const ex of [-0.12, 0.12]) {
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), eyeMat);
  eye.position.set(ex, 2.52, 0.26);
  stalker.add(eye);
}
stalker.position.set(-20, 0, 20);
stalker.visible = false;
scene.add(stalker);

let stalkActive = false;
let stalkTimer = 0;
let jumpCooldown = 0;
let stalkNetPos = null; // host-authoritative position for non-host clients

function jumpscare() {
  const el = document.getElementById('jumpscare');
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  playTone(80, 0.8, 'sawtooth', 0.6);
  setTimeout(() => playTone(40, 1.0, 'square', 0.5), 120);
}

function updateStalker(dt, now) {
  if (!stalkActive) return;
  jumpCooldown -= dt;
  const sPos = stalker.position;
  const camPos = camera.getWorldPosition(new THREE.Vector3());
  const camDir = camera.getWorldDirection(new THREE.Vector3());
  const center = new THREE.Vector3(sPos.x, 1.5, sPos.z);
  const toS = center.clone().sub(camPos);
  const dist = toS.length();
  const seen = dist < 35 && toS.normalize().dot(camDir) > 0.55;

  if (net.host || !net.id) {
    // Only the host (or a solo player) simulates the stalker so all clients agree.
    const cands = [player.position, ...[...remotes.values()].map((r) => r.group.position)];
    let tgt = null;
    let best = Infinity;
    for (const p of cands) {
      const d = Math.hypot(p.x - sPos.x, p.z - sPos.z);
      if (d < best) { best = d; tgt = p; }
    }
    if (tgt && !seen) {
      const dx = tgt.x - sPos.x;
      const dz = tgt.z - sPos.z;
      const len = Math.hypot(dx, dz);
      if (len > 1.2) {
        sPos.x += (dx / len) * STALK_SPEED * dt;
        sPos.z += (dz / len) * STALK_SPEED * dt;
      }
    }
  } else if (stalkNetPos) {
    sPos.lerp(stalkNetPos, 1 - Math.exp(-8 * dt));
  }

  stalker.rotation.y = Math.atan2(camPos.x - sPos.x, camPos.z - sPos.z);
  stalker.visible = dist < 45;
  const pulse = 0.8 + Math.sin(now * 6) * 0.2;
  eyeMat.color.setRGB(seen ? 1 : 0.7, 0, 0);
  stalker.scale.setScalar(seen ? 1 : pulse * 0.2 + 0.9);

  // Local jumpscare if the stalker reaches this player.
  const localD = Math.hypot(player.position.x - sPos.x, player.position.z - sPos.z);
  if (localD < JUMP_RANGE && jumpCooldown <= 0) {
    jumpscare();
    const a = Math.random() * Math.PI * 2;
    sPos.set(player.position.x + Math.sin(a) * 30, 0, player.position.z + Math.cos(a) * 30);
    jumpCooldown = 12;
  }
}

// ---------- Audio: heartbeat and stings ----------
let audioCtx = null;
let beatTimer = 0;

function ensureAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
}

function playTone(freq, dur, type, vol) {
  if (!audioCtx) return;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
  o.connect(g).connect(audioCtx.destination);
  o.start();
  o.stop(audioCtx.currentTime + dur);
}

function updateHeartbeat(dt) {
  if (!audioCtx || !stalkActive) return;
  const d = Math.hypot(player.position.x - stalker.position.x, player.position.z - stalker.position.z);
  const near = Math.max(0, 1 - d / 22);
  if (near <= 0.02) return;
  beatTimer -= dt;
  if (beatTimer <= 0) {
    playTone(50, 0.18, 'sine', 0.5 * near);
    setTimeout(() => playTone(45, 0.14, 'sine', 0.35 * near), 180);
    beatTimer = 0.95 - near * 0.45;
  }
}

// ---------- Avatars (remote players) ----------
const remotes = new Map(); // id -> { group, body, bodyMat, nameTag, hands, target, ry, it, name }

function makeNameTexture(name) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#fff';
  g.font = 'bold 30px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(name.slice(0, 16), 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  return t;
}

function makeRemote(id, name) {
  const group = new THREE.Group();
  const bodyMat = lambert(0x6b5b8a);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.3, 8), bodyMat);
  body.position.y = 0.95;
  group.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), lambert(0xffb37a));
  head.position.y = 1.7;
  group.add(head);
  const nameTag = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeNameTexture(name), depthTest: false }));
  nameTag.position.y = 2.2;
  nameTag.scale.set(0.9, 0.22, 1);
  group.add(nameTag);
  scene.add(group);
  const hands = [0, 1].map(() => {
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), lambert(0xffb37a));
    h.userData.target = new THREE.Vector3();
    scene.add(h);
    return h;
  });
  const r = { id, name, group, body, bodyMat, nameTag, hands, target: new THREE.Vector3(), ry: 0, it: false, fresh: true };
  remotes.set(id, r);
  return r;
}

function updateRemote(m) {
  let r = remotes.get(m.id);
  if (!r) r = makeRemote(m.id, m.n);
  if (r.name !== m.n) {
    r.name = m.n;
    r.nameTag.material.map.dispose();
    r.nameTag.material.map = makeNameTexture(m.n);
    r.nameTag.material.needsUpdate = true;
  }
  r.target.set(m.p[0], m.p[1], m.p[2]);
  if (r.fresh) {
    r.group.position.copy(r.target);
    r.fresh = false;
  }
  r.ry = m.r;
  r.it = !!m.it;
  r.bodyMat.color.set(r.it ? 0x9a1010 : 0x6b5b8a);
  r.hands.forEach((h, i) => {
    if (m.h && m.h[i]) h.userData.target.set(m.h[i][0], m.h[i][1], m.h[i][2]);
  });
  updateHud();
}

function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.group);
  r.hands.forEach((h) => scene.remove(h));
  remotes.delete(id);
  updateHud();
}

function updateRemotes(dt) {
  const k = 1 - Math.exp(-12 * dt);
  for (const r of remotes.values()) {
    r.group.position.lerp(r.target, k);
    r.group.rotation.y = r.ry;
    r.nameTag.position.y = 2.2;
    for (const h of r.hands) h.position.lerp(h.userData.target, k);
  }
}

// ---------- Multiplayer (PeerJS WebRTC, host relays) ----------
const net = { peer: null, id: null, host: false, code: '', conns: new Map() };

function myId() {
  return net.id || 'solo';
}

function setStatus(t) {
  document.getElementById('netStatus').textContent = t;
}

function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function sendAll(msg) {
  const s = JSON.stringify(msg);
  for (const c of net.conns.values()) {
    if (c.open) c.send(s);
  }
}

function wireConn(c) {
  net.conns.set(c.peer, c);
  c.on('data', (raw) => {
    const m = typeof raw === 'string' ? JSON.parse(raw) : raw;
    onNet(m);
    if (net.host) {
      const s = JSON.stringify(m);
      for (const [pid, oc] of net.conns) {
        if (pid !== c.peer && oc.open) oc.send(s);
      }
    }
  });
  const drop = () => {
    if (!net.conns.has(c.peer)) return;
    net.conns.delete(c.peer);
    removeRemote(c.peer);
    updateHud();
  };
  c.on('close', drop);
  c.on('error', drop);
}

function onNet(m) {
  if (m.t === 's') {
    if (m.id !== myId()) updateRemote(m);
  } else if (m.t === 'tag') {
    applyTag(m);
  } else if (m.t === 'st') {
    if (!net.host) {
      stalkActive = true;
      stalkNetPos = new THREE.Vector3(m.p[0], m.p[1], m.p[2]);
    }
  } else if (m.t === 'bye') {
    removeRemote(m.id);
  }
}

function startRoom(rawCode) {
  if (typeof Peer === 'undefined') {
    setStatus('Multiplayer library failed to load. Playing solo.');
    return;
  }
  const code = (rawCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || randomCode();
  net.code = code;
  const hostId = 'hw-' + code.toLowerCase() + '-host';
  setStatus('Connecting to room ' + code + '...');
  const p = new Peer(hostId);
  p.on('open', (id) => {
    net.peer = p;
    net.id = id;
    net.host = true;
    p.on('connection', (c) => wireConn(c));
    stalkTimer = 0;
    setStatus('Hosting room ' + code + '. Share this code.');
    updateHud();
  });
  p.on('error', (err) => {
    if (err.type === 'unavailable-id') {
      p.destroy();
      joinRoom(code, hostId);
    } else {
      setStatus('Network error: ' + err.type);
    }
  });
}

function joinRoom(code, hostId) {
  const p = new Peer();
  p.on('open', (id) => {
    net.peer = p;
    net.id = id;
    net.host = false;
    const c = p.connect(hostId, { reliable: true });
    wireConn(c);
    c.on('open', () => setStatus('Joined room ' + code));
    c.on('error', () => setStatus('Could not reach room ' + code));
    updateHud();
  });
  p.on('error', (err) => setStatus('Network error: ' + err.type));
}

// ---------- Tag / infection ----------
let isIt = false;
let tagCooldown = 0;
let sendTimer = 0;

function applyTag(m) {
  if (m.from === myId()) {
    isIt = false;
  } else {
    const f = remotes.get(m.from);
    if (f) f.it = false;
  }
  if (m.target === myId()) {
    isIt = true;
    splat(player.position);
    playTone(90, 0.4, 'sawtooth', 0.3);
  } else {
    const r = remotes.get(m.target);
    if (r) {
      r.it = true;
      splat(r.group.position);
    }
  }
  updateHud();
}

function doTag(targetId) {
  const msg = { t: 'tag', from: myId(), target: targetId };
  tagCooldown = TAG_COOLDOWN;
  sendAll(msg);
  applyTag(msg);
}

function updateTagging(dt) {
  tagCooldown -= dt;
  if (!isIt || tagCooldown > 0 || !net.id) return;
  const hp = new THREE.Vector3();
  for (const h of hands) {
    h.obj.getWorldPosition(hp);
    for (const r of remotes.values()) {
      if (r.it) continue;
      const center = r.group.position.clone().add(new THREE.Vector3(0, 1, 0));
      if (hp.distanceTo(center) < TAG_RANGE) {
        doTag(r.id);
        return;
      }
    }
  }
}

function updateSend(dt) {
  sendTimer -= dt;
  if (sendTimer > 0 || !net.id) return;
  sendTimer = SEND_INTERVAL;
  sendAll({
    t: 's',
    id: myId(),
    n: myName,
    p: [player.position.x, player.position.y, player.position.z],
    r: player.rotation.y,
    it: isIt,
    h: hands.map((h) => h.obj.getWorldPosition(new THREE.Vector3()).toArray()),
  });
  if (net.host && stalkActive) {
    sendAll({ t: 'st', p: stalker.position.toArray() });
  }
}

// ---------- HUD and name box ----------
const nameBox = document.getElementById('nameBox');
const nameEdit = document.getElementById('nameEdit');

function updateHud() {
  const count = remotes.size + 1;
  document.getElementById('roomInfo').textContent = net.code
    ? 'Room ' + net.code + ' - ' + count + ' player(s) - you are ' + myName
    : 'Solo - you are ' + myName;
  document.getElementById('itInfo').textContent = isIt
    ? 'You are IT. Tag someone with your hand!'
    : 'Run. Avoid the IT player.';
}

function openNameBox() {
  if (nameBox.classList.contains('open')) return;
  if (document.pointerLockElement) document.exitPointerLock();
  nameEdit.value = myName;
  nameBox.classList.add('open');
  nameEdit.focus();
}

function closeNameBox(save) {
  if (save) setName(nameEdit.value);
  nameBox.classList.remove('open');
  updateHud();
}

document.getElementById('btnName').addEventListener('click', openNameBox);
document.getElementById('nameSave').addEventListener('click', () => closeNameBox(true));
document.getElementById('nameCancel').addEventListener('click', () => closeNameBox(false));
nameEdit.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') closeNameBox(true);
  if (e.key === 'Escape') closeNameBox(false);
});

// ---------- Hands / controllers ----------
const hands = [];
const velocity = new THREE.Vector3();
let grounded = false;
const lastBodyMove = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpFwd = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpWalk = new THREE.Vector3();

for (let i = 0; i < 2; i++) {
  const controller = renderer.xr.getController(i);
  player.add(controller);
  controller.add(new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), lambert(0xffb37a)));
  const hand = {
    obj: controller,
    grabbing: false,
    anchored: false,
    hasPrev: false,
    prev: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    source: null,
  };
  controller.addEventListener('connected', (e) => { hand.source = e.data; });
  controller.addEventListener('disconnected', () => { hand.source = null; });
  controller.addEventListener('squeezestart', () => { hand.grabbing = true; });
  controller.addEventListener('squeezeend', () => {
    hand.grabbing = false;
    if (hand.anchored) {
      velocity.addScaledVector(hand.vel, -1);
      if (velocity.length() > MAX_RELEASE_SPEED) velocity.setLength(MAX_RELEASE_SPEED);
      if (velocity.y > 0) grounded = false;
    }
    hand.anchored = false;
  });
  hands.push(hand);
}

// ---------- Physics helpers ----------
function touching(p) {
  if (p.y < 0.12) return true;
  for (const b of colliders) {
    if (p.x >= b.min.x - 0.15 && p.x <= b.max.x + 0.15 &&
        p.y >= b.min.y - 0.15 && p.y <= b.max.y + 0.15 &&
        p.z >= b.min.z - 0.15 && p.z <= b.max.z + 0.15) {
      return true;
    }
  }
  return false;
}

function surfaceHeight(p) {
  let h = 0;
  for (const b of colliders) {
    if (p.x < b.min.x - R || p.x > b.max.x + R || p.z < b.min.z - R || p.z > b.max.z + R) continue;
    if (b.max.y <= p.y + 0.5 && b.max.y > h) h = b.max.y;
  }
  return h;
}

function resolveHorizontal(p) {
  for (const b of colliders) {
    if (b.max.y <= p.y + 0.5) continue;
    if (p.y + HEIGHT <= b.min.y) continue;
    if (p.y >= b.max.y) continue;
    const cx = THREE.MathUtils.clamp(p.x, b.min.x, b.max.x);
    const cz = THREE.MathUtils.clamp(p.z, b.min.z, b.max.z);
    const dx = p.x - cx;
    const dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 > 1e-10) {
      if (d2 >= R * R) continue;
      const d = Math.sqrt(d2);
      const push = (R - d) / d;
      p.x += dx * push;
      p.z += dz * push;
    } else {
      const left = p.x - b.min.x;
      const right = b.max.x - p.x;
      const back = p.z - b.min.z;
      const front = b.max.z - p.z;
      const m = Math.min(left, right, back, front);
      if (m === left) p.x = b.min.x - R;
      else if (m === right) p.x = b.max.x + R;
      else if (m === back) p.z = b.min.z - R;
      else p.z = b.max.z + R;
    }
  }
}

// ---------- Input ----------
const keys = {};
function isTyping() {
  const a = document.activeElement;
  return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA');
}
window.addEventListener('keydown', (e) => {
  if (isTyping()) return;
  keys[e.code] = true;
  if (e.code === 'KeyN') openNameBox();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

let pitch = 0;
renderer.domElement.addEventListener('click', () => {
  if (!renderer.xr.isPresenting && !nameBox.classList.contains('open')) {
    renderer.domElement.requestPointerLock();
  }
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  player.rotation.y -= e.movementX * LOOK_SENS;
  pitch = THREE.MathUtils.clamp(pitch - e.movementY * LOOK_SENS, -1.4, 1.4);
  camera.rotation.x = pitch;
});

function deadzone(v) {
  return Math.abs(v) > 0.15 ? v : 0;
}

function getMoveDir(out) {
  camera.getWorldDirection(tmpFwd);
  tmpFwd.y = 0;
  if (tmpFwd.lengthSq() < 1e-6) tmpFwd.set(0, 0, -1);
  tmpFwd.normalize();
  tmpRight.set(-tmpFwd.z, 0, tmpFwd.x);

  let f = 0;
  let r = 0;
  if (keys.KeyW) f += 1;
  if (keys.KeyS) f -= 1;
  if (keys.KeyD) r += 1;
  if (keys.KeyA) r -= 1;
  for (const hand of hands) {
    const gp = hand.source && hand.source.gamepad;
    if (gp && hand.source.handedness === 'left' && gp.axes.length >= 4) {
      r += deadzone(gp.axes[2]);
      f -= deadzone(gp.axes[3]);
    }
  }

  out.set(0, 0, 0).addScaledVector(tmpFwd, f).addScaledVector(tmpRight, r);
  if (out.lengthSq() > 1) out.normalize();
  return out;
}

// ---------- Mist and fog ----------
function updateMist(dt, now) {
  const target = (isIt ? 0.22 : 0.05) * (stalkActive ? 1 : 0.5);
  for (const m of mists) {
    m.mesh.position.x += Math.sin(now * 0.2 + m.phase) * dt * 0.6;
    m.mesh.position.z += Math.cos(now * 0.17 + m.phase) * dt * 0.6;
    m.mesh.material.opacity += (target - m.mesh.material.opacity) * (1 - Math.exp(-2 * dt));
    m.mesh.lookAt(camera.getWorldPosition(new THREE.Vector3()).x, 1.5, camera.getWorldPosition(new THREE.Vector3()).z);
  }
}

function updateFog(dt) {
  const target = isIt ? FOG_IT : FOG_HORROR;
  scene.fog.color.lerp(target, 1 - Math.exp(-3 * dt));
}

// ---------- Update ----------
function update(dt, now) {
  const start = player.position.clone();
  const bodyMove = new THREE.Vector3();

  // Arm swinging: gripping hands touching a surface push the body (Gorilla Tag style).
  for (const hand of hands) {
    hand.obj.getWorldPosition(tmpP);
    if (!hand.hasPrev) {
      hand.prev.copy(tmpP);
      hand.hasPrev = true;
    }
    const phys = tmpP.clone().sub(hand.prev).sub(lastBodyMove);
    hand.prev.copy(tmpP);
    hand.vel.copy(phys).divideScalar(Math.max(dt, 1e-3));
    hand.anchored = hand.grabbing && touching(tmpP);
    if (hand.anchored) bodyMove.sub(phys);
  }

  bodyMove.add(getMoveDir(tmpWalk).multiplyScalar(WALK_SPEED * dt));

  if (keys.Space && grounded) {
    velocity.y = JUMP_SPEED;
    grounded = false;
  }

  velocity.y += GRAVITY * dt;
  player.position.addScaledVector(velocity, dt);
  player.position.add(bodyMove);

  resolveHorizontal(player.position);
  const groundH = surfaceHeight(player.position);
  if (player.position.y <= groundH) {
    player.position.y = groundH;
    if (velocity.y < 0) velocity.y = 0;
    grounded = true;
  } else {
    grounded = false;
  }

  if (player.position.y < -30) {
    player.position.copy(SPAWN);
    velocity.set(0, 0, 0);
  }

  lastBodyMove.subVectors(player.position, start);

  updateRemotes(dt);
  updateTagging(dt);
  updateSend(dt);
  updateStalker(dt, now);
  updateHeartbeat(dt);
  updateParticles(dt);
  updateMist(dt, now);
  updateFog(dt);
}

// ---------- Entry ----------
const landing = document.getElementById('landing');
let started = false;

function enterGame(roomCode) {
  if (started) return;
  started = true;
  const n = document.getElementById('nameInput').value;
  if (n.trim()) setName(n);
  landing.classList.add('hidden');
  ensureAudio();
  if (roomCode !== null) startRoom(roomCode);
  stalkTimer = STALK_START_DELAY;
  updateHud();
}

const nameInputEl = document.getElementById('nameInput');
nameInputEl.value = myName;
document.getElementById('btnSolo').addEventListener('click', () => enterGame(null));
document.getElementById('btnJoin').addEventListener('click', () => {
  enterGame(document.getElementById('roomInput').value || '');
});

// VR button sits inside the landing form so it is usable before the session starts.
landing.querySelector('.form').appendChild(VRButton.createButton(renderer));
renderer.xr.addEventListener('sessionstart', () => {
  enterGame(document.getElementById('roomInput').value || '');
});

window.addEventListener('pagehide', () => {
  if (net.id) sendAll({ t: 'bye', id: myId() });
});

updateHud();
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = clock.elapsedTime;
  if (stalkTimer > 0) {
    stalkTimer -= dt;
    if (stalkTimer <= 0) stalkActive = true;
  }
  update(dt, now);
  renderer.render(scene, camera);
});

window.addEventListener('resize', resize);
