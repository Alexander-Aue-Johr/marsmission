import {
  DirectionalLight, Group, HemisphereLight, MathUtils, Skeleton
} from '../vendor/three.module.min.mjs';
import { createPonyControls, jumpHeight } from './pony-controls.mjs';

const { smoothstep, clamp } = MathUtils;
const tau = Math.PI * 2;
const strideMetres = 0.84;
const boundMetres = 1;
const crew = [
  { file: 'twilight', name: 'Twilight Sparkle', scale: 0.029 },
  { file: 'fluttershy', name: 'Fluttershy', scale: 0.028 },
  { file: 'pinkie', name: 'Pinkie Pie', scale: 0.027 }
];

// The exported rigs have parallel rest axes. Solve in the vertical/forward
// plane, treating the hock as the rear knee and the fetlock as the front hoof.
function leg(bones, side, front, scale) {
  const upper = bones[side + (front ? 'Shoulder' : 'Thigh')];
  const lower = bones[side + (front ? 'Forearm' : 'Leg2')];
  const hoof = bones[side + (front ? 'Ball' : 'Foot')];
  const first = lower.position.clone();
  const second = hoof.position.clone();
  if (front) second.add(hoof.parent.position);
  else first.add(lower.parent.position);

  const a = Math.hypot(first.y, first.z);
  const b = Math.hypot(second.y, second.z);
  const firstAngle = Math.atan2(first.z, first.y);
  const secondAngle = Math.atan2(second.z, second.y);
  const phaseOffset = (side === 'Left') === front ? 0 : 0.5;
  const stride = strideMetres / scale;

  return (cycle, weight, bodyLift, tuck, boundTravel) => {
    const phase = MathUtils.euclideanModulo(cycle + phaseOffset, 1);
    // Opposite pairs travel backwards at ground speed while planted.
    const swing = Math.max(0, 2 * phase - 1);
    const lift = Math.sin(Math.PI * swing) ** 2 * weight;
    const travel = 0.25 - phase + smoothstep(swing, 0, 1);
    const y = first.y + second.y - bodyLift + 3.8 * lift + tuck * (front ? 5 : 3.5);
    const z = first.z + second.z + boundTravel + weight * (stride * travel + (front ? 2 : 3.6))
      - tuck * (front ? 1.8 : 7);
    const distance = Math.min(Math.hypot(y, z), a + b);
    const direction = Math.atan2(z, y);
    const bend = Math.acos(clamp((distance ** 2 - a ** 2 - b ** 2) / (2 * a * b), -1, 1));
    const pitch = direction + Math.atan2(b * Math.sin(bend), a + b * Math.cos(bend));
    upper.rotation.x = pitch - firstAngle;
    lower.rotation.x = firstAngle - secondAngle - bend;
    hoof.rotation.x = secondAngle - pitch + bend + 0.26 * lift + 0.6 * tuck;
  };
}

function wing(model, bones, side) {
  const open = model.getObjectByName(side.toLowerCase() + '_wing');
  const folded = model.getObjectByName(side.toLowerCase() + '_wing_folded');
  const root = bones[side + 'WingOpen'];
  const feathers = root.children[0];
  const direction = side === 'Left' ? -1 : 1;

  return (spread, flight, stroke, breath) => {
    open.visible = spread > 0;
    folded.visible = !open.visible;
    if (!open.visible) return;
    const glide = 0.14 + 0.052 * breath;
    const flap = 0.82 + 0.68 * Math.sin(stroke);
    root.rotation.z = direction * (MathUtils.lerp(glide, flap, flight) + 0.75 * (1 - spread));
    root.scale.setScalar(0.32 + 0.68 * spread);
    feathers.rotation.z = -direction * flight * 0.32 * Math.cos(stroke);
  };
}

function createPony(model, index) {
  const { name, scale } = crew[index];
  model.rotation.x = Math.PI / 2;
  model.scale.setScalar(scale);
  model.position.z = 0.012;

  const bones = {};
  const eyelids = [];
  model.traverse(part => {
    if (part.isBone) bones[part.name] = part;
    if (part.morphTargetDictionary?.blink !== undefined) eyelids.push(part);
    if (!part.isMesh) return;
    // Keep the original pastel colours legible on the unlit side of the hall.
    part.material.emissiveMap = part.material.map;
    part.material.emissive.setScalar(0.27);
    part.frustumCulled = false;
    if (part.material.name === 'BluePip') {
      part.material.emissive.setHex(0x10868d);
    }
  });

  const legs = ['Left', 'Right'].flatMap(side => [
    leg(bones, side, true, scale), leg(bones, side, false, scale)
  ]);
  const hip = bones.Pelvis;
  const rest = hip.position.clone();
  const head = bones.Head;
  const canFly = Boolean(bones.LeftWingOpen);
  const wings = canFly ? ['Left', 'Right'].map(side => wing(model, bones, side)) : [];
  const blinkInterval = 4.2 + index * 0.59;

  function pose(seconds, metres, weight, { height = 0, gaze } = {}) {
    const cycle = metres / strideMetres;
    const beat = cycle * tau;
    const breath = Math.sin(2.6 * seconds + index);
    const air = smoothstep(height, 0, canFly ? 0.55 : jumpHeight);
    const walk = weight * (1 - air);
    // Pinkie bounds on all four hooves. Only the larger, deliberate jumps
    // move the camera and affect the player's height in the world.
    const boundPhase = tau * metres / boundMetres;
    const bounce = canFly ? 0 : walk * Math.sin(boundPhase / 2) ** 2;
    const boundTravel = canFly ? 0 : -walk * Math.sin(boundPhase) * boundMetres / (tau * scale);
    const tuck = air + 0.62 * bounce;
    const lift = walk * (-0.75 + 0.47 * Math.cos(beat * 2)) + 0.09 * breath;
    hip.position.y = rest.y + lift + 0.23 * bounce / scale;
    hip.position.x = rest.x + 0.28 * walk * Math.sin(beat);
    hip.rotation.x = canFly ? air * (0.18 * weight - 0.09) : -0.18 * tuck;
    for (const step of legs) step(cycle, canFly ? walk : 0, lift, tuck, boundTravel);

    const look = gaze ?? (index === 0 ? -0.38 * (1 - weight) : -0.055);
    head.rotation.set(
      look + 0.035 * breath + 0.045 * walk * Math.sin(beat * 2) - hip.rotation.x * 0.6,
      0.058 * Math.sin(1.09 * seconds),
      0.029 * Math.sin(1.7 * seconds),
      'YXZ'
    );
    bones.Tail1.rotation.y = 0.105 * Math.sin(seconds * 1.75) + 0.12 * weight * Math.sin(beat);
    bones.Tail2.rotation.x = 0.03 * breath + 0.045 * walk * Math.cos(beat) + 0.32 * tuck;
    bones.HairBack1.rotation.x = 0.018 * breath + 0.038 * weight * Math.sin(beat);
    bones.LeftEar.rotation.z = 0.08 * Math.sin(seconds * 1.56);
    bones.RightEar.rotation.z = -0.07 * Math.sin(seconds * 1.42);

    if (canFly) {
      const resting = index === 0 ? 1 - smoothstep(weight, 0.025, 0.36) : 0;
      const spread = Math.max(resting, smoothstep(height, 0, 0.24));
      const stroke = seconds * tau * (index === 0 ? 2.15 : 2.55);
      for (const flap of wings) flap(spread, air, stroke, breath);
    }
    const blink = Math.abs((seconds + 1.3 * index) % blinkInterval - 2.8);
    for (const lid of eyelids) {
      lid.morphTargetInfluences[lid.morphTargetDictionary.blink] = 1 - smoothstep(blink, 0.02, 0.115);
    }
  }

  return { index, name, model, head, pose, canFly };
}

function createActor(pony) {
  const actor = new Group();
  const slot = {
    actor, isPony: true,
    equip(next) {
      actor.name = next.name;
      actor.add(next.model);
      slot.pony = next;
      slot.pose = next.pose;
      slot.head = next.head;
    }
  };
  slot.equip(pony);
  return slot;
}

// The finale renders close-ups in a second scene with Y up. Clone the bones
// as well as the meshes so a close-up cannot move the player in the clock hall.
function portrait(scene, original) {
  const copy = original.model.clone();
  const joints = new Map();
  copy.traverse(node => { if (node.isBone) joints.set(node.name, node); });
  copy.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const { bones, boneInverses } = mesh.skeleton;
    mesh.bind(new Skeleton(bones.map(bone => joints.get(bone.name)), boneInverses), mesh.bindMatrix);
  });
  const pony = createPony(copy, original.index);
  copy.rotation.set(0, 0, 0);
  copy.position.set(0, 0.36 + 40 * (crew[0].scale - crew[original.index].scale), -0.4);
  scene.add(copy);
  return (seconds, pitch, yaw) => {
    pony.pose(seconds, 0, 0, { gaze: -0.08 + 0.55 * pitch });
    pony.head.rotation.y += 0.65 * yaw;
  };
}

// Blend into the existing camera track after the walk onto the platform.
function frameApproach(camera, target, seconds) {
  const closeUp = smoothstep(seconds, 1016, 1020) * (1 - smoothstep(seconds, 1025, 1028.5));
  camera.position.y += 0.72 * closeUp;
  target.z = MathUtils.lerp(target.z, 1.19, closeUp);
}

function framePortrait(camera, seconds) {
  // Keep the overhead water shot and the roll into the wide shot.
  if (seconds < 1125.93) {
    camera.position.set(0, 1.25, 2.21);
    camera.lookAt(0, 1.52 + 0.05 * smoothstep(seconds, 1122.4, 1125.7), 0);
  } else if (seconds >= 1129.85 && seconds < 1133.39) {
    camera.position.set(-0.15, 1.46, 2.26);
    camera.lookAt(0, 1.58, 0);
    camera.rotateZ(-0.1);
  } else if (seconds >= 1133.39 && seconds < 1157.6) {
    camera.translateZ(0.78);
  } else if (seconds >= 1157.6) {
    camera.position.z += 2.16;
    camera.lookAt(0, 1.59 + 0.035 * smoothstep(seconds, 1175.36, 1176.82), 0);
  }
}

export async function loadPonyCrew(loader, scene) {
  const ponies = await Promise.all(crew.map(async ({ file }, index) => {
    const url = new URL('./crew/' + file + '.glb?v=2', import.meta.url);
    const gltf = await loader.loadAsync(url.href);
    return createPony(gltf.scene, index);
  }));
  const actors = ponies.map(createActor);
  const [player, left, right] = actors;
  const controls = createPonyControls(actors);
  const sun = new DirectionalLight(0xfff0de, 2.2);
  sun.position.set(-8, 5, 9);
  scene.add(...actors.map(pony => pony.actor), sun, new HemisphereLight(0xfff9f1, 0x4a4852, 1.3));

  function finale(seconds, centre, path) {
    left.actor.visible = right.actor.visible = false;
    player.actor.visible = seconds < 1056.9;
    player.actor.position.copy(centre).setZ(path.z);
    player.actor.position.y += path.y;
    player.actor.rotation.set(0, 0, Math.PI);
    const walking = smoothstep(seconds, 1016.7, 1017.2) * (1 - smoothstep(seconds, 1020.3, 1020.8))
      + smoothstep(seconds, 1029.7, 1030.2) * (1 - smoothstep(seconds, 1031.9, 1032.3));
    const gaze = -0.13 + 0.29 * walking - 0.36 * smoothstep(seconds, 1024.5, 1026.8);
    player.pose(seconds, path.y + 2.77, walking, { gaze });
    return player.actor.position;
  }

  function createPortrait(scene) {
    // The film is prepared before the player picks a pony.
    const subjectRoot = new Group();
    scene.add(subjectRoot);
    let subject;
    let animate;
    return (...args) => {
      if (subject !== player.pony) {
        subject = player.pony;
        subjectRoot.clear();
        animate = portrait(subjectRoot, subject);
      }
      animate(...args);
    };
  }

  return { actors, controls, finale, frameApproach, framePortrait, portrait: createPortrait };
}
