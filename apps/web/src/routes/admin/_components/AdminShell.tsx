import { Button } from '@app/components/design-system/button';
import { Drawer } from '@app/components/design-system/drawer';
import { Menu } from '@app/components/design-system/menu';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import Link from '@app/components/router/AppLink';
import { GameIcon } from '@app/components/ui/GameIcon';
import { cn } from '@app/lib/cn';
import {
  updateGameSettings,
  useGameSettings,
  type ColorScheme,
} from '@app/lib/game-setting';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { useMatches } from 'react-router';
import { navLabel, workbench, type AdminHandle } from '../_config/nav';
import { AdminNavigation } from './AdminNavigation';

const desktop = '(min-width: 64rem)';
const wide = '(min-width: 80rem)';
function subscribe(notify: () => void) {
  const media = [window.matchMedia(desktop), window.matchMedia(wide)];
  media.forEach((m) => m.addEventListener('change', notify));
  return () => media.forEach((m) => m.removeEventListener('change', notify));
}
function screenMode() {
  return window.matchMedia(wide).matches
    ? 'wide'
    : window.matchMedia(desktop).matches
      ? 'compact'
      : 'mobile';
}

function AdminBreadcrumb({ current }: { current?: AdminHandle }) {
  return (
    <nav
      aria-label="面包屑"
      className="text-ink-secondary border-ink/15 flex min-w-0 items-center gap-2 border-l pl-3 text-sm sm:gap-3"
    >
      {current && (
        <span className="hidden shrink-0 sm:inline">
          {current.group.title} <span className="ml-2">/</span>
        </span>
      )}
      {current && current.title !== current.item.title && (
        <>
          <Link className="shrink-0" href={`/admin/${current.item.path}`}>
            {navLabel(current.item)}
          </Link>
          <span>/</span>
        </>
      )}
      <span className="text-ink truncate" aria-current="page">
        {current?.title ?? workbench.title}
      </span>
    </nav>
  );
}

function AppearanceMenu() {
  const { colorScheme } = useGameSettings();
  return (
    <Menu.Root>
      <Menu.Trigger render={<Button variant="icon" aria-label="全站外观" />}>
        <GameIcon value="icon:admin-moon" monochrome className="text-lg" />
      </Menu.Trigger>
      <Menu.Surface align="end">
        <p className="text-ink-secondary px-3 py-1 text-xs">全站外观</p>
        <Menu.RadioGroup
          value={colorScheme}
          onValueChange={(value: ColorScheme) =>
            updateGameSettings({ colorScheme: value })
          }
        >
          <Menu.RadioItem value="system">跟随系统</Menu.RadioItem>
          <Menu.RadioItem value="light">浅色</Menu.RadioItem>
          <Menu.RadioItem value="dark">深色</Menu.RadioItem>
        </Menu.RadioGroup>
      </Menu.Surface>
    </Menu.Root>
  );
}

function MobileNavigation({
  current,
  back,
}: {
  current?: AdminHandle;
  back: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  return (
    <Drawer.Root
      open={mobileOpen}
      onOpenChange={setMobileOpen}
      swipeDirection="left"
    >
      <Drawer.Trigger
        render={<Button variant="icon" aria-label="打开后台导航" />}
      >
        <GameIcon value="icon:admin-panel" monochrome className="text-xl" />
      </Drawer.Trigger>
      <Drawer.Surface title="万界司天台" placement="left" footer={back}>
        <AdminNavigation
          current={current}
          onNavigate={() => setMobileOpen(false)}
        />
      </Drawer.Surface>
    </Drawer.Root>
  );
}

export function AdminShell({
  adminEmail,
  adminUserId,
  children,
}: {
  adminEmail: string;
  adminUserId: string;
  children: ReactNode;
}) {
  const match = useMatches().at(-1);
  const handle = match?.handle as Partial<AdminHandle> | undefined;
  const current = handle?.item ? (handle as AdminHandle) : undefined;
  const mode = useSyncExternalStore(subscribe, screenMode);
  const [collapsed, setCollapsed] = useState<boolean>();
  const compact = collapsed ?? mode === 'compact';
  const back = (
    <Link
      href="/game"
      aria-label="返回游戏"
      title="返回游戏"
      className="flex min-h-10 items-center gap-3 px-3 text-sm no-underline"
    >
      <GameIcon value="icon:admin-back" monochrome className="text-lg" />
      {(!compact || mode === 'mobile') && '返回游戏'}
    </Link>
  );
  return (
    <div className="bg-paper text-ink flex min-h-dvh font-sans">
      {mode !== 'mobile' && (
        <aside
          className={cn(
            'bg-paper-2 border-ink/10 sticky top-0 flex h-dvh shrink-0 flex-col border-r pt-(--app-safe-top) pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]',
            compact ? 'w-16' : 'w-60',
          )}
        >
          <div className="border-ink/10 flex h-14 shrink-0 items-center justify-center border-b">
            <h1 className="font-heading text-2xl">
              {compact ? '司' : '万界司天台'}
            </h1>
          </div>
          <VerticalScroll
            className="flex-1"
            label="导航分组"
            contentClassName="p-3"
          >
            <AdminNavigation
              key={current?.group.title}
              current={current}
              compact={compact}
              expand={() => setCollapsed(false)}
            />
          </VerticalScroll>
          <div className="border-ink/10 border-t p-3">{back}</div>
        </aside>
      )}
      <div className="min-w-0 flex-1">
        <header className="bg-paper border-ink/10 sticky top-0 z-20 border-b pt-(--app-safe-top)">
          <div className="flex h-14 items-center gap-2 pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))] sm:gap-4 sm:px-6">
            {mode === 'mobile' ? (
              <MobileNavigation
                key={match?.pathname}
                current={current}
                back={back}
              />
            ) : (
              <Button
                variant="icon"
                aria-label={compact ? '展开侧栏' : '收起侧栏'}
                aria-expanded={!compact}
                onClick={() => setCollapsed(!compact)}
              >
                <GameIcon
                  value="icon:admin-panel"
                  monochrome
                  className="text-xl"
                />
              </Button>
            )}
            <AdminBreadcrumb current={current} />
            <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-3">
              <AppearanceMenu />
              <Menu.Root>
                <Menu.Trigger render={<Button variant="secondary" />}>
                  管理员
                </Menu.Trigger>
                <Menu.Surface align="end">
                  <div className="border-ink/10 max-w-[min(20rem,85vw)] border-b px-3 py-2 wrap-anywhere">
                    <p>{adminEmail}</p>
                    <p className="text-ink-secondary mt-1 font-mono text-xs">
                      ID: {adminUserId}
                    </p>
                  </div>
                  <Menu.Item render={<Link href="/game">返回游戏</Link>}>
                    返回游戏
                  </Menu.Item>
                </Menu.Surface>
              </Menu.Root>
            </div>
          </div>
        </header>
        <main className="min-w-0 pt-4 pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:px-6 sm:pt-6">
          {children}
        </main>
      </div>
    </div>
  );
}
