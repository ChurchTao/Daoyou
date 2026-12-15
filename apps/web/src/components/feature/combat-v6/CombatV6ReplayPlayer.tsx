import { Button } from '@app/components/design-system/button';
import { Menu } from '@app/components/design-system/menu';
import { Progress } from '@app/components/design-system/progress';
import { Toolbar } from '@app/components/design-system/toolbar';
import {
  appendBattleEntries,
  frameFeedback,
  unitLabels,
} from '@daoyou/game-rules/combat/log';
import { replaySeeker } from '@daoyou/game-rules/combat/playback';
import type { CombatV6ReplayView } from '@daoyou/game-rules/combat/replay';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Link } from 'react-router';
import { CombatV6Details } from './CombatV6Details';
import { CombatV6Fatigue } from './CombatV6Fatigue';
import { CombatV6Log } from './CombatV6Log';
import { CombatV6Roster } from './CombatV6Roster';

const none: string[] = [];
const outcomes: Record<string, string> = {
  victory: '胜利',
  defeat: '落败',
  draw: '平局',
  aborted: '已结束',
};
export function CombatV6ReplayPlayer({
  record,
  autoPlay = false,
  title = '战斗回放',
  back = '/game/battle/history',
  backLabel = '返回战绩',
  endContent,
  shareAction,
}: {
  record: CombatV6ReplayView;
  autoPlay?: boolean;
  title?: string;
  back?: string;
  backLabel?: string;
  endContent?: ReactNode;
  shareAction?: ReactNode;
}) {
  const timeline = record.timeline;
  const [seek] = useState(() => replaySeeker(timeline));
  const [position, setPosition] = useState(() => seek(0));
  const [running, setRunning] = useState(autoPlay);
  const [speed, setSpeed] = useState(1);
  const [seekGeneration, setSeekGeneration] = useState(0);
  const [inspected, setInspected] = useState<string>();
  const count = timeline.frames.length;
  const playing = running && position.index < count;
  const ended = position.index === count;
  const move = useCallback(
    (index: number) => {
      setRunning(false);
      setSeekGeneration((n) => n + 1);
      setPosition(seek(index));
    },
    [seek],
  );
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(
      () => setPosition(seek(position.index + 1)),
      1000 / speed,
    );
    return () => clearTimeout(timer);
  }, [playing, position.index, speed, seek]);
  const labels = useMemo(() => unitLabels(position.units), [position.units]);
  const log = useMemo(() => {
    const units = new Map(record.units.map((u) => [u.id, u]));
    for (const u of record.timeline.initialUnits) units.set(u.id, u);
    for (const frame of record.timeline.frames)
      for (const u of frame.added ?? []) units.set(u.id, u);
    return appendBattleEntries(
      { entries: [], round: 0, open: false, seq: -1 },
      record.events,
      { units: [...units.values()], display: record.display },
    );
  }, [record]);
  const rounds = useMemo(() => {
    const result = new Map<number, number>([[timeline.initialRound, 0]]);
    timeline.frames.forEach((frame, index) => {
      if (!result.has(frame.round)) result.set(frame.round, index + 1);
    });
    return [...result].map(([round, index]) => ({ round, index }));
  }, [timeline]);
  const unit = position.units.find((u) => u.id === inspected);
  const close = useCallback(() => setInspected(undefined), []);
  return (
    <section className="cv6-battle" aria-label="战斗回放">
      <header className="cv6-header cv6-replay-header">
        <h1>
          {title}
          {ended && (
            <span className="text-ink-secondary ml-2 font-sans text-sm">
              {outcomes[record.outcome]}
            </span>
          )}
        </h1>
        <div className="cv6-header-status">
          <Menu.Root>
            <Menu.Trigger
              render={<Button className="min-h-11" />}
              aria-label={`跳转回合，当前第 ${position.round} 回合`}
            >
              第 <span className="font-mono">{position.round}</span> 回合
            </Menu.Trigger>
            <Menu.Surface>
              {rounds.map(({ round, index }) => (
                <Menu.Item
                  key={round}
                  onClick={() => move(index)}
                  note={
                    index === 0
                      ? '回到开场'
                      : round === position.round
                        ? '当前'
                        : undefined
                  }
                >
                  第 <span className="font-mono">{round}</span> 回合
                </Menu.Item>
              ))}
            </Menu.Surface>
          </Menu.Root>
          <span className="font-mono">
            {position.index}/{count}
          </span>
          <CombatV6Fatigue
            round={position.round}
            versions={record.combatVersions}
          />
        </div>
        <Link to={back}>{backLabel}</Link>
      </header>
      <div className="cv6-field">
        <CombatV6Roster
          units={position.units}
          labels={labels}
          appearances={record.display.unitAppearances}
          ownId={record.controlledUnitId}
          feedback={
            playing
              ? frameFeedback(log.entries, position.visibleSeq)
              : undefined
          }
          recalledOwnerIds={record.events.flatMap(({ seq, event }) =>
            seq <= position.visibleSeq && event.type === 'petRecalled'
              ? [event.unitId]
              : [],
          )}
          selectedIds={none}
          onInspect={setInspected}
          onPick={setInspected}
        />
        <CombatV6Log
          key={seekGeneration}
          entries={log.entries}
          visibleSeq={position.visibleSeq}
        />
      </div>
      {ended ? endContent : null}
      <footer className="shrink-0">
        <Progress
          size="thin"
          aria-label="回放进度"
          value={position.index}
          max={count || 1}
        />
        <Toolbar.Root
          aria-label="回放控制"
          className="mx-auto max-w-lg justify-evenly gap-x-0"
        >
          <Toolbar.Button
            render={<Button />}
            aria-label="上一行动"
            onClick={() => move(position.index - 1)}
            disabled={!position.index}
          >
            上步
          </Toolbar.Button>
          <Toolbar.Button
            render={<Button variant="primary" />}
            onClick={() => {
              if (ended) {
                setPosition(seek(0));
                setSeekGeneration((n) => n + 1);
              }
              setRunning(!playing);
            }}
            disabled={!count}
          >
            {playing ? '暂停' : ended ? '重播' : '播放'}
          </Toolbar.Button>
          <Toolbar.Button
            render={<Button />}
            aria-label="下一行动"
            onClick={() => move(position.index + 1)}
            disabled={ended}
          >
            下步
          </Toolbar.Button>
          <Menu.Root>
            <Toolbar.Button
              render={
                <Menu.Trigger
                  render={<Button className="min-w-14 justify-center" />}
                />
              }
              aria-label={`播放速度，当前 ${speed} 倍`}
            >
              <span className="font-mono">{speed}×</span>
            </Toolbar.Button>
            <Menu.Surface align="end">
              <Menu.RadioGroup value={speed} onValueChange={setSpeed}>
                {[0.5, 1, 2, 4].map((rate) => (
                  <Menu.RadioItem key={rate} value={rate}>
                    <span className="font-mono">{rate}×</span>
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Surface>
          </Menu.Root>
          {shareAction}
        </Toolbar.Root>
      </footer>
      {unit ? (
        <CombatV6Details
          detailUnit={unit}
          label={labels.get(unit.id) ?? unit.name}
          display={record.display}
          onClose={close}
        />
      ) : null}
    </section>
  );
}
