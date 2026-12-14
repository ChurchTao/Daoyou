import { Dialog } from '@app/components/design-system/dialog';
import type { BeastTradePreview as Preview } from '@daoyou/game-domain/beasts';
import {
  BEAST_PROGRESSION,
  BEAST_SPECIES,
} from '@daoyou/game-content/beasts';
import {
  beastOriginName,
  BEAST_ATTRIBUTE_NAMES,
} from '@daoyou/game-rules/beasts/growth';
import { beastAttributes } from '@daoyou/game-rules/beasts/projection';
import { useState } from 'react';
import { BeastIcon } from './BeastIcon';
import { BeastMutationTag } from './BeastMutationTag';
import { BeastSkillTile } from './BeastSkillTile';

export function BeastTradeDetails({
  beast,
  tradeNotice = true,
}: {
  beast: Preview;
  tradeNotice?: boolean;
}) {
  const species = BEAST_SPECIES.find((s) => s.id === beast.speciesId);
  const attributes = beastAttributes(beast);
  return (
    <div className="space-y-4 text-sm">
      <div className="flex items-center gap-3">
        <BeastIcon
          speciesId={beast.speciesId}
          isMutant={beast.isMutant}
          className="text-6xl"
        />
        <div>
          <p>
            {beast.name} <BeastMutationTag isMutant={beast.isMutant} />
          </p>
          <p className="text-ink-secondary">
            {species?.name}
            {beast.isMutant ? '' : ` · ${beastOriginName(beast)}`} ·{' '}
            <span className="font-mono">{beast.level}</span>级
          </p>
          <p>
            参战等级 <span className="font-mono">{species?.carryLevel}</span> ·
            经验 <span className="font-mono">{beast.exp}</span>
          </p>
        </div>
      </div>
      {beast.originKind === 'wild' && (
        <p className="text-ink-secondary">
          初始{beast.initialLevel}级，较同级宝宝少
          {50 + 2 * Math.min(beast.level, beast.initialLevel)}属性点
        </p>
      )}
      <p>
        成长 <span className="font-mono">{beast.growth.toFixed(3)}</span> · 寿元{' '}
        <span className="font-mono">
          {beast.currentLifespan.toLocaleString()}
        </span>
      </p>
      {beast.currentLifespan < BEAST_PROGRESSION.lifespan.deployMinimum && (
        <p className="text-crimson">
          寿元不足，无法出战。{tradeNotice ? '交易后可喂养补充寿元。' : ''}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-x-5 gap-y-2">
        {(
          [
            ['attack', '攻击资质'],
            ['defense', '防御资质'],
            ['health', '体力资质'],
            ['mana', '法力资质'],
            ['speed', '速度资质'],
          ] as const
        ).map(([key, label]) => (
          <div key={key} className="flex justify-between gap-2">
            <dt>{label}</dt>
            <dd className="font-mono">{beast.aptitudes[key]}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="mb-2">
          技能{' '}
          <span className="font-mono">
            {beast.skills.length}/{beast.skillSlotCapacity}
          </span>
        </p>
        <div
          className="grid grid-cols-[repeat(auto-fill,4rem)] gap-2"
          role="group"
          aria-label="灵兽技能"
        >
          {beast.skills.map((id) => (
            <BeastSkillTile key={id} skillId={id} />
          ))}
        </div>
      </div>
      <div>
        <p className="mb-2">
          当前属性 · 可分配{' '}
          <span className="font-mono">{beast.unallocatedPoints}</span> 点
        </p>
        <dl className="grid grid-cols-2 gap-x-5 gap-y-2">
          {Object.entries(BEAST_ATTRIBUTE_NAMES).map(([key, label]) => (
            <div key={key} className="flex justify-between gap-2">
              <dt>{label}</dt>
              <dd className="font-mono">
                {attributes[key as keyof Preview['allocatedAttributes']]}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export function BeastTradeSlot({ beast }: { beast: Preview }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={`查看灵兽 ${beast.name}`}
        className="border-ink/20 hover:border-ink/50 w-full rounded border p-1"
        onClick={() => setOpen(true)}
      >
        <BeastIcon
          speciesId={beast.speciesId}
          isMutant={beast.isMutant}
          className="text-4xl"
        />
      </button>
      {open && (
        <Dialog.Root
          open={true}
          onOpenChange={(open) => {
            if (!open) (() => setOpen(false))();
          }}
        >
          <Dialog.Surface title={beast.name}>
            <BeastTradeDetails beast={beast} />
          </Dialog.Surface>
        </Dialog.Root>
      )}
    </>
  );
}
