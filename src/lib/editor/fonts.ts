const GENERIC_FONT_FAMILIES = new Set([
  "sans-serif",
  "serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
]);

const BUILT_IN_CSS_FONT_MAP: Record<string, string> = {
  inter: 'var(--font-inter), "Inter", sans-serif',
  geist: 'var(--font-geist-sans), "Geist", sans-serif',
  georgia: 'Georgia, "Times New Roman", serif',
  merriweather: 'var(--font-merriweather), "Merriweather", Georgia, serif',
  "playfair display":
    'var(--font-playfair-display), "Playfair Display", Georgia, serif',
  "jetbrains mono":
    'var(--font-jetbrains-mono), "JetBrains Mono", monospace',
  "sans-serif": "sans-serif",
  serif: "serif",
  monospace: "monospace",
};

/**
 * Resolves a stored `styles.fontFamily` value into a browser CSS `font-family`
 * string so Next.js-loaded built-in web fonts and `@font-face` / `FontFace`
 * custom fonts render accurately in the canvas preview and font picker.
 */
export function resolvePreviewFontFamily(fontFamily?: string | null): string {
  const trimmed = fontFamily?.trim();
  if (!trimmed) {
    return "sans-serif";
  }

  const lower = trimmed.toLowerCase();
  if (lower in BUILT_IN_CSS_FONT_MAP) {
    return BUILT_IN_CSS_FONT_MAP[lower];
  }

  if (GENERIC_FONT_FAMILIES.has(lower)) {
    return lower;
  }

  const escaped = trimmed.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
  return `"${escaped}", var(--font-inter), sans-serif`;
}
