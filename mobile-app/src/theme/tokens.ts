/**
 * Tokens do sistema Vantage (skin ui-diretor) + medidas Material Design 3.
 * Cores convertidas fielmente dos valores OKLCH do Vantage (steel):
 * paper: oklch(13.5% 0.012 235), accent: oklch(89% 0.19 126).
 */
export const colors = {
  paper: "#070b10",
  paper2: "#10151c",
  paper3: "#181e27",
  ink: "#eef1f4",
  ink2: "#c2cad2",
  muted: "#8c97a4",
  rule: "#262d37",
  rule2: "#37414f",
  accent: "#c5f34b",
  accentHi: "#d4f973",
  accentInk: "#131c05",
  accentTint: "rgba(197, 243, 75, 0.12)",
  danger: "#f26b6b",
  dangerTint: "rgba(242, 107, 107, 0.14)",
  topLight: "rgba(238, 241, 244, 0.08)",
} as const;

export const space = {
  0: 0,
  2: 2,
  4: 4,
  6: 6,
  8: 8,
  12: 12,
  16: 16,
  20: 20,
  24: 24,
  32: 32,
  40: 40,
  48: 48,
} as const;

export const radius = {
  0: 0,
  4: 4,
  8: 8,
  12: 12,
  16: 16,
  20: 20,
  28: 28,
  pill: 999,
} as const;

export const typeScale = {
  headlineLarge: { fontSize: 32, lineHeight: 40, fontWeight: "400" as const },
  headlineSmall: { fontSize: 24, lineHeight: 32, fontWeight: "400" as const },
  titleLarge: { fontSize: 22, lineHeight: 28, fontWeight: "400" as const },
  titleMedium: { fontSize: 16, lineHeight: 24, fontWeight: "500" as const },
  titleSmall: { fontSize: 14, lineHeight: 20, fontWeight: "500" as const },
  bodyLarge: { fontSize: 16, lineHeight: 24, fontWeight: "400" as const },
  bodyMedium: { fontSize: 14, lineHeight: 20, fontWeight: "400" as const },
  bodySmall: { fontSize: 12, lineHeight: 16, fontWeight: "400" as const },
  labelLarge: { fontSize: 14, lineHeight: 20, fontWeight: "500" as const },
  labelMedium: { fontSize: 12, lineHeight: 16, fontWeight: "500" as const },
  labelSmall: { fontSize: 11, lineHeight: 16, fontWeight: "500" as const },
} as const;
