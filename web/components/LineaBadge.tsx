/** Circulo con la letra de la linea. El color del texto se elige para cumplir contraste AA. */
export function textoSobre(hex: string): string {
  const c = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // contraste con blanco vs. con negro (#171717, L ~ 0.0086)
  return (1.05 / (L + 0.05) >= (L + 0.05) / 0.0586) ? "#ffffff" : "#171717";
}

export default function LineaBadge({ linea, color, size = "md", titulo }: {
  linea: string; color: string; size?: "sm" | "md" | "lg"; titulo?: string;
}) {
  const dim = size === "sm" ? "h-5 min-w-5 text-[11px]" : size === "lg" ? "h-8 min-w-8 text-sm" : "h-6 min-w-6 text-xs";
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full px-1 font-bold leading-none ${dim}`}
      style={{ background: color, color: textoSobre(color) }}
      title={titulo}
      aria-hidden={titulo ? undefined : true}
    >
      {linea}
    </span>
  );
}
