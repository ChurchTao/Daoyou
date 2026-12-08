import { Button } from '@app/components/design-system/button';
import {
  Collapsible,
  DisclosureTrigger,
} from '@app/components/design-system/disclosure';
import { InfoPopover } from '@app/components/design-system/popover';
import { GameIcon } from '@app/components/ui/GameIcon';
import { beastSkillPresentation } from '@daoyou/game-rules/beasts/presentation';

const styles = {
  normal: 'border-ink/20 bg-bgpaper text-ink hover:border-ink/40',
  advanced:
    'border-crimson/45 bg-crimson/5 text-crimson hover:border-crimson/75',
  unavailable:
    'border-ink/10 bg-bgpaper text-ink-secondary/60 hover:border-ink/25',
};
export function BeastSkillTile({ skillId }: { skillId: string }) {
  const skill = beastSkillPresentation(skillId);
  const unavailable = skill.style === 'unavailable';
  return (
    <InfoPopover
      label={`查看${skill.name}${unavailable ? '（已失效）' : ''}说明`}
      trigger={
        <Button
          variant="icon"
          className={`focus-visible:outline-teal [container-type:inline-size] flex aspect-square w-full min-w-0 flex-col items-center justify-center rounded-xs border px-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${styles[skill.style]}`}
        >
          {
            <>
              <GameIcon
                value={skill.icon}
                className={`text-[min(38px,60cqw)] leading-none ${unavailable ? 'opacity-50 grayscale' : ''}`}
              />
              <span
                className={`flex h-[min(24px,48cqw)] shrink-0 items-center justify-center text-center ${skill.style === 'advanced' ? 'font-medium' : ''}`}
              >
                <span
                  className={
                    skill.name.length > 5
                      ? 'max-w-[5em] text-[min(10px,20cqw)] leading-[1.2] text-balance'
                      : 'text-[min(12px,20cqw)] leading-4'
                  }
                >
                  {skill.name}
                </span>
              </span>
            </>
          }
        </Button>
      }
    >
      <p className="font-medium">
        {skill.name}
        {unavailable ? '（已失效）' : ''}
      </p>
      <p className="text-ink-secondary whitespace-pre-line">{skill.summary}</p>
      {skill.details && (
        <Collapsible.Root className="border-ink/15 mt-2 border-t border-dashed pt-1">
          <DisclosureTrigger className="text-teal min-h-11">
            查看具体效果
          </DisclosureTrigger>
          <Collapsible.Panel>
            (
            <>
              <p className="font-medium">{skill.name}</p>
              <p className="text-ink whitespace-pre-line">{skill.details}</p>
            </>
            )
          </Collapsible.Panel>
        </Collapsible.Root>
      )}
    </InfoPopover>
  );
}
