"use client";

/**
 * Biodiesel molecule: methyl oleate (C19H36O2), one of the fatty-acid methyl esters biodiesel is made of.
 * Heavy atoms only (19 C, 2 O; hydrogens omitted), a zig-zag chain with the cis C9=C10 double bond's kink and
 * the methyl ester head. Drag (or arrow keys on the host) to rotate; it turns slowly on its own otherwise.
 * A schematic for orientation, not a computed conformation.
 */
import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { AL } from "./palette";
import { SKELETON, type Part } from "./molecule-facts";

interface Props { active: boolean; reduce: boolean; focus: Part | null; spin: React.MutableRefObject<{ x: number; y: number }> }
const MOLECULE = SKELETON;
const COLORS = { C: new THREE.Color("#C8D6CE"), O: new THREE.Color("#FF7A59") };
const PART_GLOW: Record<string, THREE.Color> = { double: new THREE.Color(AL.lime), ester: new THREE.Color(AL.gold), chain: new THREE.Color(AL.emerald) };

export default function Molecule(props: Props) {
  return (
    <Canvas
      className="al-canvas"
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: true }}
      camera={{ fov: 30, position: [0, 0, MOLECULE.radius * 4.6] }}
      frameloop={props.active ? "always" : "never"}
      aria-hidden="true"
    >
      <Scene {...props} />
    </Canvas>
  );
}

function Scene({ reduce, focus, spin }: Props) {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    return () => { scene.environment = null; env.dispose(); pm.dispose(); };
  }, [gl, scene]);
  const rig = useRef<THREE.Group>(null);
  const atomMesh = useRef<THREE.InstancedMesh>(null);
  const bondMesh = useRef<THREE.InstancedMesh>(null);

  const { atomGeo, bondGeo, atomMat, bondMat, bondList } = useMemo(() => {
    const bondList: { from: THREE.Vector3; to: THREE.Vector3; part: string }[] = [];
    for (const b of MOLECULE.bonds) {
      const A = new THREE.Vector3(...MOLECULE.atoms[b.a].p), B = new THREE.Vector3(...MOLECULE.atoms[b.b].p);
      if (b.order === 1) { bondList.push({ from: A, to: B, part: b.part }); continue; }
      const dir = B.clone().sub(A).normalize();
      const off = new THREE.Vector3(0, 0, 1).cross(dir).normalize().multiplyScalar(0.16);
      bondList.push({ from: A.clone().add(off), to: B.clone().add(off), part: b.part });
      bondList.push({ from: A.clone().sub(off), to: B.clone().sub(off), part: b.part });
    }
    return {
      atomGeo: new THREE.SphereGeometry(1, 32, 24),
      bondGeo: new THREE.CylinderGeometry(1, 1, 1, 14, 1),
      atomMat: new THREE.MeshPhysicalMaterial({ roughness: 0.28, metalness: 0.05, clearcoat: 0.6, emissive: "#ffffff", emissiveIntensity: 0 }),
      bondMat: new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.45, metalness: 0.1 }),
      bondList,
    };
  }, []);
  useEffect(() => () => { atomGeo.dispose(); bondGeo.dispose(); atomMat.dispose(); bondMat.dispose(); }, [atomGeo, bondGeo, atomMat, bondMat]);

  // Static placement; colours follow the focused part.
  useEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0);
    MOLECULE.atoms.forEach((a, i) => {
      const r = a.el === "O" ? 0.5 : 0.46;
      m.compose(new THREE.Vector3(...a.p), q.identity(), s.set(r, r, r));
      atomMesh.current?.setMatrixAt(i, m);
      c.copy(COLORS[a.el]);
      if (focus && a.part === focus) c.lerp(PART_GLOW[focus], 0.55);
      else if (focus) c.multiplyScalar(0.42);
      atomMesh.current?.setColorAt(i, c);
    });
    bondList.forEach((b, i) => {
      const mid = b.from.clone().add(b.to).multiplyScalar(0.5);
      const dir = b.to.clone().sub(b.from);
      q.setFromUnitVectors(up, dir.clone().normalize());
      m.compose(mid, q, s.set(0.11, dir.length(), 0.11));
      bondMesh.current?.setMatrixAt(i, m);
      c.set("#7F9A8C");
      if (focus && b.part === focus) c.copy(PART_GLOW[focus]);
      else if (focus) c.multiplyScalar(0.45);
      bondMesh.current?.setColorAt(i, c);
    });
    [atomMesh.current, bondMesh.current].forEach(mesh => {
      if (!mesh) return;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
    // instance colours may have been created just now: recompile so the shader reads them
    atomMat.needsUpdate = true; bondMat.needsUpdate = true;
    invalidate();
  }, [focus, bondList, atomMat, bondMat, invalidate]);

  useFrame((_, dt) => {
    const g = rig.current;
    if (!g) return;
    const sp = spin.current;
    g.rotation.y += sp.y;
    g.rotation.x = THREE.MathUtils.clamp(g.rotation.x + sp.x, -1.2, 1.2);
    // inertia, then a slow idle turn
    sp.x *= Math.exp(-dt * 4); sp.y *= Math.exp(-dt * 4);
    if (!reduce && Math.abs(sp.y) < 0.002) g.rotation.y += dt * 0.25;
  });

  return (
    <>
      <ambientLight intensity={0.35} />
      <directionalLight position={[4, 6, 8]} intensity={2} color="#F4FFE8" />
      <directionalLight position={[-6, -3, -4]} intensity={1.1} color={AL.emerald} />
      <group ref={rig} rotation={[0.35, -0.5, 0]}>
        <instancedMesh ref={atomMesh} args={[atomGeo, atomMat, MOLECULE.atoms.length]} />
        <instancedMesh ref={bondMesh} args={[bondGeo, bondMat, bondList.length]} />
      </group>
    </>
  );
}
