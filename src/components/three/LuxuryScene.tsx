import { memo, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls, Sparkles } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { GestureState, PolaroidPhotoMeta, TreeMode } from '../../types/tree';
import { detectSoftwareGl, mulberry32, TREE_BASE_Y, TREE_CENTER_Y } from '../../utils/treeMath';
import { FoliageSystem } from './FoliageSystem';
import { OrnamentInstances } from './OrnamentInstances';
import { PolaroidOrnaments } from './PolaroidOrnaments';

interface LuxurySceneProps {
  mode: TreeMode;
  photos: PolaroidPhotoMeta[];
  focusedPhotoId: number | null;
  textActive: boolean;
  gestureRef: React.MutableRefObject<GestureState>;
  handDetected: boolean;
  cameraResetTrigger: number;
  onSelectPhoto: (photo: PolaroidPhotoMeta | null) => void;
  onClearFocus: () => void;
  onPolaroidReturnComplete?: () => void;
}

const TARGET_CENTER = new THREE.Vector3(0, TREE_CENTER_Y - 0.15, 0);
const DEFAULT_CAM_POS = new THREE.Vector3(0, 4, 20);
const _desiredCamPos = new THREE.Vector3();

const CameraRig = memo(function CameraRig({
  gestureRef,
  handDetected,
  resetTrigger,
  hasFocus,
  textActive,
}: {
  gestureRef: React.MutableRefObject<GestureState>;
  handDetected: boolean;
  resetTrigger: number;
  hasFocus: boolean;
  textActive: boolean;
}) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const { camera } = useThree();
  const prevResetRef = useRef(resetTrigger);
  const resettingRef = useRef(false);
  const currentAzimuthOffset = useRef(0);
  const currentPolarOffset = useRef(0);
  const currentRadiusRef = useRef(20.0);

  useEffect(() => {
    if (resetTrigger !== prevResetRef.current) {
      prevResetRef.current = resetTrigger;
      resettingRef.current = true;
    }
  }, [resetTrigger]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const controls = controlsRef.current;

    if (resettingRef.current) {
      camera.position.lerp(DEFAULT_CAM_POS, 1 - Math.exp(-4.5 * dt));
      currentRadiusRef.current = camera.position.distanceTo(TARGET_CENTER);
      if (controls) {
        controls.target.lerp(TARGET_CENTER, 1 - Math.exp(-4.5 * dt));
        controls.update();
      }
      if (camera.position.distanceTo(DEFAULT_CAM_POS) < 0.05) {
        camera.position.copy(DEFAULT_CAM_POS);
        currentRadiusRef.current = 20.0;
        resettingRef.current = false;
      }
      return;
    }

    if (textActive) {
      currentAzimuthOffset.current = THREE.MathUtils.damp(currentAzimuthOffset.current, 0, 3.2, dt);
      currentPolarOffset.current = THREE.MathUtils.damp(currentPolarOffset.current, 0, 3.2, dt);
      currentRadiusRef.current = THREE.MathUtils.damp(currentRadiusRef.current, 20.5, 3.2, dt);

      const phi = Math.PI / 2 - 0.06;
      const theta = currentAzimuthOffset.current;
      const r = currentRadiusRef.current;
      _desiredCamPos.set(
        TARGET_CENTER.x + r * Math.sin(phi) * Math.sin(theta),
        TARGET_CENTER.y + r * Math.cos(phi),
        TARGET_CENTER.z + r * Math.sin(phi) * Math.cos(theta)
      );
      camera.position.lerp(_desiredCamPos, 1 - Math.exp(-4.2 * dt));
      if (controls) {
        controls.target.copy(TARGET_CENTER);
        controls.update();
      }
      return;
    }

    const gState = gestureRef.current;
    const canHandFollow =
      gState.enabled &&
      gState.handDetected &&
      !gState.isPinching &&
      !hasFocus &&
      gState.gesture !== 'POINT';

    if (canHandFollow) {
      const targetAzimuth = gState.handX * 1.45;
      const targetPolar = gState.handY * 0.34;
      const deadDepth = Math.abs(gState.handDepth) < 0.08 ? 0 : gState.handDepth;
      const targetRadius = THREE.MathUtils.clamp(20.0 - deadDepth * 6.8, 11.5, 29.0);

      currentAzimuthOffset.current = THREE.MathUtils.damp(
        currentAzimuthOffset.current,
        targetAzimuth,
        3.4,
        dt
      );
      currentPolarOffset.current = THREE.MathUtils.damp(
        currentPolarOffset.current,
        targetPolar,
        3.4,
        dt
      );
      currentRadiusRef.current = THREE.MathUtils.damp(
        currentRadiusRef.current,
        targetRadius,
        2.6,
        dt
      );

      const safeRadius = currentRadiusRef.current;
      const theta = currentAzimuthOffset.current;
      const phi = THREE.MathUtils.clamp(
        Math.PI / 2 - 0.08 + currentPolarOffset.current,
        0.55,
        Math.PI * 0.56
      );

      _desiredCamPos.set(
        TARGET_CENTER.x + safeRadius * Math.sin(phi) * Math.sin(theta),
        TARGET_CENTER.y + safeRadius * Math.cos(phi),
        TARGET_CENTER.z + safeRadius * Math.sin(phi) * Math.cos(theta)
      );

      camera.position.lerp(_desiredCamPos, 1 - Math.exp(-4.5 * dt));
      if (controls) {
        controls.target.copy(TARGET_CENTER);
        controls.update();
      }
    } else {
      currentRadiusRef.current = camera.position.distanceTo(TARGET_CENTER);
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      target={[0, TREE_CENTER_Y - 0.15, 0]}
      enableDamping
      dampingFactor={0.055}
      enablePan={false}
      minDistance={9}
      maxDistance={34}
      minPolarAngle={0.45}
      maxPolarAngle={Math.PI * 0.56}
      autoRotate={!handDetected && !hasFocus && !textActive}
      autoRotateSpeed={0.35}
      onStart={() => {
        resettingRef.current = false;
      }}
    />
  );
});

const LobbyEnvironment = memo(function LobbyEnvironment() {
  return (
    <Environment resolution={128} frames={1}>
      <color attach="background" args={['#020916']} />
      <Lightformer
        form="ring"
        intensity={2.8}
        color="#ffe194"
        scale={[14, 14, 1]}
        position={[0, 12, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      />
      <Lightformer
        form="circle"
        intensity={2.1}
        color="#fff0c2"
        scale={[6, 6, 1]}
        position={[0, 14, 0]}
        rotation={[Math.PI / 2, 0, 0]}
      />
      <Lightformer
        form="rect"
        intensity={1.65}
        color="#ffd485"
        scale={[6, 14, 1]}
        position={[-12, 5, 4]}
        rotation={[0, Math.PI / 2.4, 0]}
      />
      <Lightformer
        form="rect"
        intensity={1.65}
        color="#ffcf7a"
        scale={[6, 14, 1]}
        position={[12, 5, 4]}
        rotation={[0, -Math.PI / 2.4, 0]}
      />
      <Lightformer
        form="rect"
        intensity={1.25}
        color="#38bdf8"
        scale={[14, 6, 1]}
        position={[0, 6, -14]}
      />
      <Lightformer
        form="rect"
        intensity={1.1}
        color="#ffe8b3"
        scale={[8, 4, 1]}
        position={[0, 4, 14]}
        rotation={[0, Math.PI, 0]}
      />
      <Lightformer
        form="rect"
        intensity={0.55}
        color="#062e20"
        scale={[22, 22, 1]}
        position={[0, -6, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      />
    </Environment>
  );
});

const AURORA_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const AURORA_FRAG = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    vec2 uv = vUv;
    float edgeMask = smoothstep(0.0, 0.25, uv.x) * smoothstep(1.0, 0.75, uv.x);
    float verticalMask = smoothstep(0.08, 0.48, uv.y) * smoothstep(1.0, 0.62, uv.y);

    float wave1 = sin(uv.x * 5.2 + uTime * 0.18 + noise(vec2(uv.x * 2.5, uTime * 0.08)) * 2.4);
    float band1 = exp(-pow((uv.y - (0.56 + wave1 * 0.11)) * 7.5, 2.0));

    float wave2 = cos(uv.x * 3.8 - uTime * 0.14 + noise(vec2(uv.x * 3.1 + 4.0, uTime * 0.06)) * 2.1);
    float band2 = exp(-pow((uv.y - (0.68 + wave2 * 0.09)) * 9.0, 2.0));

    float curtain = 0.55 + 0.45 * noise(vec2(uv.x * 11.0 - uTime * 0.12, uv.y * 2.0));

    vec3 emeraldAurora = vec3(0.04, 0.48, 0.36);
    vec3 sapphireAurora = vec3(0.07, 0.26, 0.58);
    vec3 tealGlow = vec3(0.08, 0.56, 0.52);

    vec3 col = emeraldAurora * band1 * 0.75 + mix(sapphireAurora, tealGlow, curtain) * band2 * 0.65;
    float alpha = (band1 * 0.32 + band2 * 0.24) * curtain * edgeMask * verticalMask;

    gl_FragColor = vec4(col, alpha);
  }
`;

/**
 * Deep midnight navy sky with shimmering northern aurora ribbons + crisp distant starfield.
 */
const AuroraNightBackdrop = memo(function AuroraNightBackdrop() {
  const auroraMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
        },
        vertexShader: AURORA_VERT,
        fragmentShader: AURORA_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    []
  );

  const starGeo = useMemo(() => {
    const rand = mulberry32(314159);
    const count = 480;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rand() - 0.5) * 90;
      pos[i * 3 + 1] = -6 + rand() * 42;
      pos[i * 3 + 2] = -18 - rand() * 28;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      auroraMat.dispose();
      starGeo.dispose();
    };
  }, [auroraMat, starGeo]);

  useFrame((state) => {
    auroraMat.uniforms.uTime.value = state.clock.elapsedTime;
  });

  return (
    <group>
      {/* Northern Aurora Ribbons arched high across the deep blue night sky */}
      <mesh position={[0, 10.5, -26]} material={auroraMat}>
        <planeGeometry args={[64, 24]} />
      </mesh>
      <mesh position={[-6, 12.0, -29]} rotation={[0, 0.14, 0.06]} material={auroraMat}>
        <planeGeometry args={[52, 18]} />
      </mesh>

      {/* Distant Starfield */}
      <points geometry={starGeo}>
        <pointsMaterial
          color="#cbd5e1"
          size={0.11}
          transparent
          opacity={0.55}
          depthWrite={false}
          sizeAttenuation
        />
      </points>
    </group>
  );
});

/**
 * Crystalline 6-point snowflake particles drifting gracefully across the night sky.
 */
const SnowflakeParticles = memo(function SnowflakeParticles() {
  const count = 150;
  const pointsRef = useRef<THREE.Points>(null);

  const snowflakeTex = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.translate(32, 32);
      ctx.strokeStyle = 'rgba(235, 245, 255, 0.92)';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -24);
        ctx.moveTo(0, -14);
        ctx.lineTo(-5, -19);
        ctx.moveTo(0, -14);
        ctx.lineTo(5, -19);
        ctx.stroke();
        ctx.restore();
      }
      const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 28);
      glow.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
      glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);

  const { geometry, speeds } = useMemo(() => {
    const rand = mulberry32(8882026);
    const pos = new Float32Array(count * 3);
    const spd = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rand() - 0.5) * 38;
      pos[i * 3 + 1] = -3 + rand() * 23;
      pos[i * 3 + 2] = (rand() - 0.5) * 30;
      spd[i] = 0.42 + rand() * 0.85;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return { geometry: geo, speeds: spd };
  }, []);

  useEffect(() => {
    return () => {
      geometry.dispose();
      snowflakeTex.dispose();
    };
  }, [geometry, snowflakeTex]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const attr = geometry.attributes.position as THREE.BufferAttribute;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      let y = attr.getY(i) - speeds[i] * dt;
      if (y < -3.2) y = 20;
      attr.setY(i, y);
      attr.setX(i, attr.getX(i) + Math.sin(t * 0.65 + i) * 0.005);
    }
    attr.needsUpdate = true;
  });

  return (
    <points ref={pointsRef} geometry={geometry} frustumCulled={false}>
      <pointsMaterial
        map={snowflakeTex}
        size={0.22}
        transparent
        opacity={0.42}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        sizeAttenuation
      />
    </points>
  );
});

const BallroomFloor = memo(function BallroomFloor() {
  const floorY = TREE_BASE_Y - 0.98;
  const radialTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(128, 128, 6, 128, 128, 128);
      grad.addColorStop(0, 'rgba(212, 175, 55, 0.28)');
      grad.addColorStop(0.28, 'rgba(10, 32, 62, 0.72)');
      grad.addColorStop(0.65, 'rgba(4, 15, 34, 0.55)');
      grad.addColorStop(1, 'rgba(2, 9, 22, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 256);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }, []);

  useEffect(() => {
    return () => {
      radialTexture.dispose();
    };
  }, [radialTexture]);

  return (
    <group position={[0, floorY, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[28, 48]} />
        <meshStandardMaterial
          map={radialTexture}
          transparent
          roughness={0.26}
          metalness={0.3}
          envMapIntensity={0.75}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
        <ringGeometry args={[4.85, 4.95, 64]} />
        <meshStandardMaterial
          color="#e5c158"
          emissive="#b88e28"
          emissiveIntensity={0.45}
          metalness={0.94}
          roughness={0.2}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
        <ringGeometry args={[7.4, 7.46, 64]} />
        <meshStandardMaterial
          color="#6e571b"
          metalness={0.9}
          roughness={0.25}
          transparent
          opacity={0.45}
        />
      </mesh>
    </group>
  );
});

export function LuxuryScene({
  mode,
  photos,
  focusedPhotoId,
  textActive,
  gestureRef,
  handDetected,
  cameraResetTrigger,
  onSelectPhoto,
  onClearFocus,
  onPolaroidReturnComplete,
}: LuxurySceneProps) {
  const isSoftwareGl = useMemo(() => detectSoftwareGl(), []);
  const [contextLost, setContextLost] = useState(false);

  if (contextLost) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#020916] text-center p-8">
        <div className="max-w-md border border-[#d4af37]/30 bg-[#051326] p-8 rounded-xl">
          <h2 className="font-display text-2xl text-[#f5e096]">WebGL 渲染上下文已中断</h2>
          <p className="mt-2 text-sm text-[#c8d4ce]">
            图形渲染上下文已重置，请点击恢复或刷新页面以继续查看 3D 圣诞树。
          </p>
          <button
            onClick={() => setContextLost(false)}
            className="mt-5 px-5 py-2.5 text-xs font-medium tracking-wide bg-[#d4af37] text-[#04140d] rounded-lg hover:bg-[#e5c354] transition-colors"
          >
            恢复 3D 视图
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full bg-[#020916]">
      <Canvas
        dpr={isSoftwareGl ? 1 : [1, 1.5]}
        camera={{ position: [0, 4, 20], fov: 45, near: 0.1, far: 150 }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 0.96,
        }}
        onPointerMissed={() => {
          if (focusedPhotoId !== null) onClearFocus();
        }}
        onCreated={({ gl }) => {
          const dom = gl.domElement;
          dom.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            setContextLost(true);
          });
          dom.addEventListener('webglcontextrestored', () => {
            setContextLost(false);
          });
        }}
      >
        <color attach="background" args={['#020916']} />
        <fogExp2 attach="fog" args={['#020916', 0.014]} />

        <Suspense fallback={null}>
          <LobbyEnvironment />

          <hemisphereLight args={['#1e3a6e', '#04120c', 0.52]} />
          <directionalLight position={[9, 15, 11]} intensity={1.85} color="#ffe5a3" />
          <directionalLight position={[-10, 8, -10]} intensity={0.95} color="#7dd3fc" />
          <pointLight
            position={[0, 4.5, 0]}
            intensity={mode === 'FORMED' ? 1.35 : 0.9}
            distance={14}
            decay={2}
            color="#ffcf6b"
          />

          <AuroraNightBackdrop />
          <SnowflakeParticles />
          <FoliageSystem
            mode={mode}
            gestureRef={gestureRef}
            textActive={textActive}
            hasFocusedPhoto={focusedPhotoId !== null}
            particleCount={24000}
          />
          <OrnamentInstances
            mode={mode}
            textActive={textActive}
            hasFocusedPhoto={focusedPhotoId !== null}
          />
          <PolaroidOrnaments
            mode={mode}
            photos={photos}
            focusedPhotoId={focusedPhotoId}
            textActive={textActive}
            onSelectPhoto={onSelectPhoto}
            onReturnComplete={onPolaroidReturnComplete}
          />

          <Sparkles
            count={64}
            scale={[24, 16, 24]}
            position={[0, 4, 0]}
            size={1.6}
            speed={0.3}
            opacity={0.35}
            color="#f5d46b"
          />

          <BallroomFloor />
          <CameraRig
            gestureRef={gestureRef}
            handDetected={handDetected}
            resetTrigger={cameraResetTrigger}
            hasFocus={focusedPhotoId !== null}
            textActive={textActive}
          />

          {!isSoftwareGl && (
            <EffectComposer multisampling={0}>
              <Bloom
                luminanceThreshold={0.9}
                intensity={0.38}
                resolutionScale={0.5}
                mipmapBlur
                radius={0.36}
              />
            </EffectComposer>
          )}
        </Suspense>
      </Canvas>
    </div>
  );
}
