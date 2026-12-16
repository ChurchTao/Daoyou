import { Button } from '@app/components/design-system/button';
import { Switch } from '@app/components/design-system/choices';
import { GameIcon } from '@app/components/ui/GameIcon';
import { useEffect, useRef, type PointerEvent } from 'react';
import {
  actionName,
  describe,
  type Context,
  type Rule,
} from './combatAutoStrategyPresentation';

export function RuleTools({
  duplicate,
  remove,
  full,
}: {
  duplicate: () => void;
  remove: () => void;
  full: boolean;
}) {
  return (
    <>
      <Button
        variant="icon"
        className="size-11"
        title="复制到下一条"
        aria-label="复制规则"
        disabled={full}
        onClick={duplicate}
      >
        <GameIcon value="icon:copy" monochrome className="text-lg" />
      </Button>
      <Button
        variant="icon"
        className="size-11"
        title="删除规则"
        aria-label="删除规则"
        onClick={remove}
      >
        <GameIcon value="icon:trash" monochrome className="text-lg" />
      </Button>
    </>
  );
}

export function AutoRuleOrder({
  rules,
  ctx,
  edit,
  update,
  remove,
  duplicate,
  full,
}: {
  rules: Rule[];
  ctx: Context;
  edit: (rule: Rule) => void;
  update: (rules: Rule[]) => void;
  remove: (i: number) => void;
  duplicate: (i: number) => void;
  full: boolean;
}) {
  const list = useRef<HTMLOListElement>(null);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), [rules]);
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= rules.length) return;
    const next = [...rules];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    update(next);
    requestAnimationFrame(() => {
      const grip = list.current?.children[to]?.querySelector('button');
      grip?.focus({ preventScroll: true });
      grip?.parentElement?.scrollIntoView({ block: 'nearest' });
    });
  }
  function drag(e: PointerEvent<HTMLButtonElement>, from: number) {
    if (!e.isPrimary || e.button !== 0 || rules.length < 2 || !list.current)
      return;
    cancel.current?.();
    const grip = e.currentTarget;
    const rows = Array.from(list.current.children) as HTMLElement[];
    const bounds = rows.map((row) => row.getBoundingClientRect());
    const origin = bounds[from];
    const main = grip.closest('main');
    const top =
      (main?.previousElementSibling?.getBoundingClientRect().height ?? 0) + 36;
    const bottom =
      (main?.querySelector('[data-auto-save]')?.getBoundingClientRect().top ??
        window.innerHeight) - 32;
    const startScroll = window.scrollY;
    const startY = e.clientY;
    let y = startY,
      to = from,
      frame = 0;
    // Only move the presentation during a gesture. Commit the new priority on release.
    function draw() {
      const dy = y - startY + window.scrollY - startScroll;
      const center = origin.top + origin.height / 2 + dy;
      to = from;
      while (
        to + 1 < rows.length &&
        center > bounds[to + 1].top + bounds[to + 1].height / 2
      )
        to++;
      while (to > 0 && center < bounds[to - 1].top + bounds[to - 1].height / 2)
        to--;
      rows.forEach((row, i) => {
        const offset =
          i === from
            ? dy
            : i > from && i <= to
              ? -origin.height
              : i < from && i >= to
                ? origin.height
                : 0;
        row.style.transform = `translateY(${offset}px)`;
      });
    }
    function scrollEdge() {
      const speed =
        y < top && to > 0 ? -7 : y > bottom && to < rows.length - 1 ? 7 : 0;
      if (speed && Math.abs(y - startY) > 4) {
        window.scrollBy(0, speed);
        draw();
      }
      frame = requestAnimationFrame(scrollEdge);
    }
    function onMove(event: globalThis.PointerEvent) {
      if (event.pointerId === e.pointerId) {
        y = event.clientY;
        draw();
      }
    }
    function stop() {
      cancelAnimationFrame(frame);
      cancel.current = null;
      rows.forEach((row) => row.style.removeProperty('transform'));
      rows[from].classList.remove('relative', 'z-10', 'bg-paper', 'shadow-lg');
      grip.removeEventListener('pointermove', onMove);
      grip.removeEventListener('pointerup', release);
      grip.removeEventListener('pointercancel', stop);
      grip.removeEventListener('lostpointercapture', stop);
    }
    function release(event: globalThis.PointerEvent) {
      if (event.pointerId !== e.pointerId) return;
      onMove(event);
      stop();
      move(from, to);
    }
    if (e.isTrusted) grip.setPointerCapture(e.pointerId);
    cancel.current = stop;
    rows[from].classList.add('relative', 'z-10', 'bg-paper', 'shadow-lg');
    grip.addEventListener('pointermove', onMove);
    grip.addEventListener('pointerup', release);
    grip.addEventListener('pointercancel', stop);
    grip.addEventListener('lostpointercapture', stop);
    frame = requestAnimationFrame(scrollEdge);
  }
  return (
    <ol
      ref={list}
      aria-label="规则顺序"
      className="border-ink/15 divide-ink/15 divide-y border-y"
    >
      {rules.map((r, i) => (
        <li
          key={r.id}
          className="grid scroll-mt-32 scroll-mb-[calc(var(--game-bottom-offset)+5rem)] grid-cols-[2rem_1fr] items-center gap-1 py-1 max-sm:pr-12 sm:flex sm:gap-2"
        >
          <Button
            variant="icon"
            className="text-ink-secondary h-12 w-8 shrink-0 cursor-grab touch-none select-none active:cursor-grabbing"
            aria-label={`第${i + 1}条，拖动排序或按上下方向键`}
            title="拖动排序，或按上下方向键"
            onPointerDown={(e) => drag(e, i)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                move(i, i + (e.key === 'ArrowUp' ? -1 : 1));
              }
            }}
          >
            <GameIcon
              value="icon:drag-handle"
              monochrome
              className="pointer-events-none text-xl"
            />
          </Button>
          <span className="text-ink-secondary hidden font-mono text-sm sm:inline">
            {String(i + 1).padStart(2, '0')}
          </span>
          <Button
            variant="icon"
            className="min-h-11 min-w-0 flex-1 flex-col items-start px-0 text-left tracking-normal whitespace-normal max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1"
            onClick={() => edit(r)}
          >
            <strong
              className={`w-full wrap-anywhere ${r.enabled ? '' : 'text-ink-secondary line-through'}`}
            >
              {!r.enabled && '已停用 · '}
              {r.title || actionName(r.action, ctx.catalog)}
            </strong>
            <span className="text-ink-secondary w-full text-sm leading-6 wrap-anywhere">
              {describe(r, ctx.catalog, !r.title)}
            </span>
          </Button>
          <Switch
            className="max-sm:mb-2"
            aria-label={`启用第${i + 1}条`}
            checked={r.enabled}
            onCheckedChange={(enabled) =>
              update(rules.map((x) => (x === r ? { ...x, enabled } : x)))
            }
          />
          <div className="hidden sm:flex">
            <RuleTools
              full={full}
              duplicate={() => duplicate(i)}
              remove={() => remove(i)}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}
