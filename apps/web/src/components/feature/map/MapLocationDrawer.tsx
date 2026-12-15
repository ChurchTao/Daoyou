import { Drawer } from '@app/components/design-system/drawer';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import {
  NpcConversationPresentationProvider,
  type RoomActorView,
} from '@app/components/feature/room';
import { GameIcon } from '@app/components/ui/GameIcon';
import {
  createContext,
  Suspense,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

// 地图和宗门的自定义地点由路由渲染，沿组件树保留名录来源。
const FromDirectory = createContext(false);

export function MapDirectoryLocation({
  children,
  active = true,
}: {
  children: ReactNode;
  active?: boolean;
}) {
  return <FromDirectory value={active}>{children}</FromDirectory>;
}

export function MapLocationDrawer({
  title,
  description,
  footer,
  actors,
  onActivate,
  onClose,
  renderConversation,
}: {
  title: string;
  description?: string;
  footer?: ReactNode;
  actors: readonly RoomActorView[];
  onActivate?(id: string): boolean;
  onClose(): void;
  renderConversation(actorId: string, onExit: () => void): ReactNode;
}) {
  const fromDirectory = useContext(FromDirectory);
  const [actorId, setActorId] = useState<string>();
  const activeActor = actors.find((actor) => actor.id === actorId);
  const activeActorId = activeActor?.id;
  const roster = useRef<HTMLDivElement>(null);
  const conversation = useRef<HTMLDivElement>(null);
  const origin = useRef<{ id: string; top: number } | null>(null);

  useLayoutEffect(() => {
    if (activeActorId) {
      conversation.current?.focus({ preventScroll: true });
    } else if (origin.current && roster.current) {
      const { id, top } = origin.current;
      origin.current = null;
      roster.current.scrollTop = top;
      const trigger = roster.current.querySelector<HTMLButtonElement>(
        `[data-map-actor="${CSS.escape(id)}"]`,
      );
      (trigger ?? roster.current).focus({ preventScroll: true });
    }
  }, [activeActorId]);

  const leaveConversation = () => setActorId(undefined);
  return (
    <Drawer.Root
      open={true}
      onOpenChange={(open, details) => {
        if (open) return;
        if (activeActor) {
          details.cancel();
          leaveConversation();
        } else onClose();
      }}
    >
      <Drawer.Surface
        closeLabel={activeActor || fromDirectory ? '返回' : '收起'}
        title={title}
        description={activeActor ? undefined : description}
        footer={activeActor ? undefined : footer}
        size={activeActor ? 'md' : 'sm'}
        backdrop="map"
        bodyLayout="contained"
      >
        {activeActor ? (
          <VerticalScroll
            key="conversation"
            ref={conversation}
            tabIndex={-1}
            label="人物交谈"
            contentClassName="pr-2"
          >
            <NpcConversationPresentationProvider presentation="immersive">
              <Suspense
                fallback={
                  <p role="status" className="text-ink-secondary py-5 text-sm">
                    正在等候回应……
                  </p>
                }
              >
                {renderConversation(activeActor.id, leaveConversation)}
              </Suspense>
            </NpcConversationPresentationProvider>
          </VerticalScroll>
        ) : (
          <VerticalScroll
            key="roster"
            ref={roster}
            tabIndex={-1}
            label="人物名录"
            contentClassName="divide-ink/15 divide-y divide-dashed pr-2"
          >
            {actors.map((actor) => (
              <button
                key={actor.id}
                type="button"
                data-map-actor={actor.id}
                onClick={() => {
                  if (onActivate?.(actor.id)) return;
                  origin.current = {
                    id: actor.id,
                    top: roster.current?.scrollTop ?? 0,
                  };
                  setActorId(actor.id);
                }}
                className="hover:text-crimson focus-visible:outline-crimson flex min-h-16 w-full items-center gap-3 px-1 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px]"
              >
                {actor.portrait || actor.appearance === 'facility' ? (
                  <GameIcon
                    value={actor.portrait ?? actor.sigil}
                    purpose="artwork"
                    className="size-12 text-2xl"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="text-ink-secondary flex size-12 shrink-0 items-center justify-center text-2xl"
                  >
                    {actor.sigil}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-base font-semibold">
                      {actor.name}
                    </span>
                    {actor.status ? (
                      <span className="text-crimson text-xs font-normal">
                        {actor.status.label}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-ink-secondary block text-xs leading-5">
                    {actor.identity}
                  </span>
                  {actor.responsibility ? (
                    <span className="text-ink-secondary block text-xs leading-5">
                      {actor.responsibility}
                    </span>
                  ) : null}
                </span>
                <span aria-hidden="true" className="text-ink-secondary text-xs">
                  {actor.appearance === 'facility' ? '查看' : '交谈'}
                </span>
              </button>
            ))}
          </VerticalScroll>
        )}
      </Drawer.Surface>
    </Drawer.Root>
  );
}
