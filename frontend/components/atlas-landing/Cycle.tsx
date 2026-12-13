"use client";

/**
 * How-it-works scene: the six stages on a tilted ring, oil flowing round it as particles. The chosen stage
 * turns to the front and lights; the CHEMCAD node is gold, a simulation of the oil rather than a workspace
 * analysis. Node labels are DOM elements owned by the page (passed in) and positioned here each frame.
 */
import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { STAGES } from "./cycle-data";
import { AL } from "./palette";

interface Props {
  active: boolean;
  reduce: boolean;
  current: number;
  onSelect: (i: number) => void;
  labels: React.MutableRefObject<(HTMLElement | null)[]>;
}

const R = 2.5;
const FLOW = 140;
const angleOf = (i: number) => (i / STAGES.length) * Math.PI * 2;

export default function Cycle(props: Props) {
  return (
    <Canvas
      className="al-canvas"
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: true }}
      camera={{ fov: 34, position: [0, 4.4, 9.8] }}
      frameloop={props.active ? "always" : "never"}
      aria-hidden="true"
    >
      <Scene {...props} />
    </Canvas>
  );
}

function Scene({ reduce, current, onSelect, labels }: Props) {
  const { camera, size } = useThree();
  const ring = useRef<THREE.Group>(null);
  const nodes = useRef<(THREE.Mesh | null)[]>([]);
  const rot = useRef(0);

  // Frame the ring; narrow stages pull the camera back so the whole ring and its labels fit.
  useEffect(() => {
    const k = Math.max(1, 1.55 / (size.width / size.height));
    camera.position.set(0, 4.1 * k, 8.4 * k);
    camera.lookAt(0, -0.55, 0);
  }, [camera, size.width, size.height]);

  // One silhouette per stage: drop, record card, map pin, forecast crystal, route loop, flask-cell.
  const geos = useMemo(() => {
    const drop = new THREE.SphereGeometry(0.27, 28, 20); drop.scale(1, 1.3, 1);
    const card = new THREE.BoxGeometry(0.5, 0.36, 0.07);
    const pin = new THREE.ConeGeometry(0.24, 0.52, 24); pin.rotateX(Math.PI);
    const crystal = new THREE.OctahedronGeometry(0.32);
    const loop = new THREE.TorusGeometry(0.22, 0.075, 14, 40);
    const cell = new THREE.IcosahedronGeometry(0.32, 1);
    return [drop, card, pin, crystal, loop, cell];
  }, []);
  useEffect(() => () => geos.forEach(g => g.dispose()), [geos]);

  const flow = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(FLOW * 3), phase = new Float32Array(FLOW);
    for (let i = 0; i < FLOW; i++) phase[i] = Math.random();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: AL.gold, size: 0.07, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    return { g, m, phase };
  }, []);
  const mats = useMemo(() => STAGES.map((s, i) => new THREE.MeshStandardMaterial({
    color: s.id === "chemcad" ? AL.gold : AL.emerald, emissive: s.id === "chemcad" ? AL.gold : AL.emerald,
    emissiveIntensity: 0.3, roughness: 0.35, metalness: 0.2, flatShading: s.id === "chemcad", transparent: true, opacity: i === 0 ? 1 : 0.95,
  })), []);
  useEffect(() => () => { flow.g.dispose(); flow.m.dispose(); mats.forEach(m => m.dispose()); }, [flow, mats]);

  const v = useMemo(() => new THREE.Vector3(), []);
  const lime = useMemo(() => new THREE.Color(AL.lime), []);
  const em = useMemo(() => new THREE.Color(AL.emerald), []);
  const gold = useMemo(() => new THREE.Color(AL.gold), []);

  useFrame((state, dt) => {
    const t = reduce ? 0 : state.clock.elapsedTime;
    // turn the chosen node to the front (shortest way round)
    let target = -angleOf(current);
    const d = Math.atan2(Math.sin(target - rot.current), Math.cos(target - rot.current));
    target = rot.current + d;
    rot.current += (target - rot.current) * (reduce ? 1 : 1 - Math.exp(-dt * 3.5));
    if (ring.current) ring.current.rotation.y = rot.current + (reduce ? 0 : Math.sin(t * 0.3) * 0.02);

    // particles: oil moving stage to stage (increasing angle), round to the CHEMCAD stage
    const pos = flow.g.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < FLOW; i++) {
      const a = (flow.phase[i] + t * 0.035) % 1;
      const th = a * Math.PI * 2;
      const wob = Math.sin(i * 12.9898) * 0.09;
      (pos.array as Float32Array).set([Math.sin(th) * (R + wob), Math.cos(i * 4.1) * 0.05, Math.cos(th) * (R + wob)], i * 3);
    }
    pos.needsUpdate = true;

    STAGES.forEach((s, i) => {
      const n = nodes.current[i];
      const on = i === current;
      if (n) {
        const sc = n.scale.x + ((on ? 1.45 : 1) - n.scale.x) * (reduce ? 1 : 1 - Math.exp(-dt * 6));
        n.scale.setScalar(sc);
        n.rotation.y = t * 0.4 + i;
        const m = mats[i];
        m.emissive.copy(s.id === "chemcad" ? gold : on ? lime : em);
        m.emissiveIntensity += ((on ? 1.1 : 0.28) - m.emissiveIntensity) * (reduce ? 1 : 1 - Math.exp(-dt * 6));
      }
      // label follows its node on screen; back-of-ring labels fade
      const el = labels.current[i];
      if (el && ring.current) {
        const a = angleOf(i) + ring.current.rotation.y;
        v.set(Math.sin(a) * (R + 0.5), 0.72, Math.cos(a) * (R + 0.5)).project(camera);
        const half = el.offsetWidth / 2 + 6;
        const x = Math.min(size.width - half, Math.max(half, ((v.x + 1) / 2) * size.width));
        const y = ((1 - v.y) / 2) * size.height;
        const depth = (Math.cos(a) + 1) / 2;
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
        el.style.opacity = String(0.66 + depth * 0.34);
        el.style.zIndex = String(Math.round(depth * 10));
      }
    });
  });

  return (
    <>
      <ambientLight intensity={0.5} />
      <directionalLight position={[3, 6, 4]} intensity={1.6} color="#F4FFE8" />
      <group ref={ring} position={[0, -0.2, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[R, 0.018, 8, 200]} />
          <meshBasicMaterial color={AL.emerald} transparent opacity={0.55} />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
          <ringGeometry args={[R - 0.9, R + 0.9, 96, 1]} />
          <meshBasicMaterial color={AL.forest} transparent opacity={0.35} side={THREE.DoubleSide} />
        </mesh>
        <points geometry={flow.g} material={flow.m} />
        {STAGES.map((s, i) => {
          const a = angleOf(i);
          return (
            <mesh
              key={s.id}
              ref={el => { nodes.current[i] = el; }}
              position={[Math.sin(a) * R, 0, Math.cos(a) * R]}
              material={mats[i]}
              onClick={e => { e.stopPropagation(); onSelect(i); }}
              onPointerOver={e => { e.stopPropagation(); document.body.style.cursor = "pointer"; }}
              onPointerOut={() => { document.body.style.cursor = ""; }}
              geometry={geos[i]}
            />
          );
        })}
      </group>
    </>
  );
}
