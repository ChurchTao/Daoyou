import {
  createContext,
  useContext,
  useLayoutEffect,
  type RefObject,
} from 'react';

export type Edge = 'left' | 'right';
type Position = { edge: Edge; ratio: number };
type Placement = { edge: Edge; top: number };
type Entry = { node: HTMLButtonElement; initial: Position };
const gap = 8;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function nearestFreeTop(
  desired: number,
  min: number,
  max: number,
  occupied: readonly number[],
  spacing: number,
) {
  const candidates = [
    desired,
    min,
    max,
    ...occupied.flatMap((top) => [top - spacing, top + spacing]),
  ];
  return candidates
    .filter(
      (top) =>
        top >= min &&
        top <= max &&
        occupied.every((other) => Math.abs(other - top) >= spacing),
    )
    .reduce<number | undefined>(
      (best, top) =>
        best === undefined || Math.abs(top - desired) < Math.abs(best - desired)
          ? top
          : best,
      undefined,
    );
}

function readPosition(key: string): Position | undefined {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!value || typeof value !== 'object') return undefined;
    const { edge, ratio } = value as Partial<Position>;
    if (
      (edge === 'left' || edge === 'right') &&
      typeof ratio === 'number' &&
      ratio >= 0 &&
      ratio <= 1
    )
      return { edge, ratio };
  } catch {
    // The default position covers unavailable storage or an invalid saved value.
  }
}

export function createDockLayout(storageScope: string) {
  // Preferences belong to a stable ID so scene transitions can remount a trigger.
  const entries = new Map<string, Entry>();
  const positions = new Map<string, Position>();
  const placements = new Map<string, Placement>();
  const storageKey = (id: string) =>
    `daoyou.floating-dock.v1:${storageScope}:${id}`;
  let track: HTMLDivElement | null = null;
  let bounds: HTMLElement | null = null;
  let observer: ResizeObserver | undefined;
  let preview: { id: string; position: Position } | undefined;

  function measure() {
    const first = entries.values().next().value;
    if (!track || !first) return null;
    const rect = track.getBoundingClientRect();
    const height = first.node.offsetHeight;
    const band = bounds?.getBoundingClientRect();
    const min = Math.ceil(
      Math.max(0, band ? band.top - rect.top : rect.height * 0.17),
    );
    const max =
      Math.floor(
        Math.min(
          rect.height,
          band ? band.bottom - rect.top : rect.height * 0.74,
        ),
      ) - height;
    return {
      rect,
      height,
      min,
      max,
      separateEdges: rect.width >= first.node.offsetWidth * 2,
    };
  }

  function arrange(box?: ReturnType<typeof measure>) {
    box ??= measure();
    if (!box) {
      bounds?.removeAttribute('data-floating-docks');
      return;
    }
    const { min, max, height, separateEdges } = box;
    placements.clear();
    const occupied: Record<Edge, number[]> = { left: [], right: [] };
    const order = [...entries.keys()]
      .filter((id) => id !== preview?.id)
      .sort((a, b) => Number(positions.has(b)) - Number(positions.has(a)));
    if (preview && entries.has(preview.id)) order.push(preview.id);
    for (const id of order) {
      const { node, initial } = entries.get(id)!;
      const preferred =
        (preview?.id === id ? preview.position : positions.get(id)) ?? initial;
      const otherEdge = preferred.edge === 'left' ? 'right' : 'left';
      const desired = Math.round(min + preferred.ratio * (max - min));
      for (const edge of [preferred.edge, otherEdge] as const) {
        const reserved = separateEdges
          ? occupied[edge]
          : [...occupied.left, ...occupied.right];
        const top = nearestFreeTop(desired, min, max, reserved, height + gap);
        if (top === undefined) continue;
        occupied[edge].push(top);
        placements.set(id, { edge, top });
        node.dataset.edge = edge;
        node.style.top = `${top}px`;
        break;
      }
      node.style.visibility = placements.has(id) ? '' : 'hidden';
    }
    if (bounds) {
      const sides = (['left', 'right'] as const)
        .filter((edge) => occupied[edge].length)
        .join(' ');
      if (!sides) bounds.removeAttribute('data-floating-docks');
      else if (bounds.getAttribute('data-floating-docks') !== sides)
        bounds.setAttribute('data-floating-docks', sides);
    }
  }

  function commit(id: string) {
    const box = measure();
    const placed = placements.get(id);
    if (box && placed) {
      const position: Position = {
        edge: placed.edge,
        ratio:
          box.max > box.min ? (placed.top - box.min) / (box.max - box.min) : 0,
      };
      positions.set(id, position);
      try {
        localStorage.setItem(storageKey(id), JSON.stringify(position));
      } catch {
        // Keep the current placement in memory if the browser blocks storage.
      }
    }
    preview = undefined;
    arrange(box);
  }

  return {
    attach(node: HTMLDivElement) {
      track = node;
      observer = new ResizeObserver(() => arrange());
      observer.observe(node);
      if (bounds) observer.observe(bounds);
      for (const entry of entries.values()) observer.observe(entry.node);
      arrange();
      return () => {
        observer?.disconnect();
        observer = undefined;
        track = null;
      };
    },
    constrain(node: HTMLElement) {
      bounds = node;
      observer?.observe(node);
      arrange();
      return () => {
        observer?.unobserve(node);
        node.removeAttribute('data-floating-docks');
        if (bounds === node) bounds = null;
        arrange();
      };
    },
    register(id: string, node: HTMLButtonElement, initial: Position) {
      if (!positions.has(id)) {
        const saved = readPosition(storageKey(id));
        if (saved) positions.set(id, saved);
      }
      entries.set(id, { node, initial });
      observer?.observe(node);
      arrange();
      return () => {
        observer?.unobserve(node);
        if (entries.get(id)?.node !== node) return;
        entries.delete(id);
        if (preview?.id === id) preview = undefined;
        arrange();
      };
    },
    drag(id: string, x: number, y: number, grabOffset: number) {
      const box = measure();
      if (!box || box.max < box.min) return;
      const { rect, min, max } = box;
      const top = clamp(y - rect.top - grabOffset, min, max);
      preview = {
        id,
        position: {
          edge: x < rect.left + rect.width / 2 ? 'left' : 'right',
          ratio: max > min ? (top - min) / (max - min) : 0,
        },
      };
      arrange(box);
    },
    finish(id: string, cancelled: boolean) {
      if (preview?.id !== id) return;
      if (cancelled) {
        preview = undefined;
        arrange();
      } else commit(id);
    },
    step(id: string, key: string) {
      const box = measure();
      const placed = placements.get(id);
      if (!box || !placed) return;
      const { min, max, height } = box;
      const verticalStep =
        key === 'ArrowUp'
          ? -height - gap
          : key === 'ArrowDown'
            ? height + gap
            : 0;
      const top = clamp(placed.top + verticalStep, min, max);
      preview = {
        id,
        position: {
          edge:
            key === 'ArrowLeft'
              ? 'left'
              : key === 'ArrowRight'
                ? 'right'
                : placed.edge,
          ratio: max > min ? (top - min) / (max - min) : 0,
        },
      };
      arrange(box);
      commit(id);
    },
  };
}

export const DockContext = createContext<{
  track: HTMLDivElement | null;
  layout: ReturnType<typeof createDockLayout>;
} | null>(null);

/** Optionally keep the group's vertical travel within a scene's reserved field. */
export function useFloatingDockBounds(ref: RefObject<HTMLElement | null>) {
  const layout = useContext(DockContext)?.layout;
  useLayoutEffect(() => {
    const node = ref.current;
    if (layout && node) return layout.constrain(node);
  }, [layout, ref]);
}
