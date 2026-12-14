import { Button } from '@app/components/design-system/button';

import { AttributePointInput } from '@app/components/feature/cultivator/AttributePointInput';
import type { Dispatch, ReactNode, SetStateAction } from 'react';

/** Controlled draft only; the caller owns domain previews and confirmation/submission. */
export function AttributeAllocation<K extends string>({
  attributes,
  available,
  draft,
  onChange,
  disabled = false,
  onConfirm,
  headerAction,
}: {
  attributes: readonly { id: K; label: string; value: number }[];
  available: number;
  draft: Record<K, number>;
  onChange: Dispatch<SetStateAction<Record<K, number>>>;
  disabled?: boolean;
  onConfirm: () => void;
  headerAction?: ReactNode;
}) {
  const total = attributes.reduce(
    (sum, attribute) => sum + draft[attribute.id],
    0,
  );
  return (
    <section className="border-ink/15 border-t pt-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-teal text-sm">属性加点</h3>
        <div className="flex items-center gap-2">
          <span className="text-ink-secondary text-xs" aria-live="polite">
            待分配 <span className="font-mono">{available - total}</span>
            {total > 0 ? (
              <>
                {' '}
                · 已预分配 <span className="font-mono">{total}</span>
              </>
            ) : null}
          </span>
          {headerAction}
        </div>
      </div>
      <div
        className={`grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 ${attributes.length === 6 ? 'lg:grid-cols-6' : 'lg:grid-cols-5'}`}
      >
        {attributes.map((attribute) => (
          <div key={attribute.id} className="min-w-0">
            <p className="text-ink-secondary mb-1 text-xs">{attribute.label}</p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <p className="font-mono text-sm">
                {attribute.value + draft[attribute.id]}
                {draft[attribute.id] > 0 ? (
                  <span className="text-teal ml-1 text-xs">
                    +{draft[attribute.id]}
                  </span>
                ) : null}
              </p>
              {available > 0 ? (
                <AttributePointInput
                  label={attribute.label}
                  points={draft[attribute.id]}
                  remaining={available - total}
                  disabled={disabled}
                  onChange={(update) =>
                    onChange((previous) => {
                      const spentElsewhere = attributes.reduce(
                        (sum, entry) =>
                          entry.id === attribute.id
                            ? sum
                            : sum + previous[entry.id],
                        0,
                      );
                      return {
                        ...previous,
                        [attribute.id]: Math.max(
                          0,
                          Math.min(
                            available - spentElsewhere,
                            update(previous[attribute.id]),
                          ),
                        ),
                      };
                    })
                  }
                />
              ) : null}
            </div>
          </div>
        ))}
      </div>
      {available > 0 ? (
        <div className="mt-3 flex justify-end gap-3">
          <Button
            variant="secondary"
            disabled={disabled || total === 0}
            onClick={() =>
              onChange(
                (previous) =>
                  Object.fromEntries(
                    Object.keys(previous).map((key) => [key, 0]),
                  ) as Record<K, number>,
              )
            }
          >
            重置
          </Button>
          <Button
            variant="primary"
            disabled={disabled || total === 0}
            onClick={onConfirm}
          >
            确认分配
          </Button>
        </div>
      ) : null}
    </section>
  );
}
