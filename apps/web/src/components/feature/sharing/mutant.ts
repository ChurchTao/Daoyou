// Mirror BeastPortrait's sRGB hueRotate, chroma mask and alpha composites.
// Use a pixel filter, since iOS may lack CanvasRenderingContext2D.filter.
export function mutantFilter(degrees: number) {
  const angle = (degrees * Math.PI) / 180;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return ({ data }: ImageData) => {
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      const a = data[i + 3] / 255,
        r = data[i] / 255,
        g = data[i + 1] / 255,
        b = data[i + 2] / 255;
      const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      // difference blend operates on two partially transparent inputs.
      const diff = (v: number) =>
        (a * Math.abs(v - gray) + (1 - a) * (v + gray)) / (2 - a);
      const mask = clamp(8 * (diff(r) + diff(g) + diff(b)) - 0.7);
      const color = a * mask,
        ink = a * (1 - mask) * (1 - color);
      const weight = color / (color + ink);
      const l = 0.213 * r + 0.715 * g + 0.072 * b;
      const shift = (v: number, q: number) =>
        255 * (v * (1 - weight) + weight * clamp(l + c * (v - l) + s * q));
      data[i] = shift(r, b - l);
      data[i + 1] = shift(g, 0.143 * r + 0.14 * g - 0.283 * b);
      data[i + 2] = shift(b, l - r);
      data[i + 3] = 255 * a * (color + ink);
    }
  };
}
