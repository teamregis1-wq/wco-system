/**
 * One icon set (lucide-react) at one stroke weight. Use these sizes everywhere
 * so icons read as a single family: <Icon size={ICON.md} strokeWidth={ICON.stroke} />.
 */
import type { LucideIcon } from "lucide-react";

export const ICON = { sm: 14, md: 16, lg: 20, stroke: 1.75 } as const;

export type IconType = LucideIcon;
