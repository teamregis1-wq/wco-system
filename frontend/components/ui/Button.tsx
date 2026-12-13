"use client";

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { ICON, type IconType } from "@/components/ui/icon";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: "sm" | "md";
  /** Leading icon (lucide). */
  icon?: IconType;
  /** Shows a spinner, disables the button and sets aria-busy. */
  loading?: boolean;
  children?: ReactNode;
}

function classes(variant: ButtonVariant, size: "sm" | "md", iconOnly: boolean, extra?: string) {
  return ["atlas-btn", variant !== "secondary" && `atlas-btn--${variant}`, size === "sm" && "atlas-btn--sm",
          iconOnly && "atlas-btn--icon", extra].filter(Boolean).join(" ");
}

/** Text button. Primary (emerald) is for the one main action in a context. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "secondary", size = "md", icon: Icon, loading = false, disabled, children, className, type = "button", ...rest },
  ref,
) {
  const iconSize = size === "sm" ? ICON.sm : ICON.md;
  return (
    <button ref={ref} type={type} className={classes(variant, size, false, className)}
      disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading
        ? <Loader2 size={iconSize} strokeWidth={ICON.stroke} className="atlas-spin" aria-hidden />
        : Icon && <Icon size={iconSize} strokeWidth={ICON.stroke} aria-hidden />}
      {children}
    </button>
  );
});

export interface IconButtonProps extends Omit<ButtonProps, "icon" | "children"> {
  icon: IconType;
  /** Required: becomes aria-label and the native tooltip. */
  label: string;
  /** For toggles: rendered as aria-pressed (mint selected state). */
  pressed?: boolean;
}

/** Square icon-only button; `label` is mandatory so it is never unlabelled. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, pressed, variant = "ghost", size = "md", loading, disabled, className, type = "button", title, ...rest },
  ref,
) {
  const iconSize = size === "sm" ? ICON.sm : ICON.md;
  return (
    <button ref={ref} type={type} className={classes(variant, size, true, className)}
      aria-label={label} title={title ?? label} aria-pressed={pressed}
      disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading
        ? <Loader2 size={iconSize} strokeWidth={ICON.stroke} className="atlas-spin" aria-hidden />
        : <Icon size={iconSize} strokeWidth={ICON.stroke} aria-hidden />}
    </button>
  );
});
