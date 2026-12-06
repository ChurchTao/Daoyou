import type { PlayChallenge } from '@daoyou/contracts/play-verification';
import { useState } from 'react';

export function SealPair({
  challenge,
  disabled,
  onAnswer,
}: {
  challenge: PlayChallenge;
  disabled: boolean;
  onAnswer(answer: number[]): void;
}) {
  const [first, setFirst] = useState<number | null>(null);
  const [imageState, setImageState] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  );

  return (
    <div>
      <p id="seal-pair-help" className="mb-3 text-sm">
        按上方顺序点选同形符印，留意旋转和镜像。
      </p>
      <div className="bg-paper-2 relative mx-auto aspect-[300/276] w-full max-w-[300px] overflow-hidden rounded">
        <img
          src={challenge.puzzle.image}
          width={300}
          height={276}
          alt=""
          draggable={false}
          onLoad={() => setImageState('ready')}
          onError={() => setImageState('error')}
          className="pointer-events-none absolute inset-0 block h-full w-full dark:[filter:invert(1)_sepia(.2)_brightness(.91)]"
        />
        <div className="border-ink-border absolute inset-x-0 top-[34%] border-t" />
        <div className="absolute inset-x-0 top-[36.2%] bottom-0 grid grid-cols-3 grid-rows-2">
          {Array.from({ length: 6 }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`候选符印 ${i + 1}`}
              aria-pressed={first === i}
              disabled={disabled || imageState !== 'ready'}
              className={`focus-visible:outline-crimson m-1 cursor-pointer rounded-md border focus-visible:outline-2 focus-visible:outline-offset-1 ${first === i ? 'border-crimson bg-crimson/10 ring-crimson ring-1 ring-inset' : 'border-ink-border hover:border-ink-secondary'}`}
              onClick={() => {
                if (first === null) setFirst(i);
                else if (first === i) setFirst(null);
                else onAnswer([first, i]);
              }}
            />
          ))}
        </div>
        {imageState !== 'ready' && (
          <div
            role="status"
            className="bg-paper-2 text-ink-secondary absolute inset-0 grid place-items-center px-4 text-center text-sm"
          >
            {imageState === 'loading'
              ? '正在显示符印…'
              : '题图显示失败，请关闭后重新打开验证。'}
          </div>
        )}
      </div>
    </div>
  );
}
