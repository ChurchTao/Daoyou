import { Button } from '@app/components/design-system/button';
import { InfoPopover } from '@app/components/design-system/popover';
import {
  combatStatusTerm,
  parseCombatDescription,
  type CombatTerm,
} from '@daoyou/game-content/combat/terms';
import { useState, type ReactNode } from 'react';

const statusTriggerClass =
  'inline cursor-help border-0 bg-transparent p-0 align-baseline font-[inherit] text-inherit underline decoration-dashed decoration-current/70 underline-offset-4 focus-visible:outline-ink focus-visible:outline-2 focus-visible:outline-offset-2';

/** 状态名。有说明时用虚线下划线展开，悬停或点击都能看到。 */
export function StatusMention({
  id,
  name,
  description,
}: {
  id?: string;
  name: string;
  description?: string;
}) {
  const status = description
    ? { name, description }
    : id && combatStatusTerm(id);
  if (!status) return <>{name}</>;
  return (
    <InfoPopover
      label={`${status.name}说明`}
      title={status.name}
      trigger={
        <Button variant="icon" className={statusTriggerClass}>
          {name}
        </Button>
      }
    >
      <TermExplanation name={status.name} text={status.description} />
    </InfoPopover>
  );
}

// 同时只打开1个浮层，释义中的术语在原浮层内展开。
function TermExplanation({ name, text }: { name: string; text: string }) {
  const [selected, setSelected] = useState<CombatTerm>();
  return (
    <>
      {renderDescription(text, (term, key) =>
        term.name === name ? (
          term.name
        ) : (
          <Button
            key={key}
            variant="icon"
            className={statusTriggerClass}
            onMouseEnter={() => setSelected(term)}
            onFocus={() => setSelected(term)}
            onClick={() => setSelected(term)}
          >
            {term.name}
          </Button>
        ),
      )}
      {selected && (
        <p aria-live="polite" className="text-ink-secondary mt-2">
          <strong>{selected.name}</strong> ·{' '}
          {renderDescription(selected.description, (term) => term.name)}
        </p>
      )}
    </>
  );
}

function renderDescription(
  text: string,
  mention: (term: CombatTerm, key: number) => ReactNode,
) {
  return parseCombatDescription(text).map((part, index) => {
    if (part.kind === 'term') return mention(part.term, index);
    if (part.kind === 'number')
      return (
        <span key={index} className="font-mono">
          {part.text}
        </span>
      );
    return part.text;
  });
}

export function SkillDescription({ text }: { text: string }) {
  return renderDescription(text, (term, key) => (
    <StatusMention key={key} {...term} />
  ));
}
