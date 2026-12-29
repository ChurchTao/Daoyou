import { Button } from '@app/components/design-system/button';
import { Collapsible } from '@app/components/design-system/disclosure';
import { Tooltip, TooltipGroup } from '@app/components/design-system/popover';
import Link from '@app/components/router/AppLink';
import { GameIcon } from '@app/components/ui/GameIcon';
import { cn } from '@app/lib/cn';
import { useState } from 'react';
import {
  adminGroups,
  navLabel,
  workbench,
  type AdminHandle,
} from '../_config/nav';

export function AdminNavigation({
  current,
  compact,
  expand,
  onNavigate,
}: {
  current?: AdminHandle;
  compact?: boolean;
  expand?: () => void;
  onNavigate?: () => void;
}) {
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const itemStyle =
    'flex min-h-9 items-center gap-3 rounded-md px-3 py-1.5 no-underline hover:bg-ink/5 aria-[current]:bg-crimson/10 aria-[current]:text-crimson aria-[current]:font-semibold';
  return (
    <nav aria-label="后台导航" className="space-y-1 text-sm">
      <Link
        href={workbench.href}
        onClick={onNavigate}
        aria-label={workbench.title}
        title={workbench.title}
        aria-current={!current ? 'page' : undefined}
        className={itemStyle}
      >
        <GameIcon value="icon:admin-home" monochrome className="text-lg" />
        {!compact && workbench.title}
      </Link>
      <TooltipGroup>
        {adminGroups.map((group, index) => {
          const active = group.title === current?.group.title;
          const icon = (
            <GameIcon value={group.icon} monochrome className="text-lg" />
          );
          const toggle = (open: boolean) =>
            setOpened((prev) => ({ ...prev, [group.title]: open }));
          if (compact)
            return (
              <Tooltip
                key={group.title}
                label={group.title}
                render={
                  <Button
                    variant="icon"
                    aria-label={group.title}
                    className={cn('min-h-10 w-full', active && 'text-crimson')}
                    onClick={() => {
                      toggle(true);
                      expand?.();
                    }}
                  >
                    {icon}
                  </Button>
                }
              />
            );
          return (
            <Collapsible.Root
              key={group.title}
              open={opened[group.title] ?? (active || index < 3)}
              onOpenChange={toggle}
            >
              <Collapsible.Trigger
                icon={false}
                className="group hover:bg-ink/5 rounded-md px-3 py-2"
              >
                <span className="flex items-center gap-3 font-medium">
                  {icon}
                  {group.title}
                  <span
                    aria-hidden
                    className="text-ink-secondary ml-auto group-aria-expanded:rotate-90"
                  >
                    ›
                  </span>
                </span>
              </Collapsible.Trigger>
              <Collapsible.Panel className="border-ink/15 mt-1 mb-2 ml-5 border-l pl-3">
                {group.items.map((item) => (
                  <Link
                    key={item.path}
                    href={`/admin/${item.path}`}
                    onClick={onNavigate}
                    aria-current={
                      current?.item.path === item.path
                        ? current.title === item.title
                          ? 'page'
                          : 'location'
                        : undefined
                    }
                    className={cn(itemStyle, 'text-ink-secondary')}
                  >
                    {navLabel(item)}
                  </Link>
                ))}
              </Collapsible.Panel>
            </Collapsible.Root>
          );
        })}
      </TooltipGroup>
    </nav>
  );
}
