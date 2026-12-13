/**
 * Establishment class presentation: icon, monogram tint, label.
 * Icons speed up recognition only (lucide, stroke 1.75):
 *   fast food → utensils · restaurant → coffee · fried food → drumstick
 */
import { Coffee, Drumstick, Store, Utensils } from "lucide-react";
import type { IconType } from "@/components/ui/icon";
import { classColor, classInk, classLabel } from "@/lib/ui/tokens";

export const classIcon: Record<string, IconType> = {
  fast_food: Utensils,
  restaurant: Coffee,
  fried_food: Drumstick,
};

export function iconFor(type: string): IconType {
  return classIcon[type] ?? Store;
}

/** Two letters from the first two words of a name ("Cafe Lucia" → "CL"). */
export function monogram(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  const letters = (words.length >= 2 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2));
  return letters.toUpperCase();
}

/** Monogram tile colours for a class: tinted fill, class-coloured letters. */
/** Solid type colour with the AA ink used on the map discs (white; dark ink on orange). */
export function monogramStyle(type: string): { background: string; color: string } {
  return { background: classColor[type] ?? "#4F5D55", color: classInk[type] ?? "#FFFFFF" };
}

export const labelFor = (type: string) => classLabel[type] ?? type;
