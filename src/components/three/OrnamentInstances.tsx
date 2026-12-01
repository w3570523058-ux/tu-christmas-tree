import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { DualPositionData, TreeMode } from '../../types/tree';
import {
  TREE_BASE_Y,
  TREE_CENTER_Y,
  TREE_HEIGHT,
  mulberry32,
  sampleSpiralGalaxyPosition,
  sampleSpiralGarlandPosition,
  sampleTreeConePosition,
} from '../../utils/treeMath';

interface OrnamentInstancesProps {
  mode: TreeMode;
  textActive?: boolean;
  hasFocusedPhoto?: boolean;
}

const GIFT_COUNT = 58;
const BAUBLE_COUNT = 110;
const BELL_COUNT = 34;
const FINIAL_COUNT = 54;
const LIGHT_COUNT = 400;
const FIREWORK_COUNT = 160;

// Reusable module-scope math objects (zero GC in useFrame)
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _targetQuat = new THREE.Quaternion();
const _chaosQuat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _ribbonMat4 = new THREE.Matrix4();
const _ribbonScale = new THREE.Vector3();

const GIFT_PALETTE = [
  '#dc2626', // Glowing Holiday Red
  '#b91c1c', // Crimson Velvet
  '#065f46', // Deep Imperial Emerald
  '#d4af37', // Burnished Gold
  '#991b1b', // Ruby Satin
  '#f3e5ab', // Champagne Silk
];

const BAUBLE_PALETTE = [
  '#f0c85a', // High-Gloss Gold
  '#dc2626', // Ruby Red
  '#d946ef', // Royal Magenta Berry
  '#059669', // Emerald Lacquer
  '#2563eb', // Sapphire Jewel
  '#f8fafc', // Champagne Pearl
  '#e09f7d', // Rose Gold
];

const FINIAL_PALETTE = [
  '#e11d48', // Crimson Rose
  '#c026d3', // Imperial Magenta
  '#eab308', // Burnished Gold
  '#0ea5e9', // Royal Sapphire
  '#10b981', // Emerald Drop
];

function createStarShape(outerR = 0.96, innerR = 0.39, points = 5): THREE.Shape {
  const shape = new THREE.Shape();
  const step = Math.PI / points;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = i * step + Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function createBellGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.42),
    new THREE.Vector2(0.11, 0.4),
    new THREE.Vector2(0.16, 0.32),
    new THREE.Vector2(0.2, 0.14),
    new THREE.Vector2(0.28, -0.14),
    new THREE.Vector2(0.38, -0.32),
    new THREE.Vector2(0.41, -0.38),
    new THREE.Vector2(0.34, -0.4),
    new THREE.Vector2(0.0, -0.32),
  ];
  return new THREE.LatheGeometry(pts, 14);
}

function createFinialGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.56),
    new THREE.Vector2(0.06, 0.44),
    new THREE.Vector2(0.24, 0.22),
    new THREE.Vector2(0.3, 0.04),
    new THREE.Vector2(0.22, -0.2),
    new THREE.Vector2(0.08, -0.46),
    new THREE.Vector2(0.0, -0.62),
  ];
  return new THREE.LatheGeometry(pts, 12);
}

const SUNBURST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    float scaleFactor = length(vec3(modelViewMatrix[0][0], modelViewMatrix[0][1], modelViewMatrix[0][2]));
    vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mvCenter.xy += position.xy * scaleFactor;
    gl_Position = projectionMatrix * mvCenter;
  }
`;

const SUNBURST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;

    float angle = atan(p.y, p.x);

    // Multi-frequency volumetric sunburst rays rotating gently
    float ray1 = pow(max(0.0, cos(angle * 8.0 + uTime * 0.22)), 6.0);
    float ray2 = pow(max(0.0, cos(angle * 16.0 - uTime * 0.15)), 10.0);
    float spikeCross = exp(-abs(p.x) * 14.0) * exp(-abs(p.y) * 1.4)
                     + exp(-abs(p.y) * 14.0) * exp(-abs(p.x) * 1.4);

    float coreGlow = exp(-r * 3.8);
    float outerHalo = pow(max(0.0, 1.0 - r), 2.4);
    float rays = (ray1 * 0.55 + ray2 * 0.45) * pow(max(0.0, 1.0 - r), 1.35);

    vec3 warmGold = vec3(0.95, 0.62, 0.14);
    vec3 whiteCore = vec3(1.25, 1.05, 0.65);

    vec3 col = warmGold * (rays + outerHalo * 0.45) + whiteCore * (coreGlow * 0.72 + spikeCross * 0.45);
    float alpha = clamp((coreGlow * 0.8 + rays * 0.75 + spikeCross * 0.55 + outerHalo * 0.25), 0.0, 1.0) * uIntensity;

    gl_FragColor = vec4(col * uIntensity, alpha);
  }
`;

export const OrnamentInstances = memo(function OrnamentInstances({
  mode,
  textActive = false,
  hasFocusedPhoto = false,
}: OrnamentInstancesProps) {
  const giftMeshRef = useRef<THREE.InstancedMesh>(null);
  const ribbonMeshRef = useRef<THREE.InstancedMesh>(null);
  const baubleMeshRef = useRef<THREE.InstancedMesh>(null);
  const bellMeshRef = useRef<THREE.InstancedMesh>(null);
  const finialMeshRef = useRef<THREE.InstancedMesh>(null);
  const lightMeshRef = useRef<THREE.InstancedMesh>(null);
  const topperGroupRef = useRef<THREE.Group>(null);
  const topperLightRef = useRef<THREE.PointLight>(null);
  const sunburstMeshRef = useRef<THREE.Mesh>(null);
  const fireworkPointsRef = useRef<THREE.Points>(null);

  const initialP = mode === 'CHAOS' ? 1 : 0;
  const heavyProgress = useRef(initialP);
  const lightProgress = useRef(initialP);
  const ultraLightProgress = useRef(initialP);
  const topperProgress = useRef(initialP);
  const wasFormedRef = useRef(mode === 'FORMED');
  const burstClockRef = useRef(-1);
  const focusFadeRef = useRef(hasFocusedPhoto ? 1 : 0);
  const textFadeRef = useRef(textActive ? 1 : 0);

  const { gifts, baubles, bells, finials, lights, topperDual } = useMemo(() => {
    const rand = mulberry32(9912026);

    // 1. Gift Boxes (halved count, smaller size, placed cleanly on boughs—not piled at the base)
    const giftItems: DualPositionData[] = Array.from({ length: GIFT_COUNT }, () => {
      const sampled = sampleTreeConePosition(rand, 'outer-rim', 0.84);
      const h = 0.14 + sampled.heightRatio * 0.78;
      sampled.position.y = TREE_BASE_Y + h * TREE_HEIGHT;
      const coneScale = Math.pow(1 - h, 0.92) * 4.55;
      const ang = sampled.angle;
      sampled.position.x = Math.cos(ang) * coneScale * (0.94 + rand() * 0.1);
      sampled.position.z = Math.sin(ang) * coneScale * (0.94 + rand() * 0.1);
      const s = 0.16 + rand() * 0.13;

      return {
        targetPos: sampled.position,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(
          (rand() - 0.5) * 0.22,
          rand() * Math.PI * 2,
          (rand() - 0.5) * 0.22
        ),
        chaosRot: new THREE.Euler(rand() * Math.PI * 2, rand() * Math.PI * 2, rand() * Math.PI * 2),
        scale: new THREE.Vector3(
          s * (0.9 + rand() * 0.25),
          s * (0.85 + rand() * 0.3),
          s * (0.9 + rand() * 0.25)
        ),
        color: new THREE.Color(GIFT_PALETTE[Math.floor(rand() * GIFT_PALETTE.length)]),
        weight: 0.42 + rand() * 0.16,
        phase: rand() * Math.PI * 2,
      };
    });

    // 2. Delicate Jewel Baubles (halved count and halved radius so particles dominate)
    const baubleItems: DualPositionData[] = Array.from({ length: BAUBLE_COUNT }, () => {
      const { position: targetPos } = sampleTreeConePosition(rand, 'outer-rim', 0.86);
      const s = 0.075 + rand() * 0.095;
      return {
        targetPos,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(0, rand() * Math.PI * 2, 0),
        chaosRot: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, 0),
        scale: new THREE.Vector3(s, s, s),
        color: new THREE.Color(BAUBLE_PALETTE[Math.floor(rand() * BAUBLE_PALETTE.length)]),
        weight: 0.78 + rand() * 0.25,
        phase: rand() * Math.PI * 2,
      };
    });

    // 3. Sculpted Golden Bells (capped below spire)
    const bellItems: DualPositionData[] = Array.from({ length: BELL_COUNT }, () => {
      const sampled = sampleTreeConePosition(rand, 'outer-rim', 0.82);
      const s = 0.36 + rand() * 0.18;
      return {
        targetPos: sampled.position,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(
          (rand() - 0.5) * 0.18,
          rand() * Math.PI * 2,
          (rand() - 0.5) * 0.22
        ),
        chaosRot: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI),
        scale: new THREE.Vector3(s, s, s),
        color: new THREE.Color(rand() > 0.25 ? '#f5cf60' : '#d4af37'),
        weight: 0.65 + rand() * 0.2,
        phase: rand() * Math.PI * 2,
      };
    });

    // 4. Sculpted Teardrop Finial Drops (capped below spire)
    const finialItems: DualPositionData[] = Array.from({ length: FINIAL_COUNT }, () => {
      const sampled = sampleTreeConePosition(rand, 'outer-rim', 0.84);
      const s = 0.38 + rand() * 0.2;
      return {
        targetPos: sampled.position,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(0, rand() * Math.PI * 2, (rand() - 0.5) * 0.12),
        chaosRot: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, 0),
        scale: new THREE.Vector3(s, s, s),
        color: new THREE.Color(FINIAL_PALETTE[Math.floor(rand() * FINIAL_PALETTE.length)]),
        weight: 0.82 + rand() * 0.22,
        phase: rand() * Math.PI * 2,
      };
    });

    // 5. Ultra-Light Multicolor HDR Fairy Lights (capped at 0.88)
    const lightItems: DualPositionData[] = Array.from({ length: LIGHT_COUNT }, (_, i) => {
      const strand = i % 2;
      const idxInStrand = Math.floor(i / 2);
      const halfTotal = LIGHT_COUNT / 2;
      const { position: targetPos } = sampleSpiralGarlandPosition(
        idxInStrand,
        halfTotal,
        7.8,
        0.18 + strand * 0.14,
        0.12,
        rand,
        0.88
      );
      if (strand === 1) {
        targetPos.x = -targetPos.x;
        targetPos.z = -targetPos.z;
      }

      const s = 0.036 + rand() * 0.026;
      const roll = rand();
      const color =
        roll > 0.52
          ? new THREE.Color(1.12, 0.80, 0.24) // Warm Gold
          : roll > 0.34
            ? new THREE.Color(1.06, 0.96, 0.68) // Champagne White
            : roll > 0.2
              ? new THREE.Color(1.16, 0.20, 0.24) // Ruby Red
              : roll > 0.1
                ? new THREE.Color(0.22, 0.98, 0.48) // Emerald Green
                : new THREE.Color(0.28, 0.76, 1.24); // Sapphire Blue

      return {
        targetPos,
        chaosPos: sampleSpiralGalaxyPosition(rand, false),
        targetRot: new THREE.Euler(0, 0, 0),
        chaosRot: new THREE.Euler(0, 0, 0),
        scale: new THREE.Vector3(s, s, s),
        color,
        weight: 1.25 + rand() * 0.3,
        phase: rand() * Math.PI * 2,
      };
    });

    const topper = {
      targetPos: new THREE.Vector3(0, TREE_BASE_Y + TREE_HEIGHT + 0.48, 0),
      chaosPos: new THREE.Vector3(-8.8, TREE_CENTER_Y + 2.4, -3.5),
    };

    return {
      gifts: giftItems,
      baubles: baubleItems,
      bells: bellItems,
      finials: finialItems,
      lights: lightItems,
      topperDual: topper,
    };
  }, []);

  const {
    giftGeo,
    giftMat,
    ribbonGeo,
    ribbonMat,
    baubleGeo,
    baubleMat,
    bellGeo,
    bellMat,
    finialGeo,
    finialMat,
    lightGeo,
    lightMat,
    starGeo,
    sunburstGeo,
    sunburstMat,
    fireworkGeo,
    fireworkMat,
    fireworkDirs,
  } = useMemo(() => {
    const gGeo = new THREE.BoxGeometry(1, 1, 1);
    const gMat = new THREE.MeshStandardMaterial({
      roughness: 0.24,
      metalness: 0.36,
      envMapIntensity: 1.4,
    });

    const rGeo = new THREE.BoxGeometry(1.04, 1.04, 0.22);
    const rMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffd86b'),
      roughness: 0.14,
      metalness: 0.94,
      envMapIntensity: 1.8,
    });

    const bGeo = new THREE.SphereGeometry(1, 14, 12);
    const bMat = new THREE.MeshPhysicalMaterial({
      roughness: 0.1,
      metalness: 0.92,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.7,
    });

    const blGeo = createBellGeometry();
    const blMat = new THREE.MeshPhysicalMaterial({
      roughness: 0.14,
      metalness: 0.95,
      clearcoat: 0.85,
      envMapIntensity: 1.8,
    });

    const fnGeo = createFinialGeometry();
    const fnMat = new THREE.MeshPhysicalMaterial({
      roughness: 0.09,
      metalness: 0.88,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.75,
    });

    const lGeo = new THREE.SphereGeometry(1, 7, 6);
    const lMat = new THREE.MeshBasicMaterial({
      toneMapped: false,
    });

    // Scaled to 40% of previous size for balanced regal proportions
    const starShape = createStarShape(0.45, 0.185, 5);
    const sGeo = new THREE.ExtrudeGeometry(starShape, {
      depth: 0.09,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.036,
      bevelSegments: 3,
    });
    sGeo.center();

    const sbGeo = new THREE.PlaneGeometry(1.8, 1.8);
    const sbMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
      },
      vertexShader: SUNBURST_VERT,
      fragmentShader: SUNBURST_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    // Mini firework burst at star topper upon CHAOS -> FORMED completion
    const fwRand = mulberry32(20260101);
    const fwPos = new Float32Array(FIREWORK_COUNT * 3);
    const fwCol = new Float32Array(FIREWORK_COUNT * 3);
    const fwDirs = new Float32Array(FIREWORK_COUNT * 4); // dx, dy, dz, speed
    const fwColors = [
      [1.4, 1.05, 0.3], // Gold
      [1.35, 0.28, 0.35], // Crimson
      [0.45, 1.05, 1.45], // Ice Blue
      [1.35, 1.25, 0.88], // Champagne
    ];
    for (let i = 0; i < FIREWORK_COUNT; i++) {
      const u = fwRand();
      const v = fwRand();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      fwDirs[i * 4] = Math.sin(phi) * Math.cos(theta);
      fwDirs[i * 4 + 1] = Math.cos(phi) * 0.85 + 0.25;
      fwDirs[i * 4 + 2] = Math.sin(phi) * Math.sin(theta);
      fwDirs[i * 4 + 3] = 2.6 + fwRand() * 3.8;

      const c = fwColors[i % fwColors.length];
      fwCol[i * 3] = c[0];
      fwCol[i * 3 + 1] = c[1];
      fwCol[i * 3 + 2] = c[2];
    }
    const fwGeo = new THREE.BufferGeometry();
    fwGeo.setAttribute('position', new THREE.BufferAttribute(fwPos, 3));
    fwGeo.setAttribute('color', new THREE.BufferAttribute(fwCol, 3));
    const fwMat = new THREE.PointsMaterial({
      size: 0.19,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    return {
      giftGeo: gGeo,
      giftMat: gMat,
      ribbonGeo: rGeo,
      ribbonMat: rMat,
      baubleGeo: bGeo,
      baubleMat: bMat,
      bellGeo: blGeo,
      bellMat: blMat,
      finialGeo: fnGeo,
      finialMat: fnMat,
      lightGeo: lGeo,
      lightMat: lMat,
      starGeo: sGeo,
      sunburstGeo: sbGeo,
      sunburstMat: sbMat,
      fireworkGeo: fwGeo,
      fireworkMat: fwMat,
      fireworkDirs: fwDirs,
    };
  }, []);

  useEffect(() => {
    if (giftMeshRef.current) {
      gifts.forEach((item, i) => giftMeshRef.current!.setColorAt(i, item.color));
      if (giftMeshRef.current.instanceColor) giftMeshRef.current.instanceColor.needsUpdate = true;
    }
    if (baubleMeshRef.current) {
      baubles.forEach((item, i) => baubleMeshRef.current!.setColorAt(i, item.color));
      if (baubleMeshRef.current.instanceColor) baubleMeshRef.current.instanceColor.needsUpdate = true;
    }
    if (bellMeshRef.current) {
      bells.forEach((item, i) => bellMeshRef.current!.setColorAt(i, item.color));
      if (bellMeshRef.current.instanceColor) bellMeshRef.current.instanceColor.needsUpdate = true;
    }
    if (finialMeshRef.current) {
      finials.forEach((item, i) => finialMeshRef.current!.setColorAt(i, item.color));
      if (finialMeshRef.current.instanceColor) finialMeshRef.current.instanceColor.needsUpdate = true;
    }
    if (lightMeshRef.current) {
      lights.forEach((item, i) => lightMeshRef.current!.setColorAt(i, item.color));
      if (lightMeshRef.current.instanceColor) lightMeshRef.current.instanceColor.needsUpdate = true;
    }
  }, [gifts, baubles, bells, finials, lights]);

  useEffect(() => {
    return () => {
      giftGeo.dispose();
      giftMat.dispose();
      ribbonGeo.dispose();
      ribbonMat.dispose();
      baubleGeo.dispose();
      baubleMat.dispose();
      bellGeo.dispose();
      bellMat.dispose();
      finialGeo.dispose();
      finialMat.dispose();
      lightGeo.dispose();
      lightMat.dispose();
      starGeo.dispose();
      sunburstGeo.dispose();
      sunburstMat.dispose();
      fireworkGeo.dispose();
      fireworkMat.dispose();
    };
  }, [
    giftGeo,
    giftMat,
    ribbonGeo,
    ribbonMat,
    baubleGeo,
    baubleMat,
    bellGeo,
    bellMat,
    finialGeo,
    finialMat,
    lightGeo,
    lightMat,
    starGeo,
    sunburstGeo,
    sunburstMat,
    fireworkGeo,
    fireworkMat,
  ]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const goal = mode === 'CHAOS' ? 1 : 0;

    heavyProgress.current = THREE.MathUtils.damp(heavyProgress.current, goal, 1.55, dt);
    lightProgress.current = THREE.MathUtils.damp(lightProgress.current, goal, 2.35, dt);
    ultraLightProgress.current = THREE.MathUtils.damp(ultraLightProgress.current, goal, 3.3, dt);
    topperProgress.current = THREE.MathUtils.damp(topperProgress.current, goal, 2.1, dt);
    focusFadeRef.current = THREE.MathUtils.damp(focusFadeRef.current, hasFocusedPhoto ? 1 : 0, 7.0, dt);
    textFadeRef.current = THREE.MathUtils.damp(textFadeRef.current, textActive ? 1 : 0, 4.5, dt);

    const pHeavy = heavyProgress.current;
    const pLight = lightProgress.current;
    const pUltra = ultraLightProgress.current;

    const textFade = 1.0 - textFadeRef.current * 0.92;

    if (giftMeshRef.current && ribbonMeshRef.current) {
      for (let i = 0; i < gifts.length; i++) {
        const g = gifts[i];
        const localP = THREE.MathUtils.clamp(pHeavy * (0.9 + g.weight * 0.22), 0, 1);

        _pos.lerpVectors(g.targetPos, g.chaosPos, localP);
        _pos.y += Math.sin(t * 0.85 + g.phase) * 0.16 * localP;

        _targetQuat.setFromEuler(g.targetRot);
        _euler.set(
          g.chaosRot.x + t * 0.22 * localP,
          g.chaosRot.y + t * 0.3 * localP,
          g.chaosRot.z
        );
        _chaosQuat.setFromEuler(_euler);
        _quat.slerpQuaternions(_targetQuat, _chaosQuat, localP);

        const chaosFadeScale = (1 - localP * 0.45) * textFade;
        _scale.copy(g.scale).multiplyScalar(chaosFadeScale);
        _mat4.compose(_pos, _quat, _scale);
        giftMeshRef.current.setMatrixAt(i, _mat4);

        _ribbonScale.copy(_scale);
        _ribbonMat4.compose(_pos, _quat, _ribbonScale);
        ribbonMeshRef.current.setMatrixAt(i, _ribbonMat4);
      }
      giftMeshRef.current.instanceMatrix.needsUpdate = true;
      ribbonMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (baubleMeshRef.current) {
      for (let i = 0; i < baubles.length; i++) {
        const b = baubles[i];
        const localP = THREE.MathUtils.clamp(pLight * (0.85 + (b.weight - 0.78) * 0.6), 0, 1);
        _pos.lerpVectors(b.targetPos, b.chaosPos, localP);

        const swirl = Math.sin(localP * Math.PI) * 1.35;
        if (swirl > 0.001) {
          const cs = Math.cos(swirl);
          const sn = Math.sin(swirl);
          const nx = _pos.x * cs - _pos.z * sn;
          const nz = _pos.x * sn + _pos.z * cs;
          _pos.x = nx;
          _pos.z = nz;
        }
        _pos.y += Math.sin(t * 1.3 + b.phase) * 0.22 * localP;

        _euler.set(0, b.targetRot.y + t * 0.4 * localP, 0);
        _quat.setFromEuler(_euler);
        _scale.copy(b.scale).multiplyScalar((1 - localP * 0.4) * textFade);
        _mat4.compose(_pos, _quat, _scale);
        baubleMeshRef.current.setMatrixAt(i, _mat4);
      }
      baubleMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (bellMeshRef.current) {
      for (let i = 0; i < bells.length; i++) {
        const bl = bells[i];
        const localP = THREE.MathUtils.clamp(pLight * 0.95, 0, 1);
        _pos.lerpVectors(bl.targetPos, bl.chaosPos, localP);
        const chime = Math.sin(t * 1.8 + bl.phase) * 0.08 * (1 - localP);
        _euler.set(bl.targetRot.x, bl.targetRot.y + t * 0.35 * localP, bl.targetRot.z + chime);
        _quat.setFromEuler(_euler);
        _scale.copy(bl.scale).multiplyScalar((1 - localP * 0.42) * textFade);
        _mat4.compose(_pos, _quat, _scale);
        bellMeshRef.current.setMatrixAt(i, _mat4);
      }
      bellMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (finialMeshRef.current) {
      for (let i = 0; i < finials.length; i++) {
        const fn = finials[i];
        const localP = THREE.MathUtils.clamp(pLight * 1.02, 0, 1);
        _pos.lerpVectors(fn.targetPos, fn.chaosPos, localP);
        _euler.set(
          fn.targetRot.x + localP * 0.6,
          fn.targetRot.y + t * 0.5 * localP,
          fn.targetRot.z
        );
        _quat.setFromEuler(_euler);
        _scale.copy(fn.scale).multiplyScalar((1 - localP * 0.42) * textFade);
        _mat4.compose(_pos, _quat, _scale);
        finialMeshRef.current.setMatrixAt(i, _mat4);
      }
      finialMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (lightMeshRef.current) {
      for (let i = 0; i < lights.length; i++) {
        const l = lights[i];
        const localP = THREE.MathUtils.clamp(pUltra * (0.9 + (l.weight - 1.25) * 0.4), 0, 1);
        _pos.lerpVectors(l.targetPos, l.chaosPos, localP);
        _pos.y += Math.sin(t * 2.1 + l.phase) * 0.24 * localP;

        const twinkle = (0.7 + 0.52 * Math.sin(t * 3.8 + l.phase * 2.0)) * textFade;
        const ls = l.scale.x * twinkle;
        _mat4.makeScale(ls, ls, ls);
        _mat4.setPosition(_pos);
        lightMeshRef.current.setMatrixAt(i, _mat4);
      }
      lightMeshRef.current.instanceMatrix.needsUpdate = true;
    }

    if (topperGroupRef.current) {
      const pTop = topperProgress.current;
      topperGroupRef.current.position.lerpVectors(topperDual.targetPos, topperDual.chaosPos, pTop);
      topperGroupRef.current.position.y += Math.sin(t * 1.5) * 0.04 * (1 - pTop);
      topperGroupRef.current.rotation.y = t * (0.38 + pTop * 0.65);

      const formedRatio = 1 - pTop;
      const focusMute = (1 - focusFadeRef.current * 0.85) * (1 - textFadeRef.current * 0.85);
      // Shrink cleanly to a tiny distant star at the galaxy rim when scattered
      const topperScale = Math.max(
        0.01,
        (1 - pTop * 0.78) * (1 - focusFadeRef.current * 0.65) * (1 - textFadeRef.current * 0.8)
      );
      topperGroupRef.current.scale.setScalar(topperScale);

      if (mode === 'CHAOS' && pTop > 0.3) {
        wasFormedRef.current = false;
      } else if (mode === 'FORMED' && formedRatio >= 0.93 && !wasFormedRef.current) {
        wasFormedRef.current = true;
        burstClockRef.current = 0;
      }

      let burstFlare = 0;
      if (burstClockRef.current >= 0) {
        burstClockRef.current += dt;
        const bt = burstClockRef.current;
        if (bt <= 1.75) {
          burstFlare = Math.sin(Math.min(1, bt * 6.5) * (Math.PI / 2)) * Math.exp(-bt * 2.2);
          if (fireworkPointsRef.current) {
            const fwAttr = fireworkGeo.attributes.position as THREE.BufferAttribute;
            const drag = 1 - Math.exp(-2.1 * bt);
            for (let i = 0; i < FIREWORK_COUNT; i++) {
              const dx = fireworkDirs[i * 4];
              const dy = fireworkDirs[i * 4 + 1];
              const dz = fireworkDirs[i * 4 + 2];
              const spd = fireworkDirs[i * 4 + 3];
              const dist = spd * (drag / 2.1);
              fwAttr.setXYZ(
                i,
                dx * dist,
                dy * dist - 1.15 * bt * bt,
                dz * dist
              );
            }
            fwAttr.needsUpdate = true;
            fireworkMat.opacity = Math.max(0, 1 - bt / 1.7) * focusMute;
          }
        } else {
          burstClockRef.current = -1;
          fireworkMat.opacity = 0;
        }
      }

      // Crown Sunburst Ignition + Celebration Flash on Fist-to-Tree Convergence
      const formedLock = THREE.MathUtils.smoothstep(formedRatio, 0.65, 0.99);
      const pulse = 0.92 + 0.08 * Math.sin(t * 2.8);
      sunburstMat.uniforms.uTime.value = t;
      sunburstMat.uniforms.uIntensity.value =
        (formedLock * 0.8 + burstFlare * 1.1) * pulse * focusMute;
      if (sunburstMeshRef.current) {
        sunburstMeshRef.current.scale.setScalar(1 + burstFlare * 0.72);
      }
      if (topperLightRef.current) {
        topperLightRef.current.intensity = (1.6 * formedLock + burstFlare * 1.5) * focusMute;
      }
    }
  });

  return (
    <group>
      <instancedMesh
        ref={giftMeshRef}
        args={[giftGeo, giftMat, GIFT_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={ribbonMeshRef}
        args={[ribbonGeo, ribbonMat, GIFT_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={baubleMeshRef}
        args={[baubleGeo, baubleMat, BAUBLE_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={bellMeshRef}
        args={[bellGeo, bellMat, BELL_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={finialMeshRef}
        args={[finialGeo, finialMat, FINIAL_COUNT]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={lightMeshRef}
        args={[lightGeo, lightMat, LIGHT_COUNT]}
        frustumCulled={false}
      />

      {/* Composite Radiant 5-Point Star Topper (40% compact scale, behind foreground Polaroids) */}
      <group ref={topperGroupRef} position={[0, TREE_BASE_Y + TREE_HEIGHT + 0.48, 0]} renderOrder={4}>
        <pointLight ref={topperLightRef} intensity={1.6} distance={7} decay={2} color="#ffd966" />
        <mesh geometry={starGeo} renderOrder={4}>
          <meshStandardMaterial
            color="#fff1a8"
            emissive="#ffd24c"
            emissiveIntensity={2.0}
            toneMapped={false}
            metalness={0.82}
            roughness={0.12}
          />
        </mesh>
        <mesh renderOrder={4}>
          <octahedronGeometry args={[0.15, 0]} />
          <meshBasicMaterial color={[1.55, 1.24, 0.6]} toneMapped={false} />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]} renderOrder={4}>
          <torusGeometry args={[0.54, 0.015, 14, 36]} />
          <meshStandardMaterial
            color="#ffea94"
            emissive="#f5c23d"
            emissiveIntensity={1.1}
            toneMapped={false}
            metalness={0.92}
            roughness={0.14}
          />
        </mesh>
        {/* Billboard Volumetric Golden Sunburst Rays */}
        <mesh ref={sunburstMeshRef} geometry={sunburstGeo} material={sunburstMat} renderOrder={4} />
        {/* Celebration Mini Fireworks on Convergence Completion */}
        <points ref={fireworkPointsRef} geometry={fireworkGeo} material={fireworkMat} frustumCulled={false} renderOrder={4} />
      </group>

      {/* Imperial Emerald & Burnished Gold Pedestal Base */}
      <group position={[0, TREE_BASE_Y - 0.55, 0]}>
        <mesh position={[0, 0.34, 0]}>
          <cylinderGeometry args={[1.55, 1.75, 0.16, 36]} />
          <meshStandardMaterial color="#d4af37" metalness={0.94} roughness={0.16} envMapIntensity={1.7} />
        </mesh>
        <mesh position={[0, 0.02, 0]}>
          <cylinderGeometry args={[1.72, 2.08, 0.54, 36]} />
          <meshPhysicalMaterial
            color="#04291d"
            roughness={0.18}
            metalness={0.25}
            clearcoat={1.0}
            clearcoatRoughness={0.12}
          />
        </mesh>
        <mesh position={[0, -0.32, 0]}>
          <cylinderGeometry args={[2.12, 2.28, 0.18, 36]} />
          <meshStandardMaterial color="#b88e28" metalness={0.92} roughness={0.22} envMapIntensity={1.6} />
        </mesh>
        <mesh position={[0, 1.4, 0]}>
          <cylinderGeometry args={[0.26, 0.44, 2.4, 16]} />
          <meshStandardMaterial color="#2a1a10" roughness={0.85} metalness={0.05} />
        </mesh>
      </group>
    </group>
  );
});
