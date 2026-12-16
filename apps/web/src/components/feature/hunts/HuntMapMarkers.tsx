import { GameIcon } from '@app/components/ui/GameIcon';
import { type HuntEvent } from '@daoyou/game-domain/hunts';
import { HUNT_BOSSES } from '@daoyou/game-content/hunts';
export type HuntMapPoint = { id: string; x: number; y: number };
export function HuntMapMarkers({
  events,
  points,
  onSelect,
}: {
  events: HuntEvent[];
  points: HuntMapPoint[];
  onSelect: (event: HuntEvent) => void;
}) {
  return points.map((point) => {
    const event = events.find((e) => e.id === point.id);
    return event ? (
      <button
        key={event.id}
        aria-label={`讨伐${event.realm}期${HUNT_BOSSES[event.bossId].name}`}
        onClick={() => onSelect(event)}
        style={{ left: point.x, top: point.y }}
        className="bg-paper/95 border-crimson/40 absolute z-10 flex -translate-x-1/2 -translate-y-full flex-col items-center rounded border px-2 py-1 shadow-sm"
      >
        <GameIcon
          value={HUNT_BOSSES[event.bossId].icon}
          className="text-5xl"
        />
        <span className="text-crimson text-xs whitespace-nowrap">
          {event.realm} · {HUNT_BOSSES[event.bossId].name}
        </span>
      </button>
    ) : null;
  });
}
