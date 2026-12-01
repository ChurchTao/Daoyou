import { BeastRestButton } from '@app/components/feature/beasts/BeastRestButton';
import { CharacterCardContent } from '@app/components/feature/character-card/CharacterCardContent';
import { CharacterCardDialog } from '@app/components/feature/character-card/CharacterCardDialog';
import { ConsumableUseActions } from '@app/components/feature/items/ConsumableUseActions';
import { InventoryItems } from '@app/components/feature/items/InventoryItems';
import { PartyMemberCard } from '@app/components/feature/party/PartyMemberCard';
import { useParty } from '@app/components/feature/party/useParty';
import { usePartyVitals } from '@app/components/feature/party/usePartyVitals';
import { ActivityCardInfoButton } from '@app/components/feature/weekly-activity/ActivityCardInfoButton';
import { GameIcon } from '@app/components/ui/GameIcon';
import { useInventoryBag } from '@app/lib/resources/bag';
import { useCultivatorIdentity } from '@app/lib/resources/player';
import type {
  InvasionCommand,
  InvasionStatus,
} from '@daoyou/contracts/invasion';
import type { InventoryView } from '@daoyou/contracts/inventory';
import {
  INVASION_CARDS,
  INVASION_CARD_COPY,
  type InvasionCard,
} from '@daoyou/game-domain/invasion';
import { useEffect, useId, useRef, useState } from 'react';

type Team = NonNullable<InvasionStatus['team']>;
type Send = (input: InvasionCommand) => Promise<boolean>;

function CampFoodSlots({
  team,
  disabled,
  send,
}: {
  team: Team;
  disabled: boolean;
  send: Send;
}) {
  const bag = useInventoryBag();
  const identity = useCultivatorIdentity();
  const ids = new Set(team.recovery.map(({ id }) => id));
  const items = (bag.data?.items ?? []).filter((item) => ids.has(item.id));
  async function use(
    item: InventoryView['items'][number],
    quantity: number,
    close?: () => void,
  ) {
    if (
      await send({
        type: 'recover',
        itemId: item.id,
        revision: item.revision,
        quantity,
        requestId: crypto.randomUUID(),
      })
    ) {
      close?.();
      await bag.reload();
    }
  }

  return (
    <section className="invasion-supplies" aria-label="丹药与灵果">
      <div className="invasion-section-heading">
        <h3>丹药与灵果</h3>
      </div>
      {items.length ? (
        <InventoryItems
          items={items}
          compact
          quickTouchHint
          className="grid-cols-[repeat(auto-fill,minmax(3.9rem,4.5rem))] gap-2"
          slotProps={(item) => {
            const available = !!item && !disabled;
            return {
              previewOptions: { realm: identity.data?.cultivator.realm },
              quickOnTouch: available,
              onQuickAction: available ? () => void use(item, 1) : undefined,
              children: item
                ? (close) =>
                    available ? (
                      <ConsumableUseActions
                        item={item}
                        pending={disabled}
                        onUse={(quantity) => void use(item, quantity, close)}
                      />
                    ) : (
                      <p className="text-ink-secondary text-sm">
                        当前暂不可服用
                      </p>
                    )
                : undefined,
            };
          }}
        />
      ) : (
        <p className="invasion-note">暂无可服用的丹药或灵果。</p>
      )}
    </section>
  );
}

function InvasionHand({
  hand,
  disabled,
  canSelect,
  send,
}: {
  hand: Team['self'];
  disabled: boolean;
  canSelect: boolean;
  send: Send;
}) {
  const [open, setOpen] = useState<InvasionCard | null>(null);
  const [preview, setPreview] = useState<{
    card: InvasionCard;
    input: 'pointer' | 'focus';
  } | null>(null);
  const detailId = useId();
  const detailRef = useRef<HTMLDivElement>(null);
  const cards = INVASION_CARDS.filter((card) => hand.cards[card]);
  const detail = open ?? preview?.card ?? hand.selected;

  useEffect(() => {
    if (open) detailRef.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  return (
    <section
      className="invasion-hand"
      aria-label="增益卡"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || (!open && !preview)) return;
        event.stopPropagation();
        setOpen(null);
        setPreview(null);
      }}
    >
      <div className="invasion-section-heading">
        <h3>增益卡</h3>
        <span>选用 1 张，开战扣除</span>
      </div>
      {cards.length ? (
        <details>
          <summary>
            {hand.selected
              ? `已选 · ${INVASION_CARD_COPY[hand.selected].name}`
              : '选择增益卡'}
            （{cards.length} 种）
          </summary>
          <div className="invasion-deck">
            {cards.map((card) => {
              const selected = hand.selected === card;
              const shown = detail === card;
              const { name } = INVASION_CARD_COPY[card];
              const clearPreview = (input: 'pointer' | 'focus') => {
                setPreview((current) =>
                  current?.card === card && current.input === input
                    ? null
                    : current,
                );
              };
              return (
                <div className="invasion-card-slot" key={card}>
                  <button
                    className="invasion-card"
                    type="button"
                    aria-pressed={selected}
                    disabled={disabled || (!canSelect && !selected)}
                    onClick={() =>
                      void send({ type: 'card', card: selected ? null : card })
                    }
                  >
                    <span className="invasion-card-top">
                      <small className="font-mono">×{hand.cards[card]}</small>
                      {selected && <span>已选</span>}
                    </span>
                    <span className="invasion-card-picture">
                      <GameIcon
                        value={`icon:invasion-${card}`}
                        purpose="artwork"
                        className="invasion-card-art"
                      />
                    </span>
                    <strong>{name}</strong>
                  </button>
                  <ActivityCardInfoButton
                    aria-label={`查看${name}效果`}
                    aria-expanded={shown}
                    aria-controls={shown ? detailId : undefined}
                    aria-describedby={shown ? detailId : undefined}
                    onPointerEnter={(event) => {
                      if (event.pointerType === 'mouse' && !open) {
                        setPreview({ card, input: 'pointer' });
                      }
                    }}
                    onPointerLeave={() => clearPreview('pointer')}
                    onFocus={(event) => {
                      if (
                        event.currentTarget.matches(':focus-visible') &&
                        !open
                      ) {
                        setPreview({ card, input: 'focus' });
                      }
                    }}
                    onBlur={() => clearPreview('focus')}
                    onClick={() => {
                      setPreview(null);
                      setOpen((current) => (current === card ? null : card));
                    }}
                  />
                </div>
              );
            })}
          </div>
        </details>
      ) : (
        <p className="invasion-note">手中暂无增益卡。</p>
      )}
      {detail && (
        <div className="invasion-card-detail" id={detailId} ref={detailRef}>
          <strong>{INVASION_CARD_COPY[detail].name}</strong>
          <p>{INVASION_CARD_COPY[detail].effect}</p>
        </div>
      )}
    </section>
  );
}

export function InvasionPreparation({
  team,
  playerId,
  currentWave,
  enabled,
  send,
}: {
  team: Team;
  playerId?: string;
  currentWave: number;
  enabled: boolean;
  send: Send;
}) {
  const { actorId, value } = useParty();
  const staging = team.phase === 'assembling';
  const states = usePartyVitals(
    actorId,
    value?.roleMismatch ? undefined : (value?.party ?? undefined),
    staging ? 'all' : 'presence',
  );
  const [cardId, setCardId] = useState<string | null>(null);
  const self = team.members.find((member) => member.cultivatorId === playerId);
  const vitals = (id: string) =>
    team.resources[id] ?? states?.data?.[id]?.vitals ?? null;
  const others = team.members.filter(
    (member) => member.cultivatorId !== playerId,
  );
  function memberRow(member: Team['members'][number]) {
    return (
      <PartyMemberCard
        member={member}
        self={member.cultivatorId === playerId}
        captain={member.cultivatorId === team.captainId}
        online={states?.data?.[member.cultivatorId]?.online}
        sectName={states?.data?.[member.cultivatorId]?.sectName}
        vitals={vitals(member.cultivatorId)}
        onInspect={() => setCardId(member.cultivatorId)}
      />
    );
  }
  return (
    <div className="invasion-preparation">
      <section className="invasion-vitals" aria-label="出战状态">
        <div className="invasion-section-heading">
          <h3>出战状态</h3>
          <span>
            本期已过 <b className="font-mono">{currentWave}</b> 波
          </span>
        </div>
        {self && memberRow(self)}
        {others.length > 0 && (
          <details>
            <summary>队友状态（{others.length}）</summary>
            <ul className="divide-ink-border divide-y">
              {others.map((member) => (
                <li className="py-2" key={member.cultivatorId}>
                  {memberRow(member)}
                  {staging && member.cultivatorId !== team.captainId && (
                    <small>
                      {team.ready.includes(member.cultivatorId)
                        ? '已备妥'
                        : '备战中'}
                    </small>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
        {cardId && (
          <CharacterCardDialog onClose={() => setCardId(null)}>
            <CharacterCardContent key={cardId} id={cardId} />
          </CharacterCardDialog>
        )}
        {playerId && vitals(playerId)?.hp === 0 && (
          <p className="invasion-note">气血耗尽，请先疗伤再选卡出战。</p>
        )}
        <BeastRestButton
          label="灵兽休养"
          disabled={!enabled}
          activity={staging ? undefined : { kind: 'invasion', runId: team.id }}
        />
      </section>
      <div className="invasion-preparation-actions">
        <CampFoodSlots team={team} disabled={!enabled} send={send} />
        <InvasionHand
          hand={team.self}
          disabled={!enabled || !playerId}
          canSelect={!!playerId && !!vitals(playerId)?.hp}
          send={send}
        />
      </div>
    </div>
  );
}
