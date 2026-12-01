import { memo, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { GestureState, TreeMode } from '../../types/tree';
import {
  MERRY_TEXT_BASE_HEIGHT,
  MERRY_TEXT_BASE_WIDTH,
  TREE_BASE_Y,
  TREE_CENTER_Y,
  TREE_HEIGHT,
  TREE_MAX_RADIUS,
  mulberry32,
  sampleMerryChristmasPositions,
  sampleSpiralGalaxyPosition,
  sampleSpiralGarlandPosition,
  sampleTreeConePosition,
} from '../../utils/treeMath';

interface FoliageSystemProps {
  mode: TreeMode;
  gestureRef: React.MutableRefObject<GestureState>;
  textActive: boolean;
  hasFocusedPhoto?: boolean;
  particleCount?: number;
}

const VERTEX_SHADER = /* glsl */ `
  attribute vec3 aChaosPos;
  attribute vec3 aTextPos;
  attribute float aSize;
  attribute float aPhase;
  attribute float aColorMix;
  attribute float aWeight;
  attribute float aBlueBand;

  uniform float uProgress;
  uniform float uTextMix;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uAttractorActive;
  uniform float uFocusDim;
  uniform vec3 uAttractorPos;
  uniform vec3 uAttractorVel;
  uniform vec3 uTextOrigin;
  uniform vec3 uTextRight;
  uniform vec3 uTextUp;
  uniform vec3 uTextForward;
  uniform float uTextScale;

  varying float vColorMix;
  varying float vTwinkle;
  varying float vChaos;
  varying float vArc;
  varying float vText;
  varying float vTextHalo;
  varying float vAttract;
  varying float vCenterDim;
  varying float vBlueBand;
  varying float vFocusDim;
  varying float vTextWave;

  void main() {
    float delay = (1.0 - aWeight) * 0.22;
    float localP = clamp((uProgress - delay * 0.42) / (1.0 - delay * 0.42), 0.0, 1.0);
    float smoothP = localP * localP * (3.0 - 2.0 * localP);

    vec3 morphed = mix(position, aChaosPos, smoothP);

    // Victory (V) text smooth factor (attenuates arc swirl so convergence never flashes white)
    float textSmooth = uTextMix * uTextMix * (3.0 - 2.0 * uTextMix);

    // Grand spiral vortex arc during CHAOS <-> FORMED convergence
    float arc = sin(smoothP * 3.14159265) * (1.0 - textSmooth * 0.92);
    float swirlAngle = arc * (2.5 + aWeight * 1.7) * (position.y * 0.08 + 0.7);
    float s = sin(swirlAngle);
    float c = cos(swirlAngle);
    vec2 rotatedXZ = vec2(
      morphed.x * c - morphed.z * s,
      morphed.x * s + morphed.z * c
    );
    morphed.x = rotatedXZ.x;
    morphed.z = rotatedXZ.y;

    // Gentle living pine breath when formed; keep galaxy disc flat and cohesive in CHAOS
    float breath = sin(uTime * 1.4 + aPhase + position.y * 0.5) * 0.036 * (1.0 - smoothP);
    float galaxyFlowX = sin(uTime * 0.8 + aPhase + aChaosPos.z * 0.3) * 0.12 * smoothP;
    float galaxyFlowY = cos(uTime * 0.7 + aPhase) * 0.04 * smoothP;
    float galaxyFlowZ = cos(uTime * 0.75 + aPhase + aChaosPos.x * 0.3) * 0.12 * smoothP;
    morphed.x += breath + galaxyFlowX;
    morphed.y += galaxyFlowY;
    morphed.z += cos(uTime * 1.2 + aPhase) * 0.036 * (1.0 - smoothP) + galaxyFlowZ;

    // Victory (V) -> Morph into razor-sharp, viewport-fitted "MERRY CHRISTMAS"
    float isHalo = step(0.5, abs(aTextPos.z));
    if (textSmooth > 0.001) {
      vec3 textTarget =
        uTextOrigin +
        (uTextRight * aTextPos.x + uTextUp * aTextPos.y + uTextForward * aTextPos.z) * uTextScale;
      float shimmerY = sin(uTime * 2.4 + aTextPos.x * 0.55) * 0.045 * (1.0 - isHalo);
      textTarget += uTextUp * (shimmerY * uTextScale);
      morphed = mix(morphed, textTarget, textSmooth);
    }

    // Index-finger (POINT) magnetic attraction & trailing swirl stream
    float attractStrength = 0.0;
    if (uAttractorActive > 0.005) {
      vec3 toFinger = uAttractorPos - morphed;
      float dist = length(toFinger);
      float pull = smoothstep(7.2, 0.25, dist) * uAttractorActive;
      attractStrength = pull;

      if (pull > 0.001) {
        float swirl = uTime * 3.8 + aPhase;
        vec3 orbit = vec3(
          cos(swirl) * 0.42,
          sin(swirl * 1.2) * 0.32,
          sin(swirl) * 0.42
        ) * (1.0 - pull * 0.45);
        vec3 streamLag = -uAttractorVel * (0.45 + aWeight * 0.85) * pull;
        morphed = mix(morphed, uAttractorPos + orbit + streamLag, pull * 0.86);
      }
    }

    vec4 mvPosition = modelViewMatrix * vec4(morphed, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    // Suppress interior core over-accumulation on FORMED tree so cone silhouette stays crisp
    float hNorm = clamp((position.y - ${TREE_BASE_Y.toFixed(2)}) / ${TREE_HEIGHT.toFixed(2)}, 0.0, 0.99);
    float expectedR = max(0.32, ${TREE_MAX_RADIUS.toFixed(2)} * pow(1.0 - hNorm, 0.92));
    float radialRatio = clamp(length(position.xz) / expectedR, 0.0, 1.25);
    vCenterDim = mix(0.24, 1.0, smoothstep(0.32, 0.9, radialRatio));

    float twinkle = 0.62 + 0.38 * sin(uTime * 3.1 + aPhase * 3.7);
    vColorMix = aColorMix;
    vTwinkle = twinkle;
    vChaos = smoothP;
    vArc = arc;
    vText = textSmooth;
    vTextHalo = isHalo;
    vAttract = attractStrength;
    vBlueBand = aBlueBand;
    vFocusDim = uFocusDim;
    vTextWave = 0.5 + 0.5 * sin(uTime * 2.8 + aTextPos.x * 0.7 - aTextPos.y * 0.8);

    float normalSize = aSize * (0.90 + 0.44 * smoothP + 0.20 * aBlueBand * smoothP + 0.14 * arc + 0.32 * attractStrength);
    float textSize = mix(0.50, 0.36, isHalo) * clamp(uTextScale, 0.68, 1.06);
    float sizeScale = mix(normalSize, textSize, textSmooth) * (0.88 + 0.18 * twinkle);
    gl_PointSize = clamp(sizeScale * uPixelRatio * (84.0 / max(1.0, -mvPosition.z)), 1.5, 22.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  varying float vColorMix;
  varying float vTwinkle;
  varying float vChaos;
  varying float vArc;
  varying float vText;
  varying float vTextHalo;
  varying float vAttract;
  varying float vCenterDim;
  varying float vBlueBand;
  varying float vFocusDim;
  varying float vTextWave;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float softDisc = smoothstep(0.5, 0.08, dist);
    float core = smoothstep(0.22, 0.0, dist);

    vec3 deepEmerald = vec3(0.006, 0.072, 0.038);
    vec3 richEmerald = vec3(0.018, 0.175, 0.088);
    vec3 rubyJewel = vec3(0.52, 0.08, 0.11);
    vec3 icySapphire = vec3(0.16, 0.40, 0.72);
    vec3 warmGold = vec3(0.46, 0.30, 0.055);
    vec3 radiantChampagne = vec3(0.84, 0.62, 0.20);
    vec3 blueGalaxyCore = vec3(0.22, 0.66, 1.15);
    vec3 blueGalaxyGlow = vec3(0.46, 0.86, 1.32);
    vec3 fingerCyanGold = vec3(0.45, 0.85, 1.05);

    vec3 treeColor = mix(deepEmerald, richEmerald, smoothstep(0.0, 0.52, vColorMix));

    float isRuby = smoothstep(0.52, 0.58, vColorMix) * (1.0 - smoothstep(0.60, 0.65, vColorMix));
    float isSapphire = smoothstep(0.64, 0.68, vColorMix) * (1.0 - smoothstep(0.70, 0.74, vColorMix));
    treeColor = mix(treeColor, rubyJewel, isRuby * (0.35 + 0.65 * vChaos));
    treeColor = mix(treeColor, icySapphire, isSapphire * (0.35 + 0.65 * vChaos));

    float isGold = smoothstep(0.73, 0.94, vColorMix);
    vec3 formedColor = mix(treeColor, warmGold, isGold);

    float chaosMix = clamp(vChaos * 0.92 + vArc * 0.45, 0.0, 1.0);
    vec3 chaosStardust = mix(warmGold * 0.92, radiantChampagne * 0.92, smoothstep(0.25, 0.98, vColorMix));
    chaosStardust = mix(chaosStardust, rubyJewel * 1.22, isRuby * 0.75);
    chaosStardust = mix(chaosStardust, icySapphire * 1.22, isSapphire * 0.75);

    vec3 blueBandCol = mix(blueGalaxyCore, blueGalaxyGlow, core * 0.7 + vTwinkle * 0.3);
    chaosStardust = mix(chaosStardust, blueBandCol, vBlueBand * 0.94);

    vec3 finalColor = mix(formedColor, chaosStardust, chaosMix * (1.0 - isRuby * 0.25 - isSapphire * 0.25));

    // Crisp warm gold -> ivory champagne text strokes + gentle ruby & sapphire background halo
    vec3 letterBase = mix(vec3(0.68, 0.48, 0.11), vec3(0.95, 0.76, 0.28), vTextWave * 0.7 + core * 0.3);
    vec3 letterRubySpark = mix(letterBase, vec3(0.88, 0.24, 0.22), step(0.88, vColorMix) * 0.35);
    vec3 textHaloCol = mix(vec3(0.14, 0.36, 0.68), vec3(0.62, 0.44, 0.14), isGold);
    vec3 targetTextCol = mix(letterRubySpark, textHaloCol, vTextHalo);
    finalColor = mix(finalColor, targetTextCol, vText);

    vec3 attractTint = mix(radiantChampagne * 1.12, fingerCyanGold, 0.38);
    finalColor = mix(finalColor, attractTint, vAttract * 0.85);

    // Lightweight cross glint only on luminous particles (avoids extra exp() cost on emerald interior)
    if (isGold > 0.05 || vBlueBand > 0.5 || vAttract > 0.05) {
      float crossGlint = exp(-abs(uv.x) * 16.0) * exp(-abs(uv.y) * 6.0)
                       + exp(-abs(uv.y) * 16.0) * exp(-abs(uv.x) * 6.0);
      float sparkle = (isGold * 0.42 + vBlueBand * chaosMix * 0.65 + vAttract * 0.75) * (1.0 - vText * 0.92) * (core * 0.5 + crossGlint * 0.4) * vTwinkle;
      vec3 sparkleHue = mix(radiantChampagne, blueGalaxyGlow, vBlueBand * chaosMix);
      finalColor += sparkleHue * sparkle * 0.18;
    }

    float formedDensity = (0.26 + 0.19 * isGold) * mix(vCenterDim, 1.0, chaosMix);
    float chaosDensity = mix(0.84, 0.96, vBlueBand);
    float densityScale = mix(formedDensity, chaosDensity, chaosMix);

    // Uniform grid sampling means zero hotspots: ~0.27 opacity yields vivid gold letters without white blowout
    float textDensity = mix(0.27, 0.09, vTextHalo);
    densityScale = mix(densityScale, textDensity, vText);
    densityScale = mix(densityScale, 0.92, vAttract);
    densityScale *= vFocusDim;

    float textDisc = smoothstep(0.44, 0.06, dist);
    float discMask = mix(softDisc, textDisc, vText);
    float alpha = discMask * densityScale * (0.84 + 0.16 * core);
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

const STREAM_COUNT = 260;
const _ndcVec = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _planePoint = new THREE.Vector3(0, TREE_CENTER_Y, 2.2);
const _planeNormal = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _targetAttractor = new THREE.Vector3(0, TREE_CENTER_Y, 2.2);
const _prevAttractor = new THREE.Vector3(0, TREE_CENTER_Y, 2.2);
const _attractorVel = new THREE.Vector3();
const _textOrigin = new THREE.Vector3(0, TREE_CENTER_Y + 0.2, 4.5);

function FingerStreamParticles({
  activeRef,
  posRef,
  velRef,
}: {
  activeRef: React.MutableRefObject<number>;
  posRef: React.MutableRefObject<THREE.Vector3>;
  velRef: React.MutableRefObject<THREE.Vector3>;
}) {
  const cursorRef = useRef(0);

  const { geometry, material, velocities, ages } = useMemo(() => {
    const pos = new Float32Array(STREAM_COUNT * 3);
    const col = new Float32Array(STREAM_COUNT * 3);
    const vel = new Float32Array(STREAM_COUNT * 3);
    const age = new Float32Array(STREAM_COUNT);

    for (let i = 0; i < STREAM_COUNT; i++) {
      age[i] = 99;
      pos[i * 3 + 1] = -999;
      const isCyan = i % 4 === 0;
      col[i * 3] = isCyan ? 0.55 : 1.15;
      col[i * 3 + 1] = isCyan ? 0.95 : 0.86;
      col[i * 3 + 2] = isCyan ? 1.25 : 0.34;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

    const mat = new THREE.PointsMaterial({
      size: 0.22,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });

    return { geometry: geo, material: mat, velocities: vel, ages: age };
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((_, delta) => {
    const active = activeRef.current;
    if (active <= 0.01 && material.opacity <= 0.01) {
      return;
    }

    const dt = Math.min(delta, 0.05);
    const posAttr = geometry.attributes.position as THREE.BufferAttribute;

    if (active > 0.15) {
      const spawnCount = Math.ceil(active * 6);
      const origin = posRef.current;
      const vel = velRef.current;

      for (let s = 0; s < spawnCount; s++) {
        const idx = cursorRef.current % STREAM_COUNT;
        cursorRef.current += 1;
        ages[idx] = 0;

        posAttr.setXYZ(
          idx,
          origin.x + (Math.random() - 0.5) * 0.35,
          origin.y + (Math.random() - 0.5) * 0.35,
          origin.z + (Math.random() - 0.5) * 0.35
        );
        velocities[idx * 3] = vel.x * 0.25 + (Math.random() - 0.5) * 1.4;
        velocities[idx * 3 + 1] = vel.y * 0.25 + (Math.random() - 0.5) * 1.4 + 0.35;
        velocities[idx * 3 + 2] = vel.z * 0.25 + (Math.random() - 0.5) * 1.4;
      }
    }

    for (let i = 0; i < STREAM_COUNT; i++) {
      ages[i] += dt;
      if (ages[i] > 1.35) {
        posAttr.setY(i, -999);
        continue;
      }
      const x = posAttr.getX(i) + velocities[i * 3] * dt;
      const y = posAttr.getY(i) + velocities[i * 3 + 1] * dt;
      const z = posAttr.getZ(i) + velocities[i * 3 + 2] * dt;
      velocities[i * 3] *= 0.96;
      velocities[i * 3 + 1] *= 0.96;
      velocities[i * 3 + 2] *= 0.96;
      posAttr.setXYZ(i, x, y, z);
    }

    posAttr.needsUpdate = true;
    material.opacity = Math.max(0.0, Math.min(0.9, active));
  });

  return <points geometry={geometry} material={material} frustumCulled={false} />;
}

export const FoliageSystem = memo(function FoliageSystem({
  mode,
  gestureRef,
  textActive,
  hasFocusedPhoto = false,
  particleCount = 24000,
}: FoliageSystemProps) {
  const { gl, camera, size } = useThree();
  const pointsRef = useRef<THREE.Points>(null);
  const progressRef = useRef(mode === 'CHAOS' ? 1 : 0);
  const textMixRef = useRef(0);
  const focusDimRef = useRef(1);
  const attractorActiveRef = useRef(0);
  const attractorPosRef = useRef(new THREE.Vector3(0, TREE_CENTER_Y, 2.2));
  const attractorVelRef = useRef(new THREE.Vector3());

  const { geometry, material } = useMemo(() => {
    const rand = mulberry32(7772026);
    const targetPositions = new Float32Array(particleCount * 3);
    const chaosPositions = new Float32Array(particleCount * 3);
    const textPositions = sampleMerryChristmasPositions(particleCount, 20261224);
    const sizes = new Float32Array(particleCount);
    const phases = new Float32Array(particleCount);
    const colorMix = new Float32Array(particleCount);
    const weights = new Float32Array(particleCount);
    const blueBand = new Float32Array(particleCount);

    // Dense double-helix golden ribbons define the layered conical silhouette
    const ribbonCount = Math.min(6000, Math.floor(particleCount * 0.25));

    for (let i = 0; i < particleCount; i++) {
      let tPos: THREE.Vector3;
      let mixVal: number;
      let sizeVal: number;

      if (i < ribbonCount) {
        const strand = i % 2;
        const sampled = sampleSpiralGarlandPosition(
          Math.floor(i / 2),
          Math.floor(ribbonCount / 2),
          6.2,
          0.24,
          0.18,
          rand,
          0.94
        );
        if (strand === 1) {
          sampled.position.x = -sampled.position.x;
          sampled.position.z = -sampled.position.z;
        }
        tPos = sampled.position;
        mixVal = 0.87 + rand() * 0.13;
        sizeVal = 0.44 + rand() * 0.34;
      } else {
        const fillType =
          rand() > 0.15 ? (rand() > 0.48 ? 'outer-rim' : 'surface') : 'volume';
        const sampled = sampleTreeConePosition(rand, fillType, 0.96);
        tPos = sampled.position;

        const tintRoll = rand();
        if (tintRoll > 0.60) {
          mixVal = 0.76 + rand() * 0.24;
          sizeVal = 0.40 + rand() * 0.32;
        } else if (tintRoll > 0.54) {
          mixVal = 0.54 + rand() * 0.05;
          sizeVal = 0.36 + rand() * 0.28;
        } else if (tintRoll > 0.49) {
          mixVal = 0.65 + rand() * 0.04;
          sizeVal = 0.36 + rand() * 0.28;
        } else {
          mixVal = Math.min(0.49, rand() * 0.44 + sampled.heightRatio * 0.1);
          sizeVal = 0.32 + rand() * 0.30;
        }
      }

      const isBlueArm = i % 5 === 0;
      const cPos = sampleSpiralGalaxyPosition(rand, isBlueArm);

      const i3 = i * 3;
      targetPositions[i3] = tPos.x;
      targetPositions[i3 + 1] = tPos.y;
      targetPositions[i3 + 2] = tPos.z;

      chaosPositions[i3] = cPos.x;
      chaosPositions[i3 + 1] = cPos.y;
      chaosPositions[i3 + 2] = cPos.z;

      colorMix[i] = mixVal;
      sizes[i] = sizeVal;
      phases[i] = rand() * Math.PI * 2;
      weights[i] = 0.38 + rand() * 0.62;
      blueBand[i] = isBlueArm ? 1.0 : 0.0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(targetPositions, 3));
    geo.setAttribute('aChaosPos', new THREE.BufferAttribute(chaosPositions, 3));
    geo.setAttribute('aTextPos', new THREE.BufferAttribute(textPositions, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geo.setAttribute('aColorMix', new THREE.BufferAttribute(colorMix, 1));
    geo.setAttribute('aWeight', new THREE.BufferAttribute(weights, 1));
    geo.setAttribute('aBlueBand', new THREE.BufferAttribute(blueBand, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uProgress: { value: progressRef.current },
        uTextMix: { value: 0 },
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(gl.getPixelRatio(), 1.5) },
        uAttractorActive: { value: 0 },
        uFocusDim: { value: 1 },
        uAttractorPos: { value: new THREE.Vector3(0, TREE_CENTER_Y, 2.2) },
        uAttractorVel: { value: new THREE.Vector3() },
        uTextOrigin: { value: new THREE.Vector3(0, TREE_CENTER_Y + 0.2, 4.5) },
        uTextRight: { value: new THREE.Vector3(1, 0, 0) },
        uTextUp: { value: new THREE.Vector3(0, 1, 0) },
        uTextForward: { value: new THREE.Vector3(0, 0, -1) },
        uTextScale: { value: 1.0 },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    return { geometry: geo, material: mat };
  }, [particleCount, gl]);

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const gState = gestureRef.current;
    const goal = mode === 'CHAOS' ? 1 : 0;
    progressRef.current = THREE.MathUtils.damp(progressRef.current, goal, 1.9, dt);
    textMixRef.current = THREE.MathUtils.damp(
      textMixRef.current,
      textActive ? 1 : 0,
      textActive ? 4.0 : 2.6,
      dt
    );
    focusDimRef.current = THREE.MathUtils.damp(
      focusDimRef.current,
      hasFocusedPhoto ? 0.34 : 1.0,
      7.0,
      dt
    );

    const isPointing =
      gState.enabled && gState.handDetected && gState.gesture === 'POINT';
    attractorActiveRef.current = THREE.MathUtils.damp(
      attractorActiveRef.current,
      isPointing ? 1 : 0,
      5.5,
      dt
    );

    if (isPointing) {
      _ndcVec.set(gState.pointerX, gState.pointerY, 0.5).unproject(camera);
      _rayDir.copy(_ndcVec).sub(camera.position).normalize();
      camera.getWorldDirection(_camForward);
      _planeNormal.copy(_camForward).negate();
      _planePoint.set(0, TREE_CENTER_Y, 0).addScaledVector(_camForward, -2.2);

      const denom = _rayDir.dot(_planeNormal);
      if (Math.abs(denom) > 0.001) {
        const hitDist = _planePoint.clone().sub(camera.position).dot(_planeNormal) / denom;
        if (hitDist > 1) {
          _targetAttractor.copy(camera.position).addScaledVector(_rayDir, hitDist);
          _prevAttractor.copy(attractorPosRef.current);
          attractorPosRef.current.lerp(_targetAttractor, 1 - Math.exp(-12 * dt));
          _attractorVel.copy(attractorPosRef.current).sub(_prevAttractor).divideScalar(Math.max(0.008, dt));
          _attractorVel.clampLength(0, 12);
          attractorVelRef.current.lerp(_attractorVel, 0.35);
        }
      }
    } else if (attractorVelRef.current.lengthSq() > 0.0001) {
      attractorVelRef.current.multiplyScalar(0.88);
    }

    // Place MERRY CHRISTMAS forward of background stardust and cleanly inside 84% of viewport width
    if (textMixRef.current > 0.002) {
      _camForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
      _camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
      _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
      _textOrigin.set(0, TREE_CENTER_Y + 0.15, 0).addScaledVector(_camForward, -4.4);

      const textDist = Math.max(5.5, camera.position.distanceTo(_textOrigin));
      const fovRad = THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov || 45);
      const visibleHeight = 2 * textDist * Math.tan(fovRad / 2);
      const aspect = size.width / Math.max(1, size.height);
      const visibleWidth = visibleHeight * aspect;
      const textScale = Math.min(
        (visibleWidth * 0.84) / MERRY_TEXT_BASE_WIDTH,
        (visibleHeight * 0.58) / MERRY_TEXT_BASE_HEIGHT,
        1.05
      );

      material.uniforms.uTextOrigin.value.copy(_textOrigin);
      material.uniforms.uTextRight.value.copy(_camRight);
      material.uniforms.uTextUp.value.copy(_camUp);
      material.uniforms.uTextForward.value.copy(_camForward);
      material.uniforms.uTextScale.value = textScale;
    }

    material.uniforms.uProgress.value = progressRef.current;
    material.uniforms.uTextMix.value = textMixRef.current;
    material.uniforms.uTime.value = state.clock.elapsedTime;
    material.uniforms.uFocusDim.value = focusDimRef.current;
    material.uniforms.uAttractorActive.value = attractorActiveRef.current;
    material.uniforms.uAttractorPos.value.copy(attractorPosRef.current);
    material.uniforms.uAttractorVel.value.copy(attractorVelRef.current);
  });

  return (
    <group>
      <points ref={pointsRef} geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />
      <FingerStreamParticles
        activeRef={attractorActiveRef}
        posRef={attractorPosRef}
        velRef={attractorVelRef}
      />
    </group>
  );
});
