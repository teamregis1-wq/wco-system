/**
 * Road-routing health, taken from the last routing response the app received
 * (ranking / route options / trip), so the status bar needs no extra request.
 * Dependency-free so lib/api.ts can import it without a cycle.
 */
export type RoutingState = "unknown" | "road" | "estimated" | "unavailable";
export type RoutingHealth = { state: RoutingState; at: number | null };

let value: RoutingHealth = { state: "unknown", at: null };
const subs = new Set<() => void>();

export function reportRouting(state: RoutingState) {
  value = { state, at: Date.now() };
  subs.forEach(s => s());
}
export const getRoutingHealth = () => value;
export function subscribeRoutingHealth(fn: () => void) {
  subs.add(fn);
  return () => { subs.delete(fn); };
}
