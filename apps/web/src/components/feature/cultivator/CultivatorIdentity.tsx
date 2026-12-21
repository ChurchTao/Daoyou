import { Button } from '@app/components/design-system/button';
import { Toast } from '@app/components/design-system/toast';
import { getSectIdentityLabels } from '@app/components/feature/sect/sectIdentityDisplay';
import { useActiveSectContextQuery } from '@app/components/feature/sect/sectResources';
import { ShareButton } from '@app/components/feature/sharing/ShareButton';
import { apiFetch } from '@app/lib/api/fetch';
import { useResourceMutation } from '@app/lib/resources/mutations';
import { useState } from 'react';
import { AvatarGallery } from '../avatar/AvatarGallery';
import { RoundCultivatorAvatar } from './CultivatorAvatar';
import { TitleEditorModal } from './TitleEditorModal';
import type { CultivatorDisplayProjection } from './useCultivatorDisplayProjection';

export function CultivatorIdentity({
  cultivator,
}: Pick<CultivatorDisplayProjection, 'cultivator'>) {
  const sect = useActiveSectContextQuery();
  const identity = sect.data ? getSectIdentityLabels(sect.data) : null;
  const { add: addToast } = Toast.useToastManager();
  const { mutate } = useResourceMutation();
  const cultivatorId = cultivator.id;
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [isTitleModalOpen, setIsTitleModalOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState('');
  const [isSavingTitle, setIsSavingTitle] = useState(false);

  const handleSaveTitle = async () => {
    if (
      editingTitle.length > 0 &&
      (editingTitle.length < 2 || editingTitle.length > 8)
    ) {
      addToast({ title: '称号长度需在2-8字之间', type: 'warning' });
      return;
    }
    try {
      setIsSavingTitle(true);
      await mutate(
        apiFetch('/api/cultivator/title', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: editingTitle || null }),
        }),
      );
      addToast({ title: '名号已定，威震八方！', type: 'success' });
      setIsTitleModalOpen(false);
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '保存失败',
        type: 'danger',
      });
    } finally {
      setIsSavingTitle(false);
    }
  };

  return (
    <>
      <section
        data-guide="cultivator.identity"
        aria-label="人物身份"
        className="grid grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-4 md:grid-cols-[7.5rem_minmax(0,1fr)] md:gap-5"
      >
        <RoundCultivatorAvatar
          avatarId={cultivator.avatarId}
          gender={cultivator.gender}
          name={cultivator.name}
          action={
            cultivatorId
              ? {
                  kind: 'swap',
                  label: '更换头像',
                  onClick: () => setGalleryOpen(true),
                }
              : undefined
          }
          className="w-full"
        />
        <div className="min-w-0">
          <div className="flex items-center gap-1">
            <h2 className="min-w-0 text-lg font-semibold break-words">
              {cultivator.name}
            </h2>
            {cultivatorId && <ShareButton key={cultivatorId} />}
          </div>
          <div className="text-ink-secondary flex flex-wrap items-center gap-x-3">
            <span className="break-words">
              {cultivator.title || '暂无名号'}
            </span>
            <Button
              className="min-h-11 p-0 text-sm"
              onClick={() => {
                setEditingTitle(cultivator.title || '');
                setIsTitleModalOpen(true);
              }}
            >
              修改名号
            </Button>
          </div>
          <dl className="space-y-1">
            <div className="flex gap-3">
              <dt className="text-ink-secondary shrink-0">境界</dt>
              <dd>
                {cultivator.realm} · {cultivator.realm_stage}
              </dd>
            </div>
            <div className="flex gap-3">
              <dt className="text-ink-secondary shrink-0">宗门</dt>
              <dd>
                {sect.error
                  ? '宗门信息暂不可用'
                  : sect.loading && !sect.data
                    ? '读取中……'
                    : identity
                      ? `${identity.sectName} · ${identity.rankLabel}`
                      : '散修'}
              </dd>
            </div>
            <div className="flex gap-3">
              <dt className="text-ink-secondary shrink-0">寿元</dt>
              <dd>
                <span className="font-mono">
                  {cultivator.age} / {cultivator.lifespan}
                </span>{' '}
                年
              </dd>
            </div>
          </dl>
        </div>
      </section>
      {galleryOpen && cultivatorId ? (
        <AvatarGallery
          cultivator={{ ...cultivator, id: cultivatorId }}
          studioHref="/game/portrait"
          onClose={() => setGalleryOpen(false)}
        />
      ) : null}
      <TitleEditorModal
        isOpen={isTitleModalOpen}
        onClose={() => setIsTitleModalOpen(false)}
        editingTitle={editingTitle}
        setEditingTitle={setEditingTitle}
        isSaving={isSavingTitle}
        onSave={() => void handleSaveTitle()}
      />
    </>
  );
}
