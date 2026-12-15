import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { Button } from '@app/components/design-system/button';
import { Disclosure, DisclosureSummary } from '@app/components/design-system/disclosure';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';

import type { PartyView } from '@daoyou/contracts/party';
import { FORMATIONS } from '@daoyou/game-content/formations';
import {
  FormationIdSchema,
  type FormationEffects,
} from '@daoyou/game-domain/formations';
import { formationEffectLabels } from '@daoyou/game-rules/formations';
import { useEffect, useRef, useState } from 'react';
import { FormationDiagram } from './FormationDiagram';
import { useParty } from './useParty';

const normalSeats = ['前左', '前右', '后左', '后右'];
const reducedEffects: ReadonlySet<keyof FormationEffects> = new Set([
  'physicalTaken',
  'spellTaken',
  'sealTaken',
]);

function SeatEffects({ effects }: { effects?: FormationEffects }) {
  if (!effects)
    return <p className="text-ink-secondary text-sm">此阵位无增益</p>;

  return (
    <ul className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm font-semibold">
      {(Object.entries(effects) as [keyof FormationEffects, number][]).map(
        ([key, value]) => {
          const [label] = formationEffectLabels({ [key]: value });
          if (!label) return null;
          const split = label.lastIndexOf(' ');
          const beneficial = reducedEffects.has(key) ? value < 0 : value > 0;
          return (
            <li key={key} className={beneficial ? 'text-teal' : 'text-crimson'}>
              {label.slice(0, split)}{' '}
              <span className="font-mono">{label.slice(split + 1)}</span>
            </li>
          );
        },
      )}
    </ul>
  );
}

export function PartyFormation({
  party,
  editable,
  visible,
}: {
  party: PartyView;
  editable: boolean;
  visible: boolean;
}) {
  const { actorId, busy, send } = useParty();
  const publishedId = party.formation?.formationId ?? null;
  const publishedSeats =
    party.formation?.seats ??
    party.members.map((member) => member.cultivatorId);
  const [draft, setDraft] = useState(() => ({
    formationId: publishedId,
    seats: publishedSeats,
  }));
  const [selected, setSelected] = useState(() =>
    Math.max(0, publishedSeats.indexOf(actorId)),
  );
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (visible) headingRef.current?.focus({ preventScroll: true });
  }, [visible]);

  const formationId = editable ? draft.formationId : publishedId;
  const formation = formationId ? FORMATIONS[formationId] : undefined;
  const available = party.availableFormations ?? [];
  const name = formation?.name ?? '普通阵';
  const ids = editable ? draft.seats : publishedSeats;
  const seats = ids.map((id, index) => ({
    name: formation?.seats[index].name ?? normalSeats[index],
    member:
      party.members.find((member) => member.cultivatorId === id) ??
      party.members[index],
  }));
  const selectedSeat = seats[selected];
  const changed =
    draft.formationId !== publishedId ||
    draft.seats.some((id, index) => id !== publishedSeats[index]);

  function chooseFormation(value: string) {
    const parsed = FormationIdSchema.safeParse(value);
    if (value !== '' && (!parsed.success || !available.includes(parsed.data)))
      return;
    setDraft((current) => ({
      ...current,
      formationId: parsed.success ? parsed.data : null,
    }));
  }

  function swapSeats(from: number, to: number) {
    const next = [...draft.seats];
    [next[to], next[from]] = [next[from], next[to]];
    setDraft({ ...draft, seats: next });
    setSelected(to);
  }

  function resetDraft() {
    headingRef.current?.focus({ preventScroll: true });
    setDraft({ formationId: publishedId, seats: publishedSeats });
    setSelected(Math.max(0, publishedSeats.indexOf(actorId)));
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label="阵法视图">
      <VerticalScroll
        label="阵法配置"
        className="flex-1"
        contentClassName="space-y-4 pt-2 pr-2 pb-4 pl-1"
      >
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <h3
              ref={headingRef}
              tabIndex={-1}
              className="font-heading text-ink text-3xl leading-tight outline-none sm:text-4xl"
            >
              {name}
            </h3>
            <p className="text-ink-secondary mt-1 text-sm">
              {formation?.purpose ?? '无阵位增益'}
            </p>
          </div>
          {editable && (
            <SelectField
              size="sm"
              aria-label="切换阵法"
              value={formationId ?? ''}
              onValueChange={chooseFormation}
              disabled={busy}
            >
              <SelectOption value="">普通阵</SelectOption>
              {FormationIdSchema.options.map((id) => (
                <SelectOption
                  key={id}
                  value={id}
                  disabled={!available.includes(id)}
                >
                  {FORMATIONS[id].name}
                </SelectOption>
              ))}
            </SelectField>
          )}
        </div>
        <FormationDiagram
          id={formationId}
          label={`${name}阵位`}
          seats={seats}
          actorId={actorId}
          leaderId={party.leaderId}
          selected={selected}
          canReorder={editable && !busy}
          onSelect={setSelected}
          onSwap={swapSeats}
        />
        <div className="border-ink/15 bg-paper-2/70 rounded-sm border px-3 py-2.5 sm:px-4">
          <div className="min-w-0" aria-live="polite">
            <div className="mb-1 flex flex-wrap items-baseline gap-x-2">
              <h4 className="text-ink text-lg font-semibold">
                {selectedSeat.name}
              </h4>
              <span className="text-ink-secondary text-sm wrap-anywhere">
                {selectedSeat.member.name}
              </span>
            </div>
            <SeatEffects effects={formation?.seats[selected].effects} />
          </div>
          {formation && (
            <p className="text-ink-secondary mt-2 text-xs">
              灵兽随主人继承本席效果。
            </p>
          )}
        </div>
        {formation && (
          <Disclosure className="text-ink-secondary text-sm">
            <DisclosureSummary>阵法来历</DisclosureSummary>
            <p className="mt-2 leading-6">{formation.description}</p>
          </Disclosure>
        )}
      </VerticalScroll>
      {editable && (
        <footer className="border-ink/15 bg-bgpaper flex shrink-0 flex-wrap items-center justify-between gap-x-2 border-t pt-2 pb-1">
          <span className="text-ink-secondary text-sm">
            {changed ? '布阵草稿未保存' : '拖动头像换位'}
          </span>
          <div className="ml-auto flex items-center gap-x-1">
            {changed && (
              <Button
                variant="secondary"
                className="min-h-11"
                onClick={resetDraft}
                disabled={busy}
              >
                重置
              </Button>
            )}
            <Button
              variant="primary"
              className="min-h-11"
              disabled={!changed}
              loading={busy}
              loadingLabel="保存中……"
              onClick={() =>
                void send({
                  type: 'set_formation',
                  partyId: party.id,
                  expectedRevision: party.revision,
                  selection: draft,
                })
              }
            >
              保存阵位
            </Button>
          </div>
        </footer>
      )}
    </section>
  );
}
