import type { PlayChallenge } from '@daoyou/contracts/play-verification';
import { useEffect, useRef, useState } from 'react';

export function SealPair({
  challenge,
  disabled,
  onAnswer,
}: {
  challenge: PlayChallenge;
  disabled: boolean;
  onAnswer(answer: number[]): void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const [first, setFirst] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!surface.current) return;
    const root = surface.current;
    let disposed = false;
    let destroy: (() => void) | undefined;
    void import('phaser')
      .then((Phaser) => {
        if (disposed) return;
        class SealScene extends Phaser.Scene {
          preload() {
            this.load.image('board', challenge.puzzle.image);
            this.load.once('loaderror', () => {
              if (!disposed) setFailed(true);
            });
          }
          create() {
            this.add.image(0, 0, 'board').setOrigin(0);
            if (!disposed) setReady(true);
          }
        }
        const game = new Phaser.Game({
          type: Phaser.CANVAS,
          parent: root,
          width: 300,
          height: 276,
          backgroundColor: '#f6f0e2',
          audio: { noAudio: true },
          banner: false,
          autoFocus: false,
          input: { keyboard: false, mouse: false, touch: false },
          scene: SealScene,
        });
        destroy = () => game.destroy(true);
      })
      .catch(() => {
        if (!disposed) setFailed(true);
      });
    return () => {
      disposed = true;
      destroy?.();
    };
  }, [challenge.puzzle.image]);

  return (
    <div>
      <p id="seal-pair-help" className="mb-3 text-sm">
        按上方顺序点选同形符印，留意旋转和镜像。
      </p>
      <div className="relative mx-auto aspect-[300/276] w-full max-w-[300px] overflow-hidden rounded bg-[#f6f0e2]">
        <div
          aria-hidden="true"
          ref={surface}
          className="absolute inset-0 [&_canvas]:block [&_canvas]:!h-full [&_canvas]:!w-full"
        />
        {failed && (
          <img
            src={challenge.puzzle.image}
            alt=""
            className="absolute inset-0 h-full w-full"
          />
        )}
        <div className="absolute inset-x-0 top-[34%] border-t border-[#c9bea6]" />
        <div className="absolute inset-x-0 top-[36.2%] bottom-0 grid grid-cols-3 grid-rows-2">
          {Array.from({ length: 6 }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`候选符印 ${i + 1}`}
              aria-pressed={first === i}
              disabled={disabled || (!ready && !failed)}
              className={`m-1 cursor-pointer rounded-md border focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#934934] ${first === i ? 'border-[#934934] bg-[#93493415]' : 'border-[#c9bea6] hover:border-[#796747]'}`}
              onClick={() => {
                if (first === null) setFirst(i);
                else if (first === i) setFirst(null);
                else onAnswer([first, i]);
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
