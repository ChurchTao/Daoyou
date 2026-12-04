import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';

type PointerDrag = {
  pointerId: number;
  from: number;
  x: number;
  y: number;
  moved: boolean;
};
type DragPreview = { from: number; to: number | null; dx: number; dy: number };

export function useFormationReorder(
  enabled: boolean,
  onSwap: (from: number, to: number) => void,
) {
  const board = useRef<HTMLDivElement>(null);
  const pointer = useRef<PointerDrag | null>(null);
  const suppressClick = useRef(false);
  const priorPositions = useRef<Map<string, DOMRect> | null>(null);
  const [drag, setDrag] = useState<DragPreview | null>(null);
  const [keyboardFrom, setKeyboardFrom] = useState<number | null>(null);

  function tokens() {
    return (
      board.current?.querySelectorAll<HTMLElement>('[data-formation-member]') ??
      []
    );
  }

  useLayoutEffect(() => {
    const positions = priorPositions.current;
    if (!positions) return;
    priorPositions.current = null;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const token of tokens()) {
      const prior = positions.get(token.dataset.formationMember!);
      if (!prior) continue;
      for (const animation of token.getAnimations()) animation.cancel();
      const next = token.getBoundingClientRect();
      const x = prior.left - next.left;
      const y = prior.top - next.top;
      if (Math.abs(x) + Math.abs(y) < 1) continue;
      token.animate(
        [
          { transform: `translate(${x}px, ${y}px)` },
          { transform: 'translate(0, 0)' },
        ],
        { duration: 260, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' },
      );
    }
  });

  function rememberPositions() {
    priorPositions.current = new Map(
      Array.from(tokens(), (token) => [
        token.dataset.formationMember!,
        token.getBoundingClientRect(),
      ]),
    );
  }

  function targetAt(x: number, y: number) {
    let nearest: number | null = null;
    let distance = Infinity;
    for (const seat of board.current?.querySelectorAll<HTMLButtonElement>(
      '[data-formation-seat]',
    ) ?? []) {
      const rect = seat.getBoundingClientRect();
      const dx = x - (rect.left + rect.width / 2);
      const dy = y - (rect.top + rect.height / 2);
      const next = Math.hypot(dx, dy);
      if (next <= rect.width / 2 + 12 && next < distance) {
        distance = next;
        nearest = Number(seat.dataset.formationSeat);
      }
    }
    return nearest;
  }

  function beginPointer(event: PointerEvent<HTMLButtonElement>, from: number) {
    if (!enabled || !event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    setKeyboardFrom(null);
    for (const animation of event.currentTarget
      .querySelector('.formation-diagram-token')
      ?.getAnimations() ?? [])
      animation.cancel();
    pointer.current = {
      from,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function movePointer(event: PointerEvent<HTMLButtonElement>) {
    const active = pointer.current;
    if (!enabled || !active || active.pointerId !== event.pointerId) return;
    const dx = event.clientX - active.x;
    const dy = event.clientY - active.y;
    if (!active.moved && Math.hypot(dx, dy) < 6) return;
    active.moved = true;
    setDrag({
      from: active.from,
      to: targetAt(event.clientX, event.clientY),
      dx,
      dy,
    });
  }

  function finishPointer(event: PointerEvent<HTMLButtonElement>) {
    const active = pointer.current;
    if (!active || active.pointerId !== event.pointerId) return;
    pointer.current = null;
    if (!active.moved) return;
    suppressClick.current = true;
    rememberPositions();
    setDrag(null);
    const to =
      event.type === 'pointerup'
        ? targetAt(event.clientX, event.clientY)
        : null;
    if (enabled && to !== null && to !== active.from) onSwap(active.from, to);
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!enabled) return;
    if (event.key === 'Escape' && keyboardFrom !== null) {
      event.preventDefault();
      event.stopPropagation();
      setKeyboardFrom(null);
    } else if (event.key === ' ') {
      event.preventDefault();
      if (event.repeat) return;
      if (keyboardFrom === null) setKeyboardFrom(index);
      else {
        setKeyboardFrom(null);
        if (keyboardFrom !== index) {
          rememberPositions();
          onSwap(keyboardFrom, index);
        }
      }
    }
  }

  function acceptClick(detail: number) {
    if (!detail || !suppressClick.current) return true;
    suppressClick.current = false;
    return false;
  }

  return {
    board,
    drag,
    keyboardFrom,
    beginPointer,
    movePointer,
    finishPointer,
    handleKey,
    acceptClick,
  };
}
