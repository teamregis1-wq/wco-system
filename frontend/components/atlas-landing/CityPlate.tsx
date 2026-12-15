"use client";

/**
 * Hero scene: Batangas City as a tilted night plate. Esri World Imagery (49 tiles at z14, the whole city) duotoned
 * forest to lime in a shader, hex columns counting registry establishments per ~400 m cell (height scaled to the
 * busiest cell), and one glowing point for each of the 368 establishments in its type colour. Pointer tilts the camera, scrolling pulls it down over the city, the type
 * filters dim the other types and re-count the columns. Catalog locations only; no WCO quantities.
 */
import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { HEX_CELLS, HEX_MAX, HEX_R, PLATE, SITE_LIST, TILES, TILE_URL, type Site } from "./geo";
import { AL, TYPE_COLOR } from "./palette";

export interface Pick { site: Site; x: number; y: number }
interface Props {
  active: boolean;
  reduce: boolean;
  /** Which types are lit (restaurant, fast_food, fried_food). */
  on: boolean[];
  onPick: (p: Pick | null) => void;
  onReady?: () => void;
}

export default function CityPlate(props: Props) {
  return (
    <Canvas
      className="al-canvas"
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      camera={{ fov: 34, near: 0.1, far: 90, position: [0, 7.6, 9.4] }}
      frameloop={props.active && !props.reduce ? "always" : "demand"}
      aria-hidden="true"
    >
      <Scene {...props} />
    </Canvas>
  );
}

const GROUND_VS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const GROUND_FS = /* glsl */ `
uniform sampler2D uMap; uniform float uHas; uniform float uTime;
varying vec2 vUv;
void main() {
  vec3 ground = vec3(0.024, 0.078, 0.059);
  vec3 forest = vec3(0.071, 0.239, 0.196);
  vec3 emerald = vec3(0.184, 0.749, 0.478);
  vec3 lime = vec3(0.773, 0.949, 0.290);
  float l = dot(texture2D(uMap, vUv).rgb, vec3(0.299, 0.587, 0.114));
  l = smoothstep(0.04, 0.78, l) * uHas;
  vec3 col = mix(ground, forest * 1.25, l);
  col = mix(col, emerald * 0.62, smoothstep(0.5, 0.95, l) * 0.55);
  col += lime * pow(l, 4.0) * 0.22;
  vec2 g = abs(fract(vUv * 30.0) - 0.5);
  col += emerald * smoothstep(0.47, 0.5, max(g.x, g.y)) * 0.07;
  float sweep = exp(-pow((vUv.y - fract(uTime * 0.035)) * 70.0, 2.0));
  col += lime * sweep * 0.10;
  float d = length((vUv - 0.5) * vec2(1.0, 0.92)) * 2.0;
  float a = smoothstep(1.0, 0.5, d);
  gl_FragColor = vec4(col, a);
}`;

const POINT_VS = /* glsl */ `
attribute vec3 aColor; attribute float aOn; attribute float aIdx;
uniform float uPx; uniform float uTime; uniform float uHover;
varying vec3 vColor; varying float vOn; varying float vHot;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float hot = 1.0 - step(0.5, abs(aIdx - uHover));
  float pulse = 1.0 + 0.14 * sin(uTime * 2.2 + aIdx * 1.7);
  gl_PointSize = uPx * mix(0.55, 1.0, aOn) * pulse * (1.0 + hot * 0.9) * (11.0 / -mv.z);
  vColor = aColor; vOn = aOn; vHot = hot;
}`;
const POINT_FS = /* glsl */ `
varying vec3 vColor; varying float vOn; varying float vHot;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float core = smoothstep(0.13, 0.04, d);
  float halo = smoothstep(0.5, 0.0, d); halo *= halo;
  float a = (core + halo * 0.75) * mix(0.14, 1.0, vOn);
  if (a < 0.01) discard;
  vec3 c = mix(vColor, vec3(1.0), core * (0.55 + vHot * 0.4));
  gl_FragColor = vec4(c * a, a);
}`;

const COL_LOW = new THREE.Color("#174F3E");
const COL_HIGH = new THREE.Color("#3FBF7F");
/** Column height per establishment: the busiest cell stands 1.5 units tall. */
const UNIT = 1.5 / HEX_MAX;

function Scene({ reduce, on, onPick, onReady }: Props) {
  const { camera, gl, size, invalidate } = useThree();
  const group = useRef<THREE.Group>(null);
  const cols = useRef<THREE.InstancedMesh>(null);
  const pointer = useRef({ x: 0, y: 0, sx: 0, sy: 0 });
  const scroll = useRef(0);
  const has = useRef({ target: 0, value: 0 });
  const heights = useRef<Float32Array>(new Float32Array(HEX_CELLS.length));
  const onRef = useRef(on);
  onRef.current = on;
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const wide = size.width / size.height > 1.15;

  /* Imagery: drawn tile by tile into one canvas texture; shown (faded in) once every tile has answered. */
  const tex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256 * TILES.n;
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 8;
    return t;
  }, []);
  useEffect(() => {
    const ctx = (tex.image as HTMLCanvasElement).getContext("2d");
    if (!ctx) return;
    let settled = 0, loaded = 0, alive = true;
    const total = TILES.n * TILES.n;
    const done = () => {
      if (!alive) return;
      settled++;
      if (settled === total) { if (loaded) { tex.needsUpdate = true; has.current.target = 1; } invalidate(); onReady?.(); }
    };
    for (let row = 0; row < TILES.n; row++) for (let col = 0; col < TILES.n; col++) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.onload = () => { if (!alive) return; ctx.drawImage(img, col * 256, row * 256); loaded++; done(); };
      img.onerror = done;
      img.src = TILE_URL(TILES.x0 + col, TILES.y0 + row);
    }
    return () => { alive = false; };
  }, [tex, invalidate, onReady]);
  useEffect(() => () => tex.dispose(), [tex]);

  const groundMat = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: GROUND_VS, fragmentShader: GROUND_FS, transparent: true, depthWrite: false,
    uniforms: { uMap: { value: tex }, uHas: { value: 0 }, uTime: { value: 0 } },
  }), [tex]);

  const points = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(SITE_LIST.length * 3), color = new Float32Array(SITE_LIST.length * 3);
    const onA = new Float32Array(SITE_LIST.length), idx = new Float32Array(SITE_LIST.length);
    const tc = TYPE_COLOR.map(c => new THREE.Color(c));
    SITE_LIST.forEach((s, i) => {
      pos.set([s.x, 0.04, s.z], i * 3);
      color.set([tc[s.t].r, tc[s.t].g, tc[s.t].b], i * 3);
      onA[i] = 1; idx[i] = i;
    });
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
    g.setAttribute("aOn", new THREE.BufferAttribute(onA, 1));
    g.setAttribute("aIdx", new THREE.BufferAttribute(idx, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: POINT_VS, fragmentShader: POINT_FS, transparent: true, depthWrite: false, depthTest: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPx: { value: 30 }, uTime: { value: 0 }, uHover: { value: -1 } },
    });
    return { g, m };
  }, []);
  useEffect(() => () => { points.g.dispose(); points.m.dispose(); groundMat.dispose(); }, [points, groundMat]);
  useEffect(() => { points.m.uniforms.uPx.value = 30 * Math.min(gl.getPixelRatio(), 1.75); }, [gl, points]);

  const colGeo = useMemo(() => {
    const g = new THREE.CylinderGeometry(HEX_R * 0.86, HEX_R * 0.86, 1, 6, 1);
    g.translate(0, 0.5, 0);
    return g;
  }, []);
  const colMat = useMemo(() => new THREE.MeshStandardMaterial({
    color: "#ffffff", roughness: 0.5, metalness: 0.05, transparent: true, opacity: 0.52, depthWrite: false,
    emissive: new THREE.Color(AL.emerald), emissiveIntensity: 0.08,
  }), []);
  useEffect(() => () => { colGeo.dispose(); colMat.dispose(); }, [colGeo, colMat]);

  // Pointer (camera tilt + picking) and scroll (camera descends over the city).
  useEffect(() => {
    const canvas = gl.domElement;
    const v = new THREE.Vector3();
    function move(e: PointerEvent) {
      pointer.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (e.clientY / window.innerHeight) * 2 - 1;
      if (reduce) invalidate();
      const r = canvas.getBoundingClientRect();
      if (e.target !== canvas || !group.current) { pickRef.current(null); points.m.uniforms.uHover.value = -1; return; }
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      let best: Site | null = null, bd = 18 * 18, bx = 0, by = 0;
      for (const s of SITE_LIST) {
        if (!onRef.current[s.t]) continue;
        v.set(s.x, 0.04, s.z).applyMatrix4(group.current.matrixWorld).project(camera);
        const sx = ((v.x + 1) / 2) * r.width, sy = ((1 - v.y) / 2) * r.height;
        const d = (sx - mx) ** 2 + (sy - my) ** 2;
        if (d < bd) { bd = d; best = s; bx = sx; by = sy; }
      }
      points.m.uniforms.uHover.value = best ? best.i : -1;
      pickRef.current(best ? { site: best, x: bx, y: by } : null);
      invalidate();
    }
    function leave() { points.m.uniforms.uHover.value = -1; pickRef.current(null); invalidate(); }
    function onScroll() { scroll.current = Math.min(1, window.scrollY / Math.max(1, window.innerHeight)); if (reduce) invalidate(); }
    window.addEventListener("pointermove", move, { passive: true });
    canvas.addEventListener("pointerleave", leave);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
      window.removeEventListener("scroll", onScroll);
    };
  }, [gl, camera, points, reduce, invalidate]);

  useEffect(() => { invalidate(); }, [on, wide, invalidate]);

  const look = useMemo(() => new THREE.Vector3(), []);
  const tmp = useMemo(() => ({ m: new THREE.Matrix4(), c: new THREE.Color(), q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3() }), []);
  useFrame((state, dt) => {
    const k = reduce ? 1 : 1 - Math.exp(-dt * 4);
    const t = reduce ? 0 : state.clock.elapsedTime;
    groundMat.uniforms.uTime.value = t;
    points.m.uniforms.uTime.value = t;

    // imagery fade-in
    const h = has.current;
    h.value += (h.target - h.value) * (reduce ? 1 : 1 - Math.exp(-dt * 1.6));
    groundMat.uniforms.uHas.value = h.value;

    // camera: pointer tilt (eased), scroll descent
    const p = pointer.current;
    p.sx += ((reduce ? 0 : p.x) - p.sx) * k;
    p.sy += ((reduce ? 0 : p.y) - p.sy) * k;
    const sc = scroll.current;
    if (wide) {
      camera.position.set(p.sx * 0.9, 7.6 - sc * 2.2 - p.sy * 0.45, 9.4 - sc * 3.4);
      look.set(0, 0, -0.4 - sc * 1.6);
    } else {
      // Portrait: look down more steeply so the city and its clusters read on a phone.
      camera.position.set(p.sx * 0.4, 11.2 - sc * 2.4, 4.6 - sc * 2);
      look.set(0, 0, -0.2 - sc * 1.2);
    }
    camera.lookAt(look);

    if (group.current) {
      group.current.position.x = wide ? 2.05 : 0.35;
      group.current.position.z = wide ? 0.2 : -0.2;
      group.current.rotation.y = -0.42 + (reduce ? 0 : Math.sin(t * 0.06) * 0.06);
    }

    // marker filter
    const onAttr = points.g.getAttribute("aOn") as THREE.BufferAttribute;
    let moved = false;
    for (let i = 0; i < SITE_LIST.length; i++) {
      const target = onRef.current[SITE_LIST[i].t] ? 1 : 0;
      const cur = onAttr.array[i] as number;
      if (Math.abs(cur - target) > 0.002) { (onAttr.array as Float32Array)[i] = cur + (target - cur) * (reduce ? 1 : 1 - Math.exp(-dt * 7)); moved = true; }
    }
    if (moved) onAttr.needsUpdate = true;

    // columns: establishments of the lit types per cell; they grow in on first frames
    const mesh = cols.current;
    if (mesh) {
      const hs = heights.current;
      const grow = reduce ? 1 : Math.min(1, state.clock.elapsedTime / 1.6);
      HEX_CELLS.forEach((c, i) => {
        const n = c.sites.reduce((a, s) => a + (onRef.current[SITE_LIST[s].t] ? 1 : 0), 0);
        const target = n * UNIT * (1 - (1 - grow) ** 3);
        hs[i] += (target - hs[i]) * (reduce ? 1 : 1 - Math.exp(-dt * 6));
        const y = Math.max(0.0001, hs[i]);
        tmp.p.set(c.x, 0, c.z); tmp.s.set(1, y, 1);
        tmp.m.compose(tmp.p, tmp.q, tmp.s);
        mesh.setMatrixAt(i, tmp.m);
        tmp.c.copy(COL_LOW).lerp(COL_HIGH, Math.min(1, y / (UNIT * HEX_MAX * 0.6)));
        mesh.setColorAt(i, tmp.c);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  });

  return (
    <>
      <ambientLight intensity={0.55} />
      <hemisphereLight args={[AL.lime, AL.night, 0.5]} />
      <directionalLight position={[-4, 9, 5]} intensity={1.4} color="#F4FFE0" />
      <group ref={group}>
        <mesh rotation={[-Math.PI / 2, 0, 0]} material={groundMat} renderOrder={0}>
          <planeGeometry args={[PLATE, PLATE, 1, 1]} />
        </mesh>
        <instancedMesh ref={cols} args={[colGeo, colMat, HEX_CELLS.length]} renderOrder={1} />
        <points geometry={points.g} material={points.m} renderOrder={2} />
      </group>
    </>
  );
}
