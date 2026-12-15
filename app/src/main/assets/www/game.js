// Gorilla Tag style WebXR / Three.js fangame. Static ES module, no build step.
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';

const R = 0.3;              // player body radius
const EYE = 1.6;            // desktop eye height above feet
const HEIGHT = 1.8;         // collision height
const GRAVITY = -12;
const WALK_SPEED = 4.5;
const JUMP_SPEED = 5.5;
const MAX_RELEASE_SPEED = 12;
const LOOK_SENS = 0.0022;
const SPAWN = new THREE.Vector3(0, 0, 8);

// ---------- Scene ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fd8ff);
scene.fog = new THREE.Fog(0x9fd8ff, 60, 180);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.05, 400);
camera.position.y = EYE;

// The player group is the "dolly": it holds the feet position and yaw.
// Camera and controllers are children so they move with the body.
const player = new THREE.Group();
player.position.copy(SPAWN);
player.add(camera);
scene.add(player);

scene.add(new THREE.HemisphereLight(0xffffff, 0x4a6b3a, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(30, 60, 20);
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(300, 300),
  new THREE.MeshLambertMaterial({ color: 0x4f9d4f })
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

// ---------- Map ----------
const colliders = []; // axis-aligned boxes: { min: Vector3, max: Vector3 }

// Deterministic random so the forest is the same every load.
let seed = 1337;
function rand() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}

function addBlock(x, y, z, w, h, d, color) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({ color })
  );
  mesh.position.set(x, y + h / 2, z);
  scene.add(mesh);
  colliders.push({
    min: new THREE.Vector3(x - w / 2, y, z - d / 2),
    max: new THREE.Vector3(x + w / 2, y + h, z + d / 2),
  });
}

function addTree(x, z) {
  const trunkH = 3 + rand() * 1.5;
  addBlock(x, 0, z, 0.6, trunkH, 0.6, 0x7a5230);
  const crown = new THREE.Mesh(
    new THREE.ConeGeometry(1.6 + rand() * 0.6, 3 + rand() * 1.5, 6),
    new THREE.MeshLambertMaterial({ color: 0x2e7d32, flatShading: true })
  );
  crown.position.set(x, trunkH + 1.5, z);
  scene.add(crown);
}

// Forest
for (let i = 0; i < 140; i++) {
  const x = (rand() - 0.5) * 160;
  const z = (rand() - 0.5) * 160;
  if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 8) continue;
  addTree(x, z);
}

// Climbable rock blocks
const rockColors = [0xb0b0b0, 0x8d6e63, 0xd7ccc8];
for (let i = 0; i < 40; i++) {
  const x = (rand() - 0.5) * 80;
  const z = (rand() - 0.5) * 80;
  if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 8) continue;
  const w = 1.5 + rand() * 2;
  const d = 1.5 + rand() * 2;
  const h = 0.5 + rand() * 2.5;
  addBlock(x, 0, z, w, h, d, rockColors[i % rockColors.length]);
}

// Staircase of ascending blocks
for (let i = 0; i < 5; i++) {
  addBlock(6, 0, -4 - i * 2, 2, 0.5 * (i + 1), 2, 0xc9a66b);
}

// Tower to climb
for (let i = 0; i < 4; i++) {
  addBlock(-15, 0, -15, 3, 1.2 * (i + 1), 3, 0x9e9e9e);
}

// ---------- Hands / controllers ----------
const hands = [];
for (let i = 0; i < 2; i++) {
  const controller = renderer.xr.getController(i);
  player.add(controller);
  controller.add(new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 12, 10),
    new THREE.MeshLambertMaterial({ color: 0xffb37a })
  ));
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
      // Release: push the body opposite to the hand's motion (Gorilla Tag style).
      velocity.addScaledVector(hand.vel, -1);
      if (velocity.length() > MAX_RELEASE_SPEED) velocity.setLength(MAX_RELEASE_SPEED);
      if (velocity.y > 0) grounded = false;
    }
    hand.anchored = false;
  });
  hands.push(hand);
}

// ---------- Physics helpers ----------
const velocity = new THREE.Vector3();
let grounded = false;
const lastBodyMove = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const tmpFwd = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpWalk = new THREE.Vector3();

// A hand counts as touching if near the ground or any block.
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

// Height of the highest surface under the feet that we can step onto.
function surfaceHeight(p) {
  let h = 0;
  for (const b of colliders) {
    if (p.x < b.min.x - R || p.x > b.max.x + R || p.z < b.min.z - R || p.z > b.max.z + R) continue;
    if (b.max.y <= p.y + 0.5 && b.max.y > h) h = b.max.y;
  }
  return h;
}

// Push the body out of blocks it overlaps horizontally (low blocks are stepped onto).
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
      // Centre is inside the footprint: push out through the nearest face.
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
window.addEventListener('keydown', (e) => { keys[e.code] = true; });
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

let pitch = 0;
renderer.domElement.addEventListener('click', () => {
  if (!renderer.xr.isPresenting) renderer.domElement.requestPointerLock();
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

// Desired horizontal walk direction from keyboard and left thumbstick (headset-relative).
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

// ---------- Update ----------
function update(dt) {
  const start = player.position.clone();
  const bodyMove = new THREE.Vector3();

  // Arm swinging: hands that are gripping and touching a surface pull the body.
  for (const hand of hands) {
    hand.obj.getWorldPosition(tmpP);
    if (!hand.hasPrev) {
      hand.prev.copy(tmpP);
      hand.hasPrev = true;
    }
    // Physical hand motion = world motion minus the motion the body itself caused.
    const phys = tmpP.clone().sub(hand.prev).sub(lastBodyMove);
    hand.prev.copy(tmpP);
    hand.vel.copy(phys).divideScalar(Math.max(dt, 1e-3));
    hand.anchored = hand.grabbing && touching(tmpP);
    if (hand.anchored) bodyMove.sub(phys);
  }

  // Walking
  bodyMove.add(getMoveDir(tmpWalk).multiplyScalar(WALK_SPEED * dt));

  // Jump (desktop Space)
  if (keys.Space && grounded) {
    velocity.y = JUMP_SPEED;
    grounded = false;
  }

  // Gravity and integration
  velocity.y += GRAVITY * dt;
  player.position.addScaledVector(velocity, dt);
  player.position.add(bodyMove);

  // Collisions
  resolveHorizontal(player.position);
  const groundH = surfaceHeight(player.position);
  if (player.position.y <= groundH) {
    player.position.y = groundH;
    if (velocity.y < 0) velocity.y = 0;
    grounded = true;
  } else {
    grounded = false;
  }

  // Fell off the map
  if (player.position.y < -30) {
    player.position.copy(SPAWN);
    velocity.set(0, 0, 0);
  }

  lastBodyMove.subVectors(player.position, start);
}

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  update(dt);
  renderer.render(scene, camera);
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
