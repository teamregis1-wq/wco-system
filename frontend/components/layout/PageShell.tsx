import type { ReactNode, CSSProperties } from "react";
import { glass, greenGradient } from "@/lib/ui/theme";

interface Props {
  title:      string;
  subtitle?:  string;
  action?:    ReactNode;
  children:   ReactNode;
  maxWidth?:  number;
  noPadding?: boolean;
}

export default function PageShell({ title, subtitle, action, children, maxWidth = 1280, noPadding }: Props) {
  return (
    <div className={noPadding ? "wco-app-bg" : "wco-app-bg wco-page-pad"}
         style={{ minHeight: "100%", padding: noPadding ? 0 : 24 }}>
      <div style={{ maxWidth, margin: "0 auto" }}>
        {!noPadding && (
          <div className="wco-page-head" style={H.header}>
            <div>
              <h1 style={H.title}>{title}</h1>
              {subtitle && <p style={H.subtitle}>{subtitle}</p>}
            </div>
            {action && <div style={{ flexShrink: 0 }}>{action}</div>}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

// Shared inline styles for pages/dialogs that predate components/ui; values follow the design system
// (styles/design-system.css): 8 px control radius, 34 / 30 px control heights, green-tinted borders.
export const card: CSSProperties = {
  ...glass, borderRadius: 12, padding: 16,
};

export const primaryBtn: CSSProperties = {
  padding: "0 16px", minHeight: 34, borderRadius: 8, border: "1px solid #146B44",
  background: greenGradient, color: "white", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
  fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "inherit",
  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.22), 0 6px 14px -10px rgba(24,121,78,0.8)",
};

export const ghostBtn: CSSProperties = {
  padding: "0 12px", minHeight: 30, borderRadius: 8, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6,
  border: "1px solid rgba(18,61,50,0.22)", background: "#FFFFFF",
  color: "#123D32", fontWeight: 600, fontSize: 12, cursor: "pointer", fontFamily: "inherit",
};

export const input: CSSProperties = {
  width: "100%", minHeight: 34, padding: "6px 10px", borderRadius: 8,
  border: "1px solid rgba(18,61,50,0.22)", background: "#FFFFFF", fontSize: 13,
  outline: "none", boxSizing: "border-box",
  fontFamily: "inherit", color: "#202A25",
};

export const label: CSSProperties = {
  display: "block", fontSize: 12, fontWeight: 650, textTransform: "uppercase",
  color: "#4F5D55", marginBottom: 6, letterSpacing: "0.06em",
};

const H: Record<string, CSSProperties> = {
  header: {
    display: "flex", alignItems: "flex-start",
    justifyContent: "space-between", marginBottom: 24, gap: 16,
  },
  title: {
    fontSize: 28, fontWeight: 600, color: "#202A25",
    margin: "0 0 4px", letterSpacing: "-0.01em",
  },
  subtitle: { fontSize: 13, color: "#4F5D55", margin: 0, lineHeight: 1.5 },
};
