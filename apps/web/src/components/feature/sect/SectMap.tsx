import { Button } from '@app/components/design-system/button';
import { Drawer } from '@app/components/design-system/drawer';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { LocalMapCanvas } from '@app/components/feature/map/LocalMapCanvas';
import {
  LocalMapText,
  LocalMapToolbar,
  type LocalMapBackAction,
} from '@app/components/feature/map/LocalMapChrome';
import type { LocalMapController } from '@app/components/feature/map/LocalMapRuntime';
import { MapDirectoryLocation } from '@app/components/feature/map/MapLocationDrawer';
import { GameTaskIndicator } from '@app/components/game-shell/GameTaskIndicator';

import { cn } from '@app/lib/cn';
import { useGameSettings } from '@app/lib/game-setting';
import type {
  ResolvedSectPresentation,
  SectFacilityState,
  SectMapHotspot,
  SectPermissionState,
  SectSceneKey,
} from '@daoyou/game-rules/sect-organization';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  resolveSectMapHotspotState,
  type SectMapHotspotState,
  type SectMapMode,
} from './sectMapState';

interface SectMapProps {
  title: string;
  backAction: LocalMapBackAction;
  image?: string;
  alt: string;
  aspectRatio?: number;
  hotspots: readonly SectMapHotspot[];
  mode?: SectMapMode;
  facilities?: ReadonlyMap<string, SectFacilityState>;
  permissions?: Readonly<Record<string, SectPermissionState>>;
  rooms?: ResolvedSectPresentation['rooms'];
  scenes?: ResolvedSectPresentation['scenes'];
  visitorEntry?: { hotspotId: string; label: string; route: string };
  initialSelectedId?: string;
  storySpotId?: string;
  onCloseLocation?(): void;
  renderLocation?(location: {
    spot: SectMapHotspot;
    description?: string;
    footer?: ReactNode;
    onClose(): void;
  }): ReactNode;
  onNavigate?(route: string, hotspotId: string): void;
}

type Location = { spot: SectMapHotspot; state: SectMapHotspotState };

const EMPTY_FACILITIES = new Map<string, SectFacilityState>();
const HOTSPOT_SCENE_KEYS: Readonly<Record<string, SectSceneKey>> = {
  hall: 'hall',
  affairs: 'affairs',
  archive: 'archive',
  cliff: 'paths',
  paths: 'paths',
  arena: 'arena',
  treasury: 'treasury',
  industries: 'industries',
  cultivation: 'cultivation',
  alchemy: 'alchemy',
  refinery: 'refinery',
  vein: 'spiritVein',
  garden: 'herbGarden',
  gate: 'gate',
  cave: 'cave',
};

function resolveHotspotDescription(
  { spot, state }: Location,
  rooms?: ResolvedSectPresentation['rooms'],
  scenes?: ResolvedSectPresentation['scenes'],
) {
  if (state.reason) return state.reason;
  const sceneKey = HOTSPOT_SCENE_KEYS[spot.id];
  return (
    (sceneKey ? rooms?.[sceneKey]?.description : undefined) ??
    (sceneKey ? scenes?.[sceneKey].description : undefined) ??
    spot.note
  );
}

function SectMapDirectory({
  locations,
  selectedId,
  storySpotId,
  onSelect,
}: {
  locations: readonly Location[];
  selectedId: string | null;
  storySpotId?: string;
  onSelect(id: string, button: HTMLButtonElement): void;
}) {
  return (
    <ul aria-label="设施名录" className="divide-ink/10 divide-y divide-dashed">
      {locations.map(({ spot, state }) => (
        <li key={spot.id}>
          <button
            type="button"
            data-spot-id={spot.id}
            disabled={!state.selectable}
            aria-pressed={spot.id === selectedId}
            onClick={(event) => onSelect(spot.id, event.currentTarget)}
            className="focus-visible:outline-crimson enabled:hover:bg-ink/5 flex min-h-11 w-full items-center gap-3 px-2 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] disabled:cursor-not-allowed disabled:opacity-55"
          >
            <span
              aria-hidden="true"
              className={cn(
                'size-2 shrink-0 rounded-full',
                state.locked ? 'bg-ink-secondary' : 'bg-crimson',
              )}
            />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <strong className="text-sm">{spot.label}</strong>
                {spot.id === storySpotId ? (
                  <span className="text-crimson text-xs">主线地点</span>
                ) : null}
                {state.locked && spot.id !== storySpotId ? (
                  <span className="text-ink-secondary text-xs">未开放</span>
                ) : null}
              </span>
              <span className="text-ink-secondary mt-0.5 block text-xs leading-5">
                {state.reason ?? spot.note}
              </span>
            </span>
            {state.selectable ? (
              <span aria-hidden="true" className="text-ink-secondary pr-1">
                →
              </span>
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function SectMap({
  title,
  backAction,
  image,
  alt,
  aspectRatio = 1672 / 941,
  hotspots,
  mode = 'member',
  facilities = EMPTY_FACILITIES,
  permissions,
  rooms,
  scenes,
  visitorEntry,
  initialSelectedId,
  storySpotId,
  onCloseLocation,
  renderLocation,
  onNavigate,
}: SectMapProps) {
  const { mapMode } = useGameSettings();
  const controller = useRef<LocalMapController | null>(null);
  const directoryOrigin = useRef<{ id: string; top: number } | null>(null);
  const directoryList = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const [requestedId, setRequestedId] = useState(initialSelectedId ?? null);
  const [directoryOpen, setDirectoryOpen] = useState(false);
  const locations = useMemo(
    () =>
      hotspots.map((spot) => {
        const state = resolveSectMapHotspotState(
          spot,
          mode,
          facilities,
          permissions,
        );
        return {
          spot,
          state:
            spot.id === storySpotId ? { ...state, selectable: true } : state,
        };
      }),
    [facilities, hotspots, mode, permissions, storySpotId],
  );
  const markers = useMemo(
    () =>
      locations
        .map(({ spot, state }) => ({
          id: spot.id,
          label: spot.label,
          x: Number.parseFloat(spot.left) / 100,
          y: Number.parseFloat(spot.top) / 100,
          current: spot.id === storySpotId,
          locked: state.locked && spot.id !== storySpotId,
          selectable: state.selectable,
        }))
        .filter(({ x, y }) => x >= 0 && x <= 1 && y >= 0 && y <= 1),
    [locations, storySpotId],
  );
  const selected = locations.find(
    ({ spot, state }) => spot.id === requestedId && state.selectable,
  );
  const selectedId = selected?.spot.id ?? null;
  const storySpot = hotspots.find(({ id }) => id === storySpotId);
  const status = mode === 'member' && storySpot ? <GameTaskIndicator /> : null;
  useEffect(() => {
    if (selectedId !== null || directoryOpen) return;
    const target = returnFocus.current;
    if (!target) return;
    const frame = window.requestAnimationFrame(() => {
      returnFocus.current = null;
      if (target.isConnected) target.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [directoryOpen, selectedId]);

  const closeLocation = () => {
    setRequestedId(null);
    if (!directoryOpen) onCloseLocation?.();
  };
  const selectLocation = (id: string) => {
    if (
      !locations.some(({ spot, state }) => spot.id === id && state.selectable)
    )
      return;
    setRequestedId(id);
  };
  const directory = (
    <SectMapDirectory
      locations={locations}
      selectedId={selectedId}
      storySpotId={storySpotId}
      onSelect={(id, button) => {
        if (directoryOpen) {
          directoryOrigin.current = {
            id,
            top: directoryList.current?.scrollTop ?? 0,
          };
        } else {
          returnFocus.current = button;
        }
        selectLocation(id);
      }}
    />
  );
  const locationAction = selected
    ? mode === 'member' && !selected.state.locked && selected.spot.route
      ? { route: selected.spot.route, label: `进入${selected.spot.label}` }
      : mode === 'visitor' && visitorEntry?.hotspotId === selected.spot.id
        ? visitorEntry
        : undefined
    : undefined;
  const footer =
    selected && locationAction && onNavigate ? (
      <Button
        variant="primary"
        className="w-full justify-center"
        onClick={() => onNavigate(locationAction.route, selected.spot.id)}
      >
        {locationAction.label}
      </Button>
    ) : undefined;
  const description = selected
    ? resolveHotspotDescription(selected, rooms, scenes)
    : undefined;
  const customLocation =
    selected && (!selected.state.locked || selected.spot.id === storySpotId)
      ? renderLocation?.({
          spot: selected.spot,
          description,
          footer,
          onClose: closeLocation,
        })
      : undefined;
  const locationDrawer =
    customLocation && directoryOpen ? (
      <MapDirectoryLocation>{customLocation}</MapDirectoryLocation>
    ) : (
      customLocation
    );
  const canvasImage = mapMode === 'atlas' ? image : undefined;
  const view = useMemo(
    () => ({
      markers,
      selectedId,
      blocked: directoryOpen || selectedId !== null,
    }),
    [directoryOpen, markers, selectedId],
  );

  return (
    <div className="bg-paper absolute inset-0 overflow-hidden">
      {canvasImage ? (
        <LocalMapCanvas
          key={canvasImage}
          title={title}
          backAction={backAction}
          image={canvasImage}
          alt={alt}
          aspectRatio={aspectRatio}
          entryMarkerId={storySpotId ?? 'gate'}
          status={status}
          view={view}
          controller={controller}
          fallback={directory}
          onSelect={selectLocation}
          onClear={closeLocation}
          onOpenDirectory={(trigger) => {
            returnFocus.current = trigger;
            setDirectoryOpen(true);
          }}
          onError={() => setDirectoryOpen(false)}
        />
      ) : (
        <>
          <LocalMapToolbar
            title={title}
            backAction={backAction}
            mapMode={image ? 'text' : undefined}
          />
          <LocalMapText footer={!view.blocked ? status : null}>
            {directory}
          </LocalMapText>
        </>
      )}
      {selected
        ? (locationDrawer ?? (
            <Drawer.Root
              open={true}
              onOpenChange={(open) => {
                if (!open) closeLocation();
              }}
            >
              <Drawer.Surface
                backdrop="map"
                closeLabel={directoryOpen ? '返回' : '收起'}
                title={selected.spot.label}
                description={description}
                size="sm"
                footer={footer}
              >
                {selected.state.locked ? (
                  <p className="text-crimson text-sm">该设施当前尚未开放。</p>
                ) : footer ? (
                  <p className="text-ink-secondary text-sm leading-7">
                    选择下方操作继续前往该设施。
                  </p>
                ) : null}
              </Drawer.Surface>
            </Drawer.Root>
          ))
        : null}
      {canvasImage && directoryOpen && !selected ? (
        <Drawer.Root
          open={true}
          onOpenChange={(open) => {
            if (!open) setDirectoryOpen(false);
          }}
        >
          <Drawer.Surface
            title="设施名录"
            backdrop="map"
            bodyLayout="contained"
          >
            <VerticalScroll
              ref={(list) => {
                directoryList.current = list;
                const origin = directoryOrigin.current;
                if (!list || !origin) return;
                const frame = window.requestAnimationFrame(() => {
                  directoryOrigin.current = null;
                  list.scrollTop = origin.top;
                  const trigger = list.querySelector<HTMLButtonElement>(
                    `[data-spot-id="${CSS.escape(origin.id)}"]:enabled`,
                  );
                  (trigger ?? list).focus({ preventScroll: true });
                });
                return () => window.cancelAnimationFrame(frame);
              }}
              tabIndex={-1}
              label="设施名录"
              contentClassName="pr-2"
            >
              {directory}
            </VerticalScroll>
          </Drawer.Surface>
        </Drawer.Root>
      ) : null}
    </div>
  );
}
