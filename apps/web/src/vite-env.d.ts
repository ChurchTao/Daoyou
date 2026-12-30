/// <reference types="vite/client" />

declare module '*.ttf?subsets' {
  export const css: { family: string };
  export const fontFamilyFallback: string;
}
