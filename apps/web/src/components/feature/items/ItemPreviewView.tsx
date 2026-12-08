import {
  Accordion,
  Collapsible,
} from '@app/components/design-system/disclosure';
import { GameIcon } from '@app/components/ui/GameIcon';
import { cn } from '@app/lib/cn';
import type { ReactNode } from 'react';
import type {
  HeaderEntry,
  ItemPreviewModel,
  PreviewEntry,
  PreviewLine,
  PreviewSection,
  PreviewTone,
} from './presentation/types';

const tones: Record<PreviewTone, string> = {
  normal: 'text-ink',
  accent: 'text-tier-xuan',
  positive: 'text-teal',
  warning: 'text-crimson',
  muted: 'text-ink-secondary',
};
function PreviewLineView({
  row,
  tone = 'normal',
}: {
  row: PreviewLine;
  tone?: PreviewTone;
}) {
  return (
    <div
      className={cn(
        row.label &&
          (row.layout === 'spread'
            ? 'flex justify-between gap-x-3'
            : 'grid grid-cols-[minmax(0,5.5em)_minmax(0,1fr)] gap-x-2'),
        tones[row.tone ?? tone],
      )}
    >
      {row.label ? <span>{row.label}</span> : null}
      <span
        className={cn(
          'min-w-0 whitespace-pre-line',
          row.numeric && 'font-mono',
          row.valueColor,
          row.layout === 'spread' && 'shrink-0',
        )}
      >
        {row.value}
        {row.comparison ? (
          <span
            className={cn('ml-2 whitespace-nowrap', tones[row.comparison.tone])}
          >
            {row.comparison.value}
          </span>
        ) : null}
      </span>
    </div>
  );
}
function PreviewEntries({
  entries,
  tone,
}: {
  entries: PreviewEntry[];
  tone?: PreviewTone;
}) {
  return (
    <div className="space-y-1">
      {entries.map((entry, index) =>
        entry.kind === 'disclosure' ? (
          <Collapsible.Root key={index}>
            <Collapsible.Trigger
              className={cn(
                'cursor-pointer',
                tones[entry.tone ?? tone ?? 'normal'],
              )}
            >
              {entry.title}
            </Collapsible.Trigger>
            <Collapsible.Panel className="mt-1 space-y-1 pl-3">
              {entry.rows.map((row, rowIndex) => (
                <PreviewLineView key={rowIndex} row={row} />
              ))}
            </Collapsible.Panel>
          </Collapsible.Root>
        ) : (
          <PreviewLineView key={index} row={entry} tone={tone} />
        ),
      )}
    </div>
  );
}
function ItemPreviewSections({ sections }: { sections: PreviewSection[] }) {
  const visible = sections.filter((section) => section.entries.length);
  if (!visible.length) return null;
  return (
    <Accordion.Root multiple className="space-y-3">
      {visible.map((section, index) =>
        section.collapsible ? (
          <Accordion.Item
            value={`${section.title}-${index}`}
            key={`${section.title}-${index}`}
            className="space-y-1"
          >
            <Accordion.Header>
              <Accordion.Trigger className="focus-visible:outline-crimson dark:text-wood cursor-pointer font-medium text-amber-800 focus-visible:outline-2">
                {section.title}
              </Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Panel className="pl-3">
              <PreviewEntries entries={section.entries} tone={section.tone} />
            </Accordion.Panel>
          </Accordion.Item>
        ) : (
          <section key={`${section.title}-${index}`} className="space-y-1">
            <h3 className="dark:text-wood font-medium text-amber-800">
              {section.title}
            </h3>
            <div className="pl-3">
              <PreviewEntries entries={section.entries} tone={section.tone} />
            </div>
          </section>
        ),
      )}
    </Accordion.Root>
  );
}
function PreviewHeaderEntry({ entry }: { entry: HeaderEntry }) {
  if (entry.kind === 'field')
    return (
      <p className="dark:text-wood text-amber-800">
        <span className="text-ink-secondary">{entry.label}：</span>
        {entry.value}
      </p>
    );
  return (
    <p className="text-ink-secondary">
      {entry.kind === 'quantity' ? (
        <>
          {entry.label} <span className="font-mono">{entry.value}</span>
        </>
      ) : (
        entry.value
      )}
    </p>
  );
}
type PreviewChrome = {
  close?: () => void;
  actions?: ReactNode;
  context?: string;
};
/** 纯渲染层：不读取物品定义，不决定类型特有的字段。 */
export function ItemPreviewView({
  model,
  close,
  actions,
  context,
}: { model: ItemPreviewModel } & PreviewChrome) {
  return (
    <div className="text-ink space-y-3 text-sm leading-6 [overflow-wrap:anywhere]">
      <header className="border-ink/15 flex items-start gap-2.5 border-b pb-2">
        <div
          className="border-ink/20 bg-paper flex size-12 shrink-0 items-center justify-center rounded-sm border text-3xl"
          aria-hidden="true"
        >
          <GameIcon value={model.icon} purpose="artwork" />
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <h2
            className={cn(
              model.titleColor,
              'text-base leading-6 font-semibold',
            )}
          >
            {model.title}
          </h2>
          <div className="space-y-0.5">
            {model.header.map((entry, index) => (
              <PreviewHeaderEntry key={index} entry={entry} />
            ))}
          </div>
        </div>
        {close ? (
          <button
            type="button"
            aria-label="关闭物品预览"
            onClick={close}
            className="text-ink-secondary hover:text-ink -mt-1 -mr-1 flex size-8 shrink-0 cursor-pointer items-center justify-center"
          >
            ×
          </button>
        ) : null}
      </header>
      {context ? <p className="text-ink-secondary">{context}</p> : null}
      <ItemPreviewSections sections={model.sections} />
      {model.description ? (
        <section
          aria-label="道具描述"
          className={cn(
            'text-ink-secondary',
            (model.sections.some((section) => section.entries.length) ||
              context) &&
              'border-ink/15 border-t pt-2',
          )}
        >
          <p className="whitespace-pre-line">{model.description}</p>
        </section>
      ) : null}
      {actions ? (
        <footer className="border-ink/15 space-y-2 border-t pt-2">
          {actions}
        </footer>
      ) : null}
    </div>
  );
}
