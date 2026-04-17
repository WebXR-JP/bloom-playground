import * as THREE from 'three';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

// ─── Renderer ────────────────────────────────────────────────────────────────
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  // setEffects() には HalfFloatType が必須
  outputBufferType: THREE.HalfFloatType,
});
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.xr.enabled = true;
document.body.appendChild(renderer.domElement);
document.body.appendChild(VRButton.createButton(renderer));

// ─── Bloom (renderer.setEffects) ─────────────────────────────────────────────
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  1.5,   // strength
  0.4,   // radius
  0.1    // threshold
);
renderer.setEffects([bloomPass]);

// ─── Scene ───────────────────────────────────────────────────────────────────
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.set(0, 1.6, 0);

// ─── Player Rig（VR視点移動用）────────────────────────────────────────────────
// camera と controller をまとめて移動するための親 Group
const playerRig = new THREE.Group();
playerRig.position.set(0, 0, 3);
scene.add(playerRig);
playerRig.add(camera);

const controller0 = renderer.xr.getController(0);
const controller1 = renderer.xr.getController(1);
playerRig.add(controller0);
playerRig.add(controller1);

// ─── Lights ──────────────────────────────────────────────────────────────────
const ambientLight = new THREE.AmbientLight(0xffffff, 0.1);
scene.add(ambientLight);

// ─── Objects ─────────────────────────────────────────────────────────────────
// 発光する球（Bloomの中心）
const glowSphere = new THREE.Mesh(
  new THREE.SphereGeometry(0.3, 32, 32),
  new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: new THREE.Color(1.0, 1.0, 1.0),
    emissiveIntensity: 1.0,
  })
);
glowSphere.position.set(0, 1.6, -1.5);
scene.add(glowSphere);

// 発光する小さいオービット球群
const orbitColors = [0xff2200, 0x00aaff, 0x22ff44, 0xffcc00, 0xee00ff];
const orbitSpheres = orbitColors.map((color) => {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 16, 16),
    new THREE.MeshStandardMaterial({
      color,
      emissive: new THREE.Color(color).multiplyScalar(2.0),
      emissiveIntensity: 4.0,
    })
  );
  scene.add(mesh);
  return mesh;
});

// 床
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(10, 10),
  new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 })
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

// グリッドラインで床に奥行き感
const grid = new THREE.GridHelper(10, 20, 0x333333, 0x222222);
scene.add(grid);

// UI パネル（Bloom 強度表示）
const canvas2d = document.createElement('canvas');
canvas2d.width = 512;
canvas2d.height = 128;
const ctx = canvas2d.getContext('2d');

function updateLabel() {
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.roundRect(0, 0, 512, 128, 12);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 24px monospace';
  ctx.fillText(`Bloom strength : ${bloomPass.strength.toFixed(2)}`, 20, 44);
  ctx.fillText(`Bloom radius   : ${bloomPass.radius.toFixed(2)}`, 20, 78);
  ctx.fillText(`Bloom threshold: ${bloomPass.threshold.toFixed(2)}`, 20, 112);
  labelTexture.needsUpdate = true;
}

const labelTexture = new THREE.CanvasTexture(canvas2d);
updateLabel();

const labelMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(1.2, 0.3),
  new THREE.MeshBasicMaterial({ map: labelTexture, transparent: true })
);
labelMesh.position.set(0, 2.5, -1.5);
scene.add(labelMesh);

// ─── Locomotion state ─────────────────────────────────────────────────────────
const MOVE_SPEED = 0.05;
const SNAP_ANGLE = Math.PI / 6; // 30度
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _headBefore = new THREE.Vector3();
const _headAfter = new THREE.Vector3();
let snapCooldown = false;

// ─── Animation ───────────────────────────────────────────────────────────────
const clock = new THREE.Clock();

renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();

  // 中央球の脈動
  const pulse = 1.0 + Math.sin(t * 2) * 0.4;
  glowSphere.material.emissiveIntensity = pulse;

  // オービット球の回転
  orbitSpheres.forEach((mesh, i) => {
    const angle = t * 0.8 + (i / orbitSpheres.length) * Math.PI * 2;
    const radius = 1.3;
    mesh.position.set(
      Math.cos(angle) * radius,
      1.6 + Math.sin(angle * 1.3) * 0.3,
      -1.5 + Math.sin(angle) * radius
    );
  });

  // Bloom強度も微妙に変動させてデバッグしやすく
  bloomPass.strength = 0.8 + Math.sin(t * 0.5) * 0.2;
  updateLabel();

  // ─── VR Locomotion ─────────────────────────────────────────────────────────
  const xrSession = renderer.xr.getSession();
  if (xrSession) {
    for (const source of xrSession.inputSources) {
      if (!source.gamepad) continue;
      const axes = source.gamepad.axes;
      const ax = axes[2] ?? 0; // 左右
      const ay = axes[3] ?? 0; // 前後

      if (source.handedness === 'left') {
        // 左スティック: 頭の向き基準でスムーズ移動
        if (Math.abs(ax) > 0.15 || Math.abs(ay) > 0.15) {
          camera.getWorldDirection(_fwd);
          _fwd.y = 0;
          _fwd.normalize();
          _right.crossVectors(_fwd, _up);

          playerRig.position.addScaledVector(_fwd, -ay * MOVE_SPEED);
          playerRig.position.addScaledVector(_right, ax * MOVE_SPEED);
        }
      } else if (source.handedness === 'right') {
        // 右スティック: 頭の位置を軸にスナップターン（30°）
        if (Math.abs(ax) > 0.7 && !snapCooldown) {
          camera.getWorldPosition(_headBefore);

          playerRig.rotation.y += -Math.sign(ax) * SNAP_ANGLE;
          playerRig.updateMatrixWorld();

          camera.getWorldPosition(_headAfter);
          // 頭が動いた分だけ Rig をずらして頭の位置を固定
          playerRig.position.add(_headBefore.sub(_headAfter));

          snapCooldown = true;
        } else if (Math.abs(ax) < 0.3) {
          snapCooldown = false;
        }
      }
    }
  }

  renderer.render(scene, camera);
});

// ─── Resize ──────────────────────────────────────────────────────────────────
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.setSize(window.innerWidth, window.innerHeight);
});
