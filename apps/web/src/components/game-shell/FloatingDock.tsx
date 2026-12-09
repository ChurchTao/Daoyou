import { CountBadge } from '@app/components/design-system/badge';
import { useOverlayViewport } from '@app/lib/hooks/useOverlayViewport';
import {
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import './floating-dock.css';
import { createDockLayout, DockContext, type Edge } from './floatingDockLayout';

export function FloatingDockProvider({
  children,
  storageScope,
}: {
  children: ReactNode;
  storageScope: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const [track, setTrack] = useState<HTMLDivElement | null>(null);
  const [layout] = useState(() => createDockLayout(storageScope));
  const group = useMemo(() => ({ track, layout }), [track, layout]);
  useOverlayViewport(viewport, true);
  useLayoutEffect(
    () => (track ? layout.attach(track) : undefined),
    [track, layout],
  );

  return (
    <DockContext.Provider value={group}>
      {children}
      {createPortal(
        <div ref={viewport} className="game-floating-dock-layer">
          <div ref={setTrack} className="game-floating-dock-track" />
        </div>,
        document.body,
      )}
    </DockContext.Provider>
  );
}

export function FloatingDock({
  id,
  initialEdge,
  initialRatio,
  label,
  title,
  icon,
  status,
  hasNotification,
  notificationCount = 0,
  edgeDecoration,
  expanded,
  onOpen,
}: {
  id: string;
  initialEdge: Edge;
  /** Initial vertical position from 0 to 1 within the available area. */
  initialRatio: number;
  label: string;
  title: string;
  icon: ReactNode;
  status?: ReactNode;
  hasNotification?: boolean;
  notificationCount?: number;
  edgeDecoration?: ReactNode;
  expanded: boolean;
  onOpen: () => void;
}) {
  const group = useContext(DockContext);
  if (!group) throw new Error('FloatingDock requires FloatingDockProvider');
  const { track, layout } = group;
  const ref = useRef<HTMLButtonElement>(null);
  const pointer = useRef<{
    id: number;
    x: number;
    y: number;
    offset: number;
    moved: boolean;
  }>(null);
  const dragged = useRef(false);
  useLayoutEffect(() => {
    const node = ref.current;
    if (track && node)
      return layout.register(id, node, {
        edge: initialEdge,
        ratio: initialRatio,
      });
  }, [track, id, initialEdge, initialRatio, layout]);

  function begin(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || pointer.current) return;
    dragged.current = false;
    pointer.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      offset: event.clientY - event.currentTarget.getBoundingClientRect().top,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const start = pointer.current;
    if (!start || start.id !== event.pointerId) return;
    if (
      !start.moved &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) < 8
    )
      return;
    start.moved = true;
    layout.drag(id, event.clientX, event.clientY, start.offset);
  }

  function finish(event: PointerEvent<HTMLButtonElement>, cancelled: boolean) {
    if (pointer.current?.id !== event.pointerId) return;
    dragged.current = pointer.current.moved;
    pointer.current = null;
    layout.finish(id, cancelled);
  }

  return track
    ? createPortal(
        <button
          ref={ref}
          type="button"
          className="game-floating-dock"
          data-dock={id}
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={expanded}
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
          onPointerDown={begin}
          onPointerMove={move}
          onPointerUp={(event) => finish(event, false)}
          onPointerCancel={(event) => finish(event, true)}
          onLostPointerCapture={(event) => finish(event, true)}
          onKeyDown={(event) => {
            if (
              !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(
                event.key,
              )
            )
              return;
            event.preventDefault();
            layout.step(id, event.key);
          }}
          onClick={(event) => {
            if (event.detail && dragged.current) return;
            onOpen();
          }}
        >
          <span className="game-floating-dock-face" aria-hidden="true">
            {edgeDecoration ? (
              <span className="game-floating-dock-decoration">
                {edgeDecoration}
              </span>
            ) : null}
            <span className="game-floating-dock-icon">
              {icon}
              {notificationCount > 0 ? (
                <CountBadge
                  count={notificationCount}
                  max={9}
                  className="absolute -top-1 -right-1"
                />
              ) : hasNotification ? (
                <span className="game-floating-dock-dot" />
              ) : null}
            </span>
            <span className="game-floating-dock-copy">
              <span className="game-floating-dock-title">{title}</span>
              {status ? (
                <span className="game-floating-dock-status">{status}</span>
              ) : null}
            </span>
          </span>
        </button>,
        track,
      )
    : null;
}
