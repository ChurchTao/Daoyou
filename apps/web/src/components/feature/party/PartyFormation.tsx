import { InkButton, InkSelect } from '@app/components/ui';
import type { PartyView } from '@daoyou/contracts/party';
import {
  FORMATION_DIAGRAMS,
  FORMATIONS,
} from '@daoyou/game-content/formations';
import { FormationIdSchema } from '@daoyou/game-domain/formations';
import { formationEffectLabels } from '@daoyou/game-rules/formations';
import { useState } from 'react';
import { useParty } from './useParty';

export function PartyFormation({
  party,
  editable,
}: {
  party: PartyView;
  editable: boolean;
}) {
  const { actorId } = useParty();
  const formation = party.formation?.formationId
    ? FORMATIONS[party.formation.formationId]
    : undefined;
  const seat = formation?.seats[party.formation?.seats.indexOf(actorId) ?? -1];
  return (
    <section className="border-ink-border border-t pt-3">
      <p className="text-sm font-semibold">
        {formation?.name ?? '普通阵'}
        {seat ? ` · ${seat.name}` : ''}
      </p>
      {seat ? (
        <p className="text-ink-secondary text-sm">
          {formationEffectLabels(seat.effects).join(' · ')}
        </p>
      ) : null}
      {party.members.length < 4 ? (
        <p className="text-ink-secondary text-sm">需要 4 名修士参战。</p>
      ) : (
        <details className="mt-2">
          <summary className="text-teal cursor-pointer text-sm">
            {editable ? '布阵' : '查看阵位'}
          </summary>
          <FormationSeats
            key={JSON.stringify([party.id, party.revision, party.formation])}
            party={party}
            editable={editable}
          />
        </details>
      )}
    </section>
  );
}

function FormationSeats({
  party,
  editable,
}: {
  party: PartyView;
  editable: boolean;
}) {
  const { busy, send } = useParty();
  const [formationId, setFormationId] = useState(
    party.formation?.formationId ?? null,
  );
  const [seats, setSeats] = useState(
    () =>
      party.formation?.seats ??
      party.members.map((member) => member.cultivatorId),
  );
  const [selected, setSelected] = useState<number | null>(null);
  const available = party.availableFormations ?? [];
  const formation = formationId ? FORMATIONS[formationId] : undefined;
  const diagram = formationId ? FORMATION_DIAGRAMS[formationId] : undefined;
  const maySave = formationId === null || available.includes(formationId);
  const changed =
    formationId !== (party.formation?.formationId ?? null) ||
    seats.some(
      (id, index) =>
        id !==
        (party.formation?.seats ??
          party.members.map((member) => member.cultivatorId))[index],
    );

  function swap(index: number) {
    if (selected === null) {
      setSelected(index);
      return;
    }
    setSelected(null);
    if (selected === index) return;
    setSeats(
      seats.map((id, at) =>
        at === selected ? seats[index] : at === index ? seats[selected] : id,
      ),
    );
  }

  return (
    <div className="mt-2 space-y-3">
      {editable ? (
        <InkSelect
          aria-label="阵法"
          value={formationId ?? ''}
          onChange={(value) => {
            const next = FormationIdSchema.safeParse(value);
            setFormationId(next.success ? next.data : null);
            setSelected(null);
          }}
        >
          <option value="">普通阵</option>
          {FormationIdSchema.options.map((id) => (
            <option key={id} value={id}>
              {FORMATIONS[id].name} ·{' '}
              {available.includes(id) ? FORMATIONS[id].purpose : '队伍未学'}
            </option>
          ))}
        </InkSelect>
      ) : null}
      {formation && !maySave ? (
        <p className="text-ink-secondary text-sm">
          研习记载此阵的阵法秘籍后可启用。
        </p>
      ) : null}
      {editable || formation ? (
        <p className="text-ink-secondary text-xs">
          {editable ? '点选两席互换。' : ''}
          {formation ? '灵兽随主人继承本席效果。' : ''}
        </p>
      ) : null}
      <ul
        className={
          diagram
            ? 'grid grid-cols-3 items-center gap-1.5'
            : 'grid grid-cols-2 gap-2'
        }
      >
        {diagram?.marks
          ? Object.entries(diagram.marks).map(([key, mark]) => {
              const position = Number(key) - 1;
              return (
                <li
                  key={key}
                  aria-hidden="true"
                  className="text-ink-secondary/60 text-center text-xs"
                  style={{
                    gridColumn: (position % 3) + 1,
                    gridRow: Math.floor(position / 3) + 1,
                  }}
                >
                  {mark}
                </li>
              );
            })
          : null}
        {seats.map((id, index) => {
          const seat = formation?.seats[index];
          const memberName = party.members.find(
            (member) => member.cultivatorId === id,
          )?.name;
          const position = diagram ? diagram.positions[index] - 1 : index;
          const name = seat ? (
            <>
              <span className="block">{seat.name}</span>
              <span className="block break-all">{memberName}</span>
            </>
          ) : (
            memberName
          );
          return (
            <li
              key={id}
              className="min-w-0"
              style={
                diagram
                  ? {
                      gridColumn: (position % 3) + 1,
                      gridRow: Math.floor(position / 3) + 1,
                    }
                  : undefined
              }
            >
              {editable ? (
                <InkButton
                  variant={selected === index ? 'primary' : 'secondary'}
                  className="h-auto min-h-11 w-full px-1 py-1.5 text-center leading-tight whitespace-normal"
                  aria-pressed={selected === index}
                  onClick={() => swap(index)}
                >
                  {name}
                </InkButton>
              ) : (
                <p className="text-sm font-semibold">{name}</p>
              )}
              {seat ? (
                <p className="text-ink-secondary mt-1 text-center text-xs">
                  {formationEffectLabels(seat.effects).join(' · ')}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {editable ? (
        <InkButton
          variant="primary"
          disabled={!changed || !maySave || busy}
          onClick={() => {
            void send({
              type: 'set_formation',
              partyId: party.id,
              expectedRevision: party.revision,
              selection: { formationId, seats },
            });
          }}
        >
          保存阵位
        </InkButton>
      ) : null}
    </div>
  );
}
