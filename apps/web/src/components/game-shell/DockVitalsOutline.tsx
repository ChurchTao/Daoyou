import { useId, useLayoutEffect, useRef } from 'react';

export function DockVitalsOutline({ hp, mp }: { hp: number; mp: number }) {
  const outline = useRef<SVGSVGElement>(null);
  const hpPath = useId();
  const mpPath = useId();
  useLayoutEffect(() => {
    const svg = outline.current;
    if (!svg) return;
    const hp = svg.querySelector('[data-vital="hp"]');
    const mp = svg.querySelector('[data-vital="mp"]');

    const measure = () => {
      const { width, height } = svg.getBoundingClientRect();
      const center = height / 2;
      const inset = 3;
      const radius = center - inset;
      if (radius <= 0) return;
      hp?.setAttribute(
        'd',
        `M ${width} ${inset} H ${center} A ${radius} ${radius} 0 0 0 ${inset} ${center}`,
      );
      mp?.setAttribute(
        'd',
        `M ${width} ${height - inset} H ${center} A ${radius} ${radius} 0 0 1 ${inset} ${center}`,
      );
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);

  return (
    <svg ref={outline} className="block size-full" fill="none" strokeWidth="3">
      <defs>
        <path data-vital="hp" id={hpPath} pathLength="100" />
        <path data-vital="mp" id={mpPath} pathLength="100" />
      </defs>
      <use href={`#${hpPath}`} stroke="var(--color-ink-border)" />
      <use href={`#${mpPath}`} stroke="var(--color-ink-border)" />
      <use
        href={`#${hpPath}`}
        stroke="var(--color-resource-hp)"
        strokeDasharray={`${hp} 100`}
      />
      <use
        href={`#${mpPath}`}
        stroke="var(--color-resource-mp)"
        strokeDasharray={`${mp} 100`}
      />
    </svg>
  );
}
