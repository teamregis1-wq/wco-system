/**
 * Landing palette (night plate). Type colours are the workspace's marker colours (lib/ui/tokens classColor:
 * restaurant yellow, fast food green, fried food blue) brightened to read on the dark ground, so a visitor
 * meets the same coding after signing in.
 */
export const AL = {
  night: "#06140F",
  night2: "#0B231B",
  forest: "#123D32",
  emerald: "#2FBF7A",
  lime: "#C5F24A",
  gold: "#F2C94C",
  ink: "#E8F3EC",
} as const;

export const TYPE_COLOR = ["#F2C94C", "#5AD98F", "#6FB1E8"] as const; // restaurant, fast_food, fried_food
