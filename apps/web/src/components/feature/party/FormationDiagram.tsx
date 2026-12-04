import type { PartyView } from '@daoyou/contracts/party';
import { FORMATION_DIAGRAMS } from '@daoyou/game-content/formations';
import type { FormationId } from '@daoyou/game-domain/formations';
import { useId, type CSSProperties } from 'react';
import './formation-diagram.css';
import { PartyPortrait } from './PartyPortrait';
import { useFormationReorder } from './useFormationReorder';

type Point = readonly [number, number];
type Occupant = PartyView['members'][number];
export type DiagramSeat = {
  name: string;
  member: Occupant;
};

const grid: Record<number, Point> = {
  1: [18, 16],
  2: [50, 16],
  3: [82, 16],
  4: [18, 46],
  5: [50, 46],
  6: [82, 46],
  7: [18, 76],
  8: [50, 76],
  9: [82, 76],
};
const bigDipper: Record<number, Point> = {
  1: [15, 26],
  4: [15, 66],
  5: [34, 70],
  2: [36, 29],
  3: [55, 51],
  6: [74, 47],
  9: [89, 23],
};
const paths: Record<FormationId | 'normal', readonly (readonly number[])[]> = {
  normal: [[1, 3, 9, 7, 1]],
  gaitian: [[4, 2, 6, 8, 4]],
  jiugong: [
    [1, 3, 9, 7, 1],
    [2, 8],
    [4, 6],
  ],
  xunfeng: [[3, 6, 9, 8]],
  sixiang: [
    [2, 6, 8, 4, 2],
    [2, 8],
    [4, 6],
  ],
  qixing: [
    [1, 4, 5, 2, 1],
    [2, 3, 6, 9],
  ],
  zhuixing: [
    [4, 2, 6],
    [4, 8, 6],
    [2, 8],
  ],
  yanxing: [[4, 2, 6, 9]],
  xuanwu: [
    [1, 2, 3, 6, 8, 4, 1],
    [1, 5, 8],
  ],
  liuhua: [
    [2, 4, 7, 8, 9, 6, 2],
    [4, 5, 6],
    [2, 5, 8],
  ],
  wulei: [
    [2, 5, 8],
    [4, 5, 6],
  ],
};
const petals = [0, 1, 2, 3, 4, 5];

function position([x, y]: Point): CSSProperties {
  return { left: `${x}%`, top: `${y}%` };
}

function segment([x, y]: Point, [endX, endY]: Point): CSSProperties {
  const dx = endX - x;
  const dy = endY - y;
  return {
    left: `${Math.min(x, endX)}%`,
    top: `${Math.min(y, endY)}%`,
    width: dx ? `${Math.abs(dx)}%` : '1px',
    height: dy ? `${Math.abs(dy)}%` : '1px',
    transform: dx * dy < 0 ? 'scaleX(-1)' : undefined,
  };
}

export function FormationDiagram({
  id,
  label,
  seats,
  actorId,
  leaderId,
  selected,
  canReorder,
  onSelect,
  onSwap,
}: {
  id: FormationId | null;
  label: string;
  seats: readonly DiagramSeat[];
  actorId: string;
  leaderId: string;
  selected: number;
  canReorder: boolean;
  onSelect: (index: number) => void;
  onSwap: (from: number, to: number) => void;
}) {
  const form = id ?? 'normal';
  const diagram = id ? FORMATION_DIAGRAMS[id] : undefined;
  const points = id === 'qixing' ? bigDipper : grid;
  const positions = diagram?.positions ?? [1, 3, 7, 9];
  const controls = useFormationReorder(canReorder, onSwap);
  const { board, drag, keyboardFrom } = controls;
  const instructionsId = useId();

  return (
    <div
      ref={board}
      className="formation-diagram"
      data-formation={form}
      data-reorder={canReorder}
      role="group"
      aria-label={label}
      aria-describedby={canReorder ? instructionsId : undefined}
    >
      {canReorder && (
        <p id={instructionsId} className="sr-only">
          拖动头像换位，或用空格选中一席，再聚焦另一席按空格交换。
        </p>
      )}
      <div className="formation-diagram-frame" aria-hidden="true" />
      <div className="formation-diagram-drawing" aria-hidden="true">
        <div className="formation-diagram-motif" />
        {id === 'liuhua' &&
          petals.map((petal) => (
            <span
              key={petal}
              className="formation-diagram-petal"
              style={{ rotate: `${petal * 60}deg` }}
            />
          ))}
        {paths[form].flatMap((path, row) =>
          path.slice(1).map((to, index) => {
            const from = path[index];
            return (
              <span
                key={`${row}-${index}`}
                className="formation-diagram-line"
                data-diagonal={
                  points[from][0] !== points[to][0] &&
                  points[from][1] !== points[to][1]
                }
                style={segment(points[from], points[to])}
              />
            );
          }),
        )}
        {Object.entries(diagram?.marks ?? {}).map(([slot, name]) => (
          <span
            className="formation-diagram-mark"
            key={slot}
            style={position(points[Number(slot)])}
          >
            <i />
            {name !== '·' && <span>{name}</span>}
          </span>
        ))}
      </div>
      {seats.map(({ name, member }, index) => {
        const own = member.cultivatorId === actorId;
        const leader = member.userId === leaderId;
        const dragging = drag?.from === index;
        return (
          <button
            key={member.cultivatorId}
            type="button"
            className="formation-diagram-seat"
            style={position(points[positions[index]])}
            aria-label={`${name}，${member.name}${own ? '，你' : ''}${leader ? '，队长' : ''}`}
            aria-pressed={(keyboardFrom ?? selected) === index}
            data-formation-seat={index}
            data-dragging={dragging}
            data-target={
              (drag?.to === index && !dragging) ||
              (keyboardFrom !== null && keyboardFrom !== index)
            }
            onPointerDown={(event) => controls.beginPointer(event, index)}
            onPointerMove={controls.movePointer}
            onPointerUp={controls.finishPointer}
            onPointerCancel={controls.finishPointer}
            onLostPointerCapture={controls.finishPointer}
            onKeyDown={(event) => controls.handleKey(event, index)}
            onClick={(event) => {
              if (controls.acceptClick(event.detail)) onSelect(index);
            }}
          >
            <span
              className="formation-diagram-token"
              data-formation-member={member.cultivatorId}
              style={
                dragging
                  ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` }
                  : undefined
              }
            >
              <PartyPortrait
                member={member}
                className="size-full overflow-hidden rounded-full"
              />
              {own && (
                <span className="formation-diagram-self" aria-hidden="true">
                  我
                </span>
              )}
            </span>
            <span className="formation-diagram-caption">
              <strong>{name}</strong>
              <span title={member.name}>{member.name}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
