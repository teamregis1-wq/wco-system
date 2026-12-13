"use client";

/**
 * About scene: a drop of used cooking oil that becomes a green energy orb. The drop is a lathe (teardrop
 * profile) with a sphere morph target on the same vertices, so the transformation is one continuous surface;
 * three rings and an inner light arrive with it. The drop leans towards the pointer and floats. An
 * illustration of the research's premise (WCO as a biodiesel feedstock), not data.
 */
import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { AL } from "./palette";

interface Props { active: boolean; reduce: boolean; energy: boolean; onToggle: () => void }

export default function Droplet(props: Props) {
  return (
    <Canvas
      className="al-canvas"
      dpr={[1, 1.75]}
      flat
      gl={{ antialias: true, alpha: true }}
      camera={{ fov: 32, position: [0, 0.1, 6.2] }}
      frameloop={props.active && !props.reduce ? "always" : "demand"}
      aria-hidden="true"
    >
      <Scene {...props} />
    </Canvas>
  );
}

function useEnvironment() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => { scene.environment = null; env.dispose(); pm.dispose(); };
  }, [gl, scene]);
}

function dropGeometry() {
  const pts: THREE.Vector2[] = [];
  const N = 72;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI;
    const x = Math.sin(a) * Math.pow(Math.sin(a / 2), 1.15) * 1.02;
    const y = Math.cos(a) * 1.32;
    pts.push(new THREE.Vector2(Math.max(x, 0.0001), y));
  }
  // Lathe faces point outwards when the profile runs bottom to top.
  pts.reverse();
  const g = new THREE.LatheGeometry(pts, 112);
  // Morph target: every vertex pushed onto a sphere around the drop's centre of mass.
  const pos = g.getAttribute("position");
  const sphere = new Float32Array(pos.count * 3), normals = new Float32Array(pos.count * 3);
  const c = new THREE.Vector3(0, -0.22, 0), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).sub(c).normalize();
    normals.set([v.x, v.y, v.z], i * 3);
    v.multiplyScalar(0.98).add(c);
    sphere.set([v.x, v.y, v.z], i * 3);
  }
  g.morphAttributes.position = [new THREE.Float32BufferAttribute(sphere, 3)];
  g.morphAttributes.normal = [new THREE.Float32BufferAttribute(normals, 3)];
  return g;
}

const GOLD = new THREE.Color("#D68F14");
const GREEN = new THREE.Color("#1FA866");
const GOLD_E = new THREE.Color("#3D2300");
const GREEN_E = new THREE.Color("#3FCF6A");

function Scene({ reduce, energy, onToggle }: Props) {
  useEnvironment();
  const { invalidate } = useThree();
  const body = useRef<THREE.Mesh>(null);
  const rig = useRef<THREE.Group>(null);
  const rings = useRef<THREE.Group>(null);
  const glow = useRef<THREE.PointLight>(null);
  const mix = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });
  const geo = useMemo(dropGeometry, []);
  const mat = useMemo(() => new THREE.MeshPhysicalMaterial({
    color: GOLD, roughness: 0.14, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04,
    emissive: GOLD_E, emissiveIntensity: 0.5, envMapIntensity: 0.5,
  }), []);
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: AL.lime, transparent: true, opacity: 0 }), []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); ringMat.dispose(); }, [geo, mat, ringMat]);
  useEffect(() => { invalidate(); }, [energy, invalidate]);

  useFrame((state, dt) => {
    const t = reduce ? 0 : state.clock.elapsedTime;
    mix.current += ((energy ? 1 : 0) - mix.current) * (reduce ? 1 : 1 - Math.exp(-dt * 3.2));
    const m = mix.current;
    // ease-in-out on the morph so the drop rounds off before it lights up
    const e = m * m * (3 - 2 * m);
    if (body.current?.morphTargetInfluences) body.current.morphTargetInfluences[0] = e;
    mat.color.copy(GOLD).lerp(GREEN, e);
    mat.emissive.copy(GOLD_E).lerp(GREEN_E, e);
    mat.emissiveIntensity = 0.5 + e * 0.35;
    mat.roughness = 0.14 + e * 0.08;
    ringMat.opacity = Math.max(0, (e - 0.35) / 0.65) * 0.85;
    if (rings.current) {
      const s = 0.55 + e * 0.5;
      rings.current.scale.setScalar(s);
      rings.current.children.forEach((r, i) => { r.rotation.z = t * (0.35 + i * 0.22) * (i % 2 ? -1 : 1); });
      rings.current.visible = e > 0.02;
    }
    if (glow.current) glow.current.intensity = e * 14;
    if (rig.current) {
      const p = pointer.current;
      rig.current.rotation.y += ((reduce ? 0 : p.x * 0.5) + t * 0.25 - rig.current.rotation.y) * (reduce ? 1 : 1 - Math.exp(-dt * 3));
      rig.current.rotation.x += ((reduce ? 0 : -p.y * 0.3) - rig.current.rotation.x) * (reduce ? 1 : 1 - Math.exp(-dt * 3));
      rig.current.position.y = reduce ? 0 : Math.sin(t * 1.1) * 0.08;
    }
  });

  return (
    <>
      <ambientLight intensity={0.25} />
      <directionalLight position={[3, 4, 5]} intensity={2.2} color="#FFF4D6" />
      <directionalLight position={[-4, -1, -3]} intensity={1.6} color={AL.emerald} />
      <group
        ref={rig}
        onPointerMove={e => { pointer.current.x = e.pointer.x; pointer.current.y = e.pointer.y; if (reduce) invalidate(); }}
        onPointerOut={() => { pointer.current.x = 0; pointer.current.y = 0; }}
        onClick={onToggle}
      >
        <mesh ref={body} geometry={geo} material={mat} position={[0, 0.2, 0]} morphTargetInfluences={[0]} />
        <pointLight ref={glow} position={[0, 0, 0]} color={AL.lime} intensity={0} distance={6} />
        <group ref={rings} position={[0, -0.02, 0]}>
          {[0, 1, 2].map(i => (
            <mesh key={i} material={ringMat} rotation={[Math.PI / 2 + i * 0.62, i * 0.9, 0]}>
              <torusGeometry args={[1.32 + i * 0.13, 0.012, 8, 160]} />
            </mesh>
          ))}
        </group>
      </group>
    </>
  );
}
