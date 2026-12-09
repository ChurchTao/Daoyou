import {
  StatusLabel,
  type BadgeText,
} from '@app/components/design-system/badge';
import { Popover } from '@app/components/design-system/popover';
import { GameIcon } from '@app/components/ui/GameIcon';
import { cn } from '@app/lib/cn';
import {
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { itemPresentation } from './itemPresentation';
import { ItemPreview } from './ItemPreview';
import { type DisplayItem, type PreviewOptions } from './presentation/types.js';

export function InventoryGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('grid grid-cols-4 gap-2 sm:grid-cols-8', className)}>
      {children}
    </div>
  );
}

export type SlotItem = {
  subtype?: string;
  name: string;
  quantity: number;
  icon: string;
  color: string;
  equipped?: boolean;
};

type SlotProps = {
  customTrigger?: { label: string; render: (item: SlotItem) => ReactNode };
  selected?: boolean;
  disabled?: boolean;
  badge?: BadgeText;
  /** 左上角标记，例如阵纹室的等级。不改图标、名称和预览。 */
  slotMark?: string;
  emptyLabel?: string;
  emptyIcon?: ReactNode;
  className?: string;
  onQuickAction?: () => void;
  quickOnTouch?: boolean;
  guideAnchor?: string;
};

/** Visual contents of a square slot; its owning button handles preview and actions. */
export function ItemSlotFace({
  item,
  badge,
  slotMark,
  emptyLabel = '空格',
  emptyIcon = '·',
  actionable,
  artwork,
  hideName = false,
}: Pick<SlotProps, 'badge' | 'slotMark' | 'emptyLabel' | 'emptyIcon'> & {
  item?: SlotItem;
  actionable?: boolean;
  artwork?: ReactNode;
  hideName?: boolean;
}) {
  const slotName = item?.name ?? emptyLabel;
  const mark = item ? slotMark : undefined;
  const quantityText = item
    ? item.quantity > 9999
      ? `${(item.quantity / 10000).toFixed(2)}万`
      : String(item.quantity)
    : '';
  return (
    <>
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute grid place-items-center leading-none',
          item || (emptyLabel && emptyIcon !== '·')
            ? [
                'inset-x-1 text-[clamp(1.25rem,44cqw,2.5rem)]',
                hideName ? 'inset-y-0' : 'top-[18%] h-[44%]',
              ]
            : 'text-ink/25 inset-0 text-xl',
          !item &&
            emptyLabel &&
            emptyIcon !== '·' &&
            (actionable ? 'text-ink-secondary' : 'text-ink/25'),
        )}
      >
        {item
          ? (artwork ?? <GameIcon value={item.icon} purpose="artwork" />)
          : emptyIcon}
      </span>
      {!hideName && slotName ? (
        <span
          className={cn(
            'pointer-events-none absolute inset-x-1 top-[60%] flex h-[34%] items-center justify-center text-center wrap-anywhere',
            slotName.length > 5
              ? 'text-[clamp(0.5rem,16cqw,0.625rem)] leading-[1.05]'
              : slotName.length === 5
                ? 'text-[clamp(0.625rem,16cqw,0.75rem)] leading-[1.1] @max-[4rem]:text-[8px] @max-[4rem]:leading-[1.05]'
                : 'text-[clamp(0.625rem,16cqw,0.75rem)] leading-[1.1]',
            item?.color,
          )}
        >
          <span className="line-clamp-2 w-full">{slotName}</span>
        </span>
      ) : null}
      {mark ? (
        <span
          className="text-ink absolute top-1 left-1 font-mono text-[clamp(0.75rem,20cqw,1rem)] leading-none font-semibold tracking-tight whitespace-nowrap [text-shadow:0_1px_2px_var(--color-paper)]"
          style={
            item && item.quantity > 1
              ? {
                  fontSize: `min(1rem, 20cqw, calc((100cqw - 1.25rem) / ${mark.length + quantityText.length + 1}))`,
                }
              : undefined
          }
        >
          {mark}
          {item && item.quantity > 1 ? (
            <span className="ml-0.5">
              <span className="text-[0.75em]">×</span>
              {quantityText}
            </span>
          ) : null}
        </span>
      ) : null}
      {item && item.quantity > 1 && !mark ? (
        <span
          className="text-ink absolute top-1 left-1 font-mono text-[clamp(0.75rem,20cqw,1rem)] leading-none font-semibold tracking-tight whitespace-nowrap [text-shadow:0_1px_2px_var(--color-paper)]"
          style={
            item.quantity > 9999
              ? {
                  // Leave room for the multiplier and 万 in narrow slots.
                  fontSize: `min(1rem, 20cqw, calc((100cqw - 0.5rem) / ${quantityText.length * 0.65 + 1}))`,
                }
              : undefined
          }
        >
          <span className="text-[0.75em]">×</span>
          {quantityText}
        </span>
      ) : null}
      {badge || item?.equipped ? (
        <StatusLabel
          size="sm"
          tone={badge?.tone ?? (item?.equipped && !badge ? 'good' : undefined)}
          className="bg-paper absolute top-0 right-1"
        >
          {badge?.text ?? '已装备'}
        </StatusLabel>
      ) : null}
    </>
  );
}

export function ItemSlot({
  item,
  children,
  quantityLabel = '持有',
  previewOptions,
  renderItemPreview,
  ...props
}: SlotProps & {
  item?: DisplayItem;
  children?: (close: () => void, focusTrigger: () => void) => ReactNode;
  quantityLabel?: '持有' | '库存' | '奖励' | '投入' | '产出' | '返还';
  previewOptions?: PreviewOptions;
  renderItemPreview?: (close: () => void) => ReactNode;
}) {
  return (
    <PreviewSlot
      {...props}
      item={item ? { ...item, ...itemPresentation(item) } : undefined}
      renderPreview={(close, focusTrigger) =>
        renderItemPreview
          ? renderItemPreview(close)
          : item && (
              <ItemPreview
                item={item}
                options={{ ...previewOptions, hideQuantity: true }}
                quantityLabel={quantityLabel}
                close={close}
                actions={children?.(close, focusTrigger)}
              />
            )
      }
    />
  );
}

const previewChange = new EventTarget();
let activePreviewId: string | null = null;
let restoringFocusTo: string | null = null;

function activatePreview(id: string | null) {
  if (activePreviewId === id) return;
  activePreviewId = id;
  previewChange.dispatchEvent(new Event('change'));
}

function subscribeToPreview(callback: () => void) {
  previewChange.addEventListener('change', callback);
  return () => previewChange.removeEventListener('change', callback);
}

function focusPreviewTrigger(id: string) {
  const previous = restoringFocusTo;
  restoringFocusTo = id;
  try {
    document.getElementById(id)?.focus({ preventScroll: true });
  } finally {
    restoringFocusTo = previous;
  }
}

/** Shared item and reward slot. Gesture handling belongs to the slot. */
export function PreviewSlot({
  item,
  selected,
  disabled,
  badge,
  slotMark,
  emptyLabel = '空格',
  emptyIcon = '·',
  className,
  onQuickAction,
  quickOnTouch,
  renderPreview,
  customTrigger,
  guideAnchor,
}: SlotProps & {
  item?: SlotItem;
  renderPreview: (close: () => void, focusTrigger: () => void) => ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const triggerId = useId();
  const popupId = `${triggerId}-preview`;
  const open = useSyncExternalStore(
    subscribeToPreview,
    () => activePreviewId === triggerId,
    () => false,
  );
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touchStart = useRef({ x: 0, y: 0 });
  const longPressed = useRef(false);
  const touchMoved = useRef(false);
  const pointer = useRef('');
  function cancel() {
    clearTimeout(timer.current);
  }
  function cancelTouch() {
    clearTimeout(touchTimer.current);
  }
  function close() {
    if (activePreviewId === triggerId) activatePreview(null);
  }
  function show() {
    cancel();
    if (item) activatePreview(triggerId);
  }
  function leave() {
    cancel();
    timer.current = setTimeout(close, 220);
  }
  const focusTrigger = () => focusPreviewTrigger(triggerId);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      clearTimeout(touchTimer.current);
      if (activePreviewId === triggerId) activatePreview(null);
    },
    [triggerId],
  );

  return (
    <Popover.Root
      open={open && !!item}
      onOpenChange={(next) => (next ? show() : close())}
    >
      <Popover.Trigger
        ref={trigger}
        id={triggerId}
        data-guide={guideAnchor}
        type="button"
        aria-label={
          customTrigger?.label ??
          [
            item
              ? `${item.name}${item.subtype ? `，${item.subtype}` : ''}${slotMark ? `，${slotMark}` : ''}，${item.quantity}件`
              : emptyLabel || '空格',
            badge?.text ?? (item?.equipped ? '已装备' : undefined),
          ]
            .filter(Boolean)
            .join('，')
        }
        aria-expanded={item ? open : undefined}
        aria-controls={open ? popupId : undefined}
        aria-disabled={disabled || (!item && !onQuickAction)}
        tabIndex={!item && !onQuickAction ? -1 : undefined}
        aria-haspopup={item ? 'dialog' : undefined}
        className={cn(
          'bg-paper border-ink/20 hover:border-crimson/50 @container relative aspect-square min-h-0 min-w-0 cursor-pointer overflow-hidden border text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2',
          quickOnTouch &&
            'touch-manipulation select-none [-webkit-touch-callout:none]',
          selected && 'outline-crimson/50 outline outline-offset-1',
          disabled && 'cursor-default opacity-60',
          className,
        )}
        onPointerDown={(e) => {
          pointer.current = e.pointerType;
          longPressed.current = false;
          touchMoved.current = false;
          if (e.pointerType === 'touch' && quickOnTouch && item) {
            touchStart.current = { x: e.clientX, y: e.clientY };
            cancelTouch();
            touchTimer.current = setTimeout(() => {
              longPressed.current = true;
              show();
            }, 500);
          }
        }}
        onPointerMove={(e) => {
          if (
            e.pointerType === 'touch' &&
            quickOnTouch &&
            (Math.abs(e.clientX - touchStart.current.x) > 10 ||
              Math.abs(e.clientY - touchStart.current.y) > 10)
          ) {
            touchMoved.current = true;
            cancelTouch();
          }
        }}
        onPointerUp={cancelTouch}
        onTouchEnd={(event) => {
          // A long press may open the preview under the finger. Release must not click it.
          if (longPressed.current) event.preventDefault();
        }}
        onPointerCancel={() => {
          if (quickOnTouch) touchMoved.current = true;
          cancelTouch();
        }}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse' && item) {
            cancel();
            timer.current = setTimeout(show, 350);
          }
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') leave();
          else if (e.pointerType === 'touch') cancelTouch();
        }}
        onContextMenu={(e) => {
          if (quickOnTouch) e.preventDefault();
        }}
        onFocus={(e) => {
          if (
            restoringFocusTo !== triggerId &&
            e.currentTarget.matches(':focus-visible')
          )
            show();
        }}
        onKeyDown={(event) => {
          pointer.current = '';
          longPressed.current = false;
          touchMoved.current = false;
          if (event.key === 'Escape' && open) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
        onClick={(event) => {
          event.preventBaseUIHandler();
          if (longPressed.current || touchMoved.current) {
            longPressed.current = false;
            touchMoved.current = false;
            return;
          }
          if (
            onQuickAction &&
            (pointer.current !== 'touch' || !item || quickOnTouch) &&
            !disabled
          ) {
            close();
            onQuickAction();
          } else show();
        }}
      >
        {customTrigger && item ? (
          customTrigger.render(item)
        ) : (
          <ItemSlotFace
            item={item}
            badge={badge}
            slotMark={slotMark}
            emptyLabel={emptyLabel}
            emptyIcon={emptyIcon}
            actionable={!!onQuickAction}
          />
        )}
      </Popover.Trigger>
      {open && item && (
        <Popover.Portal>
          <Popover.Positioner
            anchor={trigger}
            side="right"
            align="start"
            sideOffset={8}
            collisionPadding={8}
            className="z-[75]"
          >
            <Popover.Popup
              id={popupId}
              ref={panel}
              initialFocus={false}
              finalFocus={(type) => {
                if (type === 'keyboard') focusTrigger();
                return false;
              }}
              aria-label={item.name}
              onPointerEnter={cancel}
              onPointerLeave={(event) => {
                if (
                  event.pointerType === 'mouse' &&
                  !panel.current?.contains(document.activeElement)
                )
                  leave();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Tab') event.stopPropagation();
              }}
              className="bg-bgpaper text-ink border-ink/30 max-h-(--available-height) w-80 max-w-(--available-width) overflow-y-auto overscroll-contain border p-3 text-sm leading-6 wrap-anywhere shadow-xl"
            >
              {renderPreview(close, focusTrigger)}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      )}
    </Popover.Root>
  );
}
