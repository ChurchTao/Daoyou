import { Button } from '@app/components/design-system/button';
import { InfoPopover } from '@app/components/design-system/popover';
import { STANDARD_ENEMY_STATUSES } from '@daoyou/game-content/combat/enemies';
import { EXORCISM_STATUS_DEFS } from '@daoyou/game-content/dungeon/exorcism';
import { sectStatusDetails } from '@daoyou/game-content/sects';
import { useState, type ReactNode } from 'react';
import { skillTerms, skillToken } from './skillTerms';

const statuses = sectStatusDetails();
for (const { id, name, description } of [
  ...EXORCISM_STATUS_DEFS,
  ...STANDARD_ENEMY_STATUSES,
]) {
  if (description) statuses[id] = { name, description };
}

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
  const status = description ? { name, description } : id && statuses[id];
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

type Term = { name: string; description: string };

// 同时只打开1个浮层，释义中的术语在原浮层内展开。
function TermExplanation({ name, text }: { name: string; text: string }) {
  const [selected, setSelected] = useState<Term>();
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
          {selected.description.replace(
            /\[\[([a-z0-9_.]+)\]\]/g,
            (token, id) => statuses[id]?.name ?? token,
          )}
        </p>
      )}
    </>
  );
}

function renderDescription(
  text: string,
  mention: (term: Term, key: number) => ReactNode,
) {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(skillToken)) {
    const [token, id] = match;
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const description = skillTerms.get(token);
    const term = id
      ? statuses[id]
      : description
        ? { name: token, description }
        : undefined;
    if (term) nodes.push(mention(term, match.index));
    else if (id) nodes.push(token);
    else
      nodes.push(
        <span key={match.index} className="font-mono">
          {token}
        </span>,
      );
    last = match.index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function SkillDescription({ text }: { text: string }) {
  return renderDescription(text, (term, key) => (
    <StatusMention key={key} {...term} />
  ));
}
