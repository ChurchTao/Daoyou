import { ButtonLink } from '@app/components/design-system/button';
import { MapLocationDrawer } from '@app/components/feature/map/MapLocationDrawer';
import { getSectRoomPortrait } from '@app/components/feature/sect/room/sectRoomPortrait';
import { SectMap } from '@app/components/feature/sect/SectMap';
import { ImmersiveGameFrame } from '@app/components/game-shell/ImmersiveGameFrame';

import { formatDocumentTitle } from '@app/lib/router/routeTitle';
import { getSectPresentation } from '@app/lib/sect/sectPresentation';
import { useNavigate } from 'react-router';

export function MountainGateMap({
  sectId,
  sectName,
  backHref,
  choicesHref,
  playHref,
}: {
  sectId: string;
  sectName: string;
  backHref: string;
  choicesHref: string;
  playHref: string;
}) {
  const navigate = useNavigate();
  const { map, rooms, scenes } = getSectPresentation(sectId);
  const guide =
    sectId === 'daleiyin' || sectId === 'guanghan'
      ? rooms.gate?.actors.find(({ roleKey }) => roleKey === 'keeper')
      : undefined;
  const title = sectName + ' · 山门到访';

  return (
    <div className="h-dvh">
      <title>{formatDocumentTitle(title)}</title>
      <ImmersiveGameFrame showTask={false}>
        <SectMap
          title={title}
          backAction={{
            label: '回接引亭',
            onBack: () => navigate(backHref, { replace: true }),
          }}
          mode="visitor"
          image={map.image}
          alt={map.alt}
          aspectRatio={map.aspectRatio}
          hotspots={map.hotspots}
          rooms={rooms}
          scenes={scenes}
          storySpotId="gate"
          initialSelectedId="gate"
          renderLocation={({ spot, description, onClose }) =>
            spot.id === 'gate' ? (
              <MapLocationDrawer
                title={spot.label}
                description={description}
                onClose={onClose}
                actors={[
                  {
                    id: guide?.id ?? 'gate-guide',
                    name: guide?.name ?? '山门接引弟子',
                    sigil: guide?.sigil ?? '人',
                    portrait: guide
                      ? getSectRoomPortrait('gate', guide)
                      : undefined,
                    identity: '出示路帖，看看这家山门',
                    responsibility: '',
                  },
                ]}
                onActivate={() => {
                  void navigate(playHref, { replace: true });
                  return true;
                }}
                renderConversation={() => null}
                footer={
                  <ButtonLink href={choicesHref}>看看别家山门</ButtonLink>
                }
              />
            ) : null
          }
        />
      </ImmersiveGameFrame>
    </div>
  );
}
