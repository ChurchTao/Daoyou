export const fieldBackground = 'bg-ink/3 focus-within:bg-ink/5';

export const fieldSurface = `${fieldBackground} border-ink/35 focus-within:border-crimson aria-invalid:border-crimson border-b`;

export const stepperHeight = 'min-h-11';

const fieldSizes = {
  sm: 'min-h-8 px-1 pointer-coarse:min-h-9',
  md: 'min-h-9 px-1.5 pointer-coarse:min-h-10',
  lg: `${stepperHeight} px-1.5`,
};

export type FieldSize = keyof typeof fieldSizes;

export function fieldStyle(size: FieldSize = 'md') {
  // Keep the editable text at 16px in both sizes for mobile keyboards.
  return `${fieldSurface} ${fieldSizes[size]} text-ink placeholder:text-ink/55 block w-full min-w-0 font-sans text-base leading-6 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60`;
}
