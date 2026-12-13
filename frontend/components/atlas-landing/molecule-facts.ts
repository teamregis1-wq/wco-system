/**
 * Methyl oleate (C19H36O2) as a heavy-atom skeleton: C1 (carbonyl) … C18 in a zig-zag with the cis kink at
 * the C9=C10 double bond, then the ester oxygens and the methyl carbon. Plain math so the 2D fallback can use
 * it without three.js. A schematic for orientation, not a computed conformation.
 */
export type Part = "chain" | "double" | "ester";
type V = [number, number, number];
export interface Atom { p: V; el: "C" | "O"; part: Part }
export interface Bond { a: number; b: number; order: 1 | 2; part: Part }

function build() {
  const atoms: Atom[] = [], bonds: Bond[] = [];
  const L = 1.5;
  let heading = 0, x = 0, y = 0;
  for (let i = 1; i <= 18; i++) {
    atoms.push({ p: [x, y, Math.sin(i * 0.55) * 0.45], el: "C", part: i === 9 || i === 10 ? "double" : "chain" });
    if (i > 1) bonds.push({ a: i - 2, b: i - 1, order: i === 10 ? 2 : 1, part: i === 10 ? "double" : "chain" });
    const zig = (i % 2 ? 1 : -1) * (Math.PI / 6);
    if (i === 10) heading += 1.0; // cis kink
    x += Math.cos(heading + zig) * L; y += Math.sin(heading + zig) * L;
  }
  const [c1, c2] = [atoms[0].p, atoms[1].p];
  const bl = Math.hypot(c1[0] - c2[0], c1[1] - c2[1]);
  const back: [number, number] = [(c1[0] - c2[0]) / bl, (c1[1] - c2[1]) / bl];
  const rot = (a: number, len: number, from: V): V =>
    [from[0] + (back[0] * Math.cos(a) - back[1] * Math.sin(a)) * len, from[1] + (back[0] * Math.sin(a) + back[1] * Math.cos(a)) * len, from[2]];
  const oD = rot(1.05, 1.25, c1), oS = rot(-1.05, 1.38, c1), cM = rot(0, 1.45, oS);
  atoms[0].part = "ester";
  const base = atoms.length;
  atoms.push({ p: oD, el: "O", part: "ester" }, { p: oS, el: "O", part: "ester" }, { p: cM, el: "C", part: "ester" });
  bonds.push({ a: 0, b: base, order: 2, part: "ester" }, { a: 0, b: base + 1, order: 1, part: "ester" }, { a: base + 1, b: base + 2, order: 1, part: "ester" });
  const n = atoms.length;
  const c = atoms.reduce((s, a) => [s[0] + a.p[0] / n, s[1] + a.p[1] / n, s[2] + a.p[2] / n] as V, [0, 0, 0] as V);
  atoms.forEach(a => { a.p = [a.p[0] - c[0], a.p[1] - c[1], a.p[2] - c[2]]; });
  const radius = Math.max(...atoms.map(a => Math.hypot(...a.p)));
  return { atoms, bonds, radius };
}

export const SKELETON = build();

export const MOLECULE_FACTS = {
  name: "Methyl oleate",
  formula: "C19H36O2",
  parts: [
    { id: "ester" as Part, label: "Methyl ester head" },
    { id: "double" as Part, label: "cis C=C double bond" },
    { id: "chain" as Part, label: "Carbon chain" },
  ],
};
