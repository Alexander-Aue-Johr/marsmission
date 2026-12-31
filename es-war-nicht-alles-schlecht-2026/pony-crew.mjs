import {
  DirectionalLight, Group, HemisphereLight, MathUtils, Skeleton
} from '../vendor/three.module.min.mjs';

const { smoothstep, clamp } = MathUtils;
const tau = Math.PI * 2;
const strideMetres = 0.84;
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

  return (cycle, weight, bodyLift) => {
    const phase = MathUtils.euclideanModulo(cycle + phaseOffset, 1);
    // Opposite pairs travel backwards at ground speed while planted.
    const swing = Math.max(0, 2 * phase - 1);
    const lift = Math.sin(Math.PI * swing) ** 2 * weight;
    const travel = 0.25 - phase + smoothstep(swing, 0, 1);
    const y = first.y + second.y - bodyLift + 3.8 * lift;
    const z = first.z + second.z + weight * (stride * travel + (front ? 2 : 3.6));
    const distance = Math.min(Math.hypot(y, z), a + b);
    const direction = Math.atan2(z, y);
    const bend = Math.acos(clamp((distance ** 2 - a ** 2 - b ** 2) / (2 * a * b), -1, 1));
    const pitch = direction + Math.atan2(b * Math.sin(bend), a + b * Math.cos(bend));
    upper.rotation.x = pitch - firstAngle;
    lower.rotation.x = firstAngle - secondAngle - bend;
    hoof.rotation.x = secondAngle - pitch + bend + 0.26 * lift;
  };
}

function createPony(model, index) {
  const { name, scale } = crew[index];
  const actor = new Group();
  actor.name = name;
  actor.add(model);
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
  const wings = [bones.LeftWingOpen, bones.RightWingOpen];
  const blinkInterval = 4.2 + index * 0.59;

  function pose(seconds, metres, weight, gaze = index === 0 ? -0.38 * (1 - weight) : -0.055) {
    const cycle = metres / strideMetres;
    const beat = cycle * tau;
    const breath = Math.sin(2.6 * seconds + index);
    const lift = weight * (-0.75 + 0.47 * Math.cos(beat * 2)) + 0.09 * breath;
    hip.position.y = rest.y + lift;
    hip.position.x = rest.x + 0.28 * weight * Math.sin(beat);
    for (const step of legs) step(cycle, weight, lift);

    head.rotation.set(
      gaze + 0.035 * breath + 0.045 * weight * Math.sin(beat * 2),
      0.058 * Math.sin(1.09 * seconds),
      0.029 * Math.sin(1.7 * seconds),
      'YXZ'
    );
    bones.Tail1.rotation.y = 0.105 * Math.sin(seconds * 1.75) + 0.12 * weight * Math.sin(beat);
    bones.Tail2.rotation.x = 0.03 * breath + 0.045 * weight * Math.cos(beat);
    bones.HairBack1.rotation.x = 0.018 * breath + 0.038 * weight * Math.sin(beat);
    bones.LeftEar.rotation.z = 0.08 * Math.sin(seconds * 1.56);
    bones.RightEar.rotation.z = -0.07 * Math.sin(seconds * 1.42);

    if (wings[0]) {
      const spread = 0.14 + 0.052 * breath + weight * (0.15 + 0.095 * Math.sin(beat));
      wings[0].rotation.z = -spread;
      wings[1].rotation.z = spread;
    }
    const blink = Math.abs((seconds + 1.3 * index) % blinkInterval - 2.8);
    for (const lid of eyelids) {
      lid.morphTargetInfluences[lid.morphTargetDictionary.blink] = 1 - smoothstep(blink, 0.02, 0.115);
    }
  }

  return { isPony: true, actor, head, pose, model };
}

// The finale renders close-ups in a second scene with Y up. Clone the bones
// as well as the meshes so a close-up cannot move the player in the clock hall.
function portrait(scene, original) {
  const copy = original.clone();
  const joints = new Map();
  copy.traverse(node => { if (node.isBone) joints.set(node.name, node); });
  copy.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const { bones, boneInverses } = mesh.skeleton;
    mesh.bind(new Skeleton(bones.map(bone => joints.get(bone.name)), boneInverses), mesh.bindMatrix);
  });
  const pony = createPony(copy, 0);
  copy.rotation.set(0, 0, 0);
  copy.position.set(0, 0.36, -0.4);
  scene.add(copy);
  return (seconds, pitch, yaw) => {
    pony.pose(seconds, 0, 0, -0.08 + 0.55 * pitch);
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
  const actors = await Promise.all(crew.map(async ({ file }, index) => {
    const url = new URL('./crew/' + file + '.glb', import.meta.url);
    const gltf = await loader.loadAsync(url.href);
    return createPony(gltf.scene, index);
  }));
  const [twilight, fluttershy, pinkie] = actors;
  const sun = new DirectionalLight(0xfff0de, 2.2);
  sun.position.set(-8, 5, 9);
  scene.add(...actors.map(pony => pony.actor), sun, new HemisphereLight(0xfff9f1, 0x4a4852, 1.3));

  function finale(seconds, centre, path) {
    fluttershy.actor.visible = pinkie.actor.visible = false;
    twilight.actor.visible = seconds < 1056.9;
    twilight.actor.position.copy(centre).setZ(path.z);
    twilight.actor.position.y += path.y;
    twilight.actor.rotation.set(0, 0, Math.PI);
    const walking = smoothstep(seconds, 1016.7, 1017.2) * (1 - smoothstep(seconds, 1020.3, 1020.8))
      + smoothstep(seconds, 1029.7, 1030.2) * (1 - smoothstep(seconds, 1031.9, 1032.3));
    const gaze = -0.13 + 0.29 * walking - 0.36 * smoothstep(seconds, 1024.5, 1026.8);
    twilight.pose(seconds, path.y + 2.77, walking, gaze);
    return twilight.actor.position;
  }

  return { actors, finale, frameApproach, framePortrait, portrait: scene => portrait(scene, twilight.model) };
}
