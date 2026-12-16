import { Button, ButtonLink } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { DialogSubmit } from '@app/components/design-system/dialog-submit';
import { DisclosureButton } from '@app/components/design-system/disclosure';
import { Drawer } from '@app/components/design-system/drawer';
import { VerticalScroll } from '@app/components/design-system/scroll-area';
import { Tabs } from '@app/components/design-system/tabs';
import { GameLoadingState } from '@app/components/game-shell/GameLoadingState';

import { apiFetch } from '@app/lib/api/fetch';
import { invalidateCachedRequest } from '@app/lib/client/requestCache';
import { cn } from '@app/lib/cn';
import { useResourceMutation } from '@app/lib/resources/mutations';
import type {
  AvatarCollectionScope,
  AvatarEquipResult,
} from '@daoyou/contracts/player/avatar';
import { useRef, useState } from 'react';
import {
  CultivatorAvatar,
  type CultivatorPortrait,
} from '../cultivator/CultivatorAvatar';
import {
  AVATAR_API,
  useAvatarCollection,
  useAvatarEquip,
} from './avatarCollection';

const views = [
  { value: 'collection', label: '我的墨像' },
  { value: 'trash', label: '废纸篓' },
];

type AvatarGalleryProps = {
  cultivator: CultivatorPortrait & { id: string };
  onClose: () => void;
  onEquipped?: (result: AvatarEquipResult, readAt: number) => void;
  onCollectionChanged?: (avatarId: string, trashed: boolean) => void;
  studioHref?: string;
};

export function AvatarGallery({
  cultivator,
  onClose,
  onEquipped,
  onCollectionChanged,
  studioHref,
}: AvatarGalleryProps) {
  const { mutate } = useResourceMutation();
  const { equip, equipping, equipError } = useAvatarEquip(cultivator.id);
  const [scope, setScope] = useState<AvatarCollectionScope>('collection');
  const collection = useAvatarCollection({ scope });
  const [selected, setSelected] = useState<string | null>();
  const [large, setLarge] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string>();
  const pane = useRef<HTMLDivElement>(null);
  const [equipped, setEquipped] = useState<string | null>();
  const [moving, setMoving] = useState(false);
  const [moveError, setMoveError] = useState('');
  const [notice, setNotice] = useState('');
  const active =
    equipped === undefined ? (cultivator.avatarId ?? null) : equipped;
  const inTrash = scope === 'trash';
  const busy = moving || equipping;

  function applyEquipped(result: AvatarEquipResult, readAt: number) {
    setEquipped(result.avatarId);
    onEquipped?.(result, readAt);
  }

  async function apply(avatarId: string | null) {
    const readAt = performance.now();
    const result = await equip(avatarId);
    if (result) applyEquipped(result, readAt);
  }

  async function move(avatarId: string) {
    if (busy) return;
    setMoving(true);
    setMoveError('');
    const readAt = performance.now();
    const path = `${AVATAR_API}/${encodeURIComponent(avatarId)}`;
    try {
      const result = await mutate<AvatarEquipResult>(
        inTrash
          ? apiFetch(`${path}/restore`, { method: 'PUT' })
          : apiFetch(path, { method: 'DELETE' }),
      );
      if (result.avatarId !== active) {
        invalidateCachedRequest(`card-settings:${cultivator.id}`);
        applyEquipped(result, readAt);
      }
      onCollectionChanged?.(avatarId, !inTrash);
      setNotice(inTrash ? '墨像已恢复到收藏。' : '墨像已移入废纸篓。');
      collection.remove(avatarId);
      select(undefined);
      pane.current?.focus({ preventScroll: true });
    } catch (reason) {
      setMoveError(
        reason instanceof Error ? reason.message : '暂时无法处理墨像',
      );
    } finally {
      setMoving(false);
    }
  }

  const candidate =
    selected === undefined
      ? inTrash
        ? (collection.avatars[0]?.id ?? null)
        : active
      : selected;
  const canEquip = candidate !== active;
  const entry = collection.avatars.find((avatar) => avatar.id === candidate);
  const avatars = inTrash
    ? collection.avatars
    : [{ id: null, description: '默认墨像' }, ...collection.avatars];

  function select(id: string | null | undefined) {
    setSelected(id);
    setLarge(false);
  }

  const deleteEntry =
    deleteTarget &&
    collection.avatars.find((avatar) => avatar.id === deleteTarget);
  return (
    <>
      <Drawer.Root
        busy={busy}
        open={true}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Tabs.Root
          className="contents"
          value={scope}
          onValueChange={(value) => {
            if (busy || scope === value) return;
            setScope(value === 'trash' ? 'trash' : 'collection');
            select(undefined);
            setNotice('');
            setMoveError('');
          }}
        >
          <Drawer.Surface
            layout="workspace"
            title="头像收藏"
            size="md"
            header={{ kind: 'navigation', label: '头像收藏', options: views }}
            footer={
              inTrash ? (
                entry ? (
                  <div className="flex justify-end">
                    <Button
                      className="min-h-11"
                      variant="primary"
                      disabled={collection.paging}
                      loading={moving}
                      loadingLabel="恢复中……"
                      onClick={() => void move(entry.id)}
                    >
                      恢复到收藏
                    </Button>
                  </div>
                ) : undefined
              ) : (
                <div className="flex flex-wrap justify-end gap-x-2">
                  {canEquip ? (
                    <Button
                      className="min-h-11"
                      variant="primary"
                      disabled={moving}
                      loading={equipping}
                      loadingLabel="更换中……"
                      onClick={() => void apply(candidate)}
                    >
                      启用头像
                    </Button>
                  ) : null}
                  <Button
                    className="min-h-11"
                    variant="secondary"
                    disabled={
                      !candidate ||
                      !collection.view ||
                      busy ||
                      collection.paging
                    }
                    onClick={() => setDeleteTarget(candidate ?? undefined)}
                  >
                    删除
                  </Button>
                  {studioHref ? (
                    <ButtonLink
                      className="min-h-11"
                      href={studioHref}
                      variant={canEquip ? 'secondary' : 'primary'}
                    >
                      前往绘制
                    </ButtonLink>
                  ) : null}
                </div>
              )
            }
          >
            <Tabs.Panel value={scope} className="space-y-4">
              <p role="status" className="text-teal text-sm empty:hidden">
                {notice}
              </p>
              <div ref={pane} tabIndex={-1} className="space-y-5 outline-none">
                {!inTrash || entry ? (
                  <section
                    className="grid grid-cols-[minmax(5.4rem,1fr)_minmax(0,1.2fr)] items-center gap-4 sm:gap-6"
                    aria-label="选中头像预览"
                  >
                    <CultivatorAvatar
                      key={candidate ?? 'default'}
                      {...cultivator}
                      avatarId={candidate}
                      size="384"
                      className="bg-paper-2/60 aspect-square w-full"
                    />
                    <div className="min-w-0 space-y-1">
                      <h3 className="font-heading text-xl sm:text-2xl">
                        {inTrash
                          ? '待恢复墨像'
                          : candidate
                            ? '收藏墨像'
                            : '默认墨像'}
                      </h3>
                      {!inTrash && candidate === active ? (
                        <p className="text-ink-secondary text-xs leading-5">
                          使用中
                        </p>
                      ) : null}
                      {entry ? (
                        <VerticalScroll
                          label="头像说明"
                          indicator="fade"
                          viewportClassName="max-h-20"
                          contentClassName="text-ink text-sm leading-6 wrap-anywhere"
                        >
                          {entry.description}
                        </VerticalScroll>
                      ) : null}
                      {candidate ? (
                        <DisclosureButton
                          expanded={large}
                          onClick={() => setLarge((value) => !value)}
                        >
                          墨像大图
                        </DisclosureButton>
                      ) : null}
                    </div>
                  </section>
                ) : null}
                {large && candidate ? (
                  <CultivatorAvatar
                    {...cultivator}
                    avatarId={candidate}
                    size="1024"
                    className="mx-auto aspect-square w-full"
                  />
                ) : null}
                {moveError || (!inTrash && equipError) ? (
                  <p role="alert" className="text-crimson text-sm">
                    {moveError || equipError}
                  </p>
                ) : null}
                <section
                  className={cn(
                    'space-y-3',
                    avatars.length > 0 && 'border-ink/15 border-t pt-4',
                  )}
                  aria-label={inTrash ? '废纸篓中的墨像' : '我的墨像'}
                >
                  {avatars.length > 0 ? (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-3">
                      {avatars.map((avatar) => (
                        <button
                          key={avatar.id ?? 'default'}
                          type="button"
                          aria-label={`${avatar.description}${!inTrash && active === avatar.id ? '，使用中' : ''}`}
                          aria-pressed={candidate === avatar.id}
                          disabled={busy}
                          onClick={() => select(avatar.id)}
                          className={cn(
                            'focus-visible:outline-crimson relative min-w-0 cursor-pointer border p-0.5 text-left',
                            candidate === avatar.id
                              ? 'border-crimson'
                              : 'hover:border-wood/40 border-transparent',
                          )}
                        >
                          <CultivatorAvatar
                            {...cultivator}
                            avatarId={avatar.id}
                            name={avatar.id ? cultivator.name : '默认头像'}
                            size="96"
                            lazy
                            decorative
                            className="bg-paper-2/60 block aspect-square w-full"
                          />
                          <span className="text-ink-secondary block truncate px-1 pt-1 text-xs">
                            {avatar.id ? avatar.description : '默认墨像'}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {!collection.view && !collection.error ? (
                    <GameLoadingState
                      variant="inline"
                      message={inTrash ? '正在读取废纸篓……' : '正在读取收藏……'}
                    />
                  ) : null}
                  {collection.error ? (
                    <ContentState
                      kind="error"
                      action={<Button onClick={collection.reload}>重试</Button>}
                    >
                      {collection.error}
                    </ContentState>
                  ) : null}
                  {collection.nextCursor ? (
                    <Button
                      className="min-h-11"
                      disabled={busy}
                      loading={collection.paging}
                      onClick={() => void collection.nextPage()}
                    >
                      查看更多墨像
                    </Button>
                  ) : null}
                </section>
              </div>
            </Tabs.Panel>
          </Drawer.Surface>
        </Tabs.Root>
      </Drawer.Root>
      <AlertDialog.Root
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) (() => setDeleteTarget(undefined))();
        }}
      >
        {deleteTarget ? (
          <AlertDialog.Surface
            title={'删除墨像'}
            footer={
              <DialogActions>
                <AlertDialog.Close render={<Button variant="secondary" />}>
                  {'取消'}
                </AlertDialog.Close>
                <DialogSubmit
                  action={() => move(deleteTarget)}
                  onComplete={() => setDeleteTarget(undefined)}
                  loadingLabel={'删除中……'}
                >
                  {'确认删除'}
                </DialogSubmit>
              </DialogActions>
            }
          >
            {
              <div className="space-y-2">
                {deleteEntry ? (
                  <p className="wrap-anywhere">{deleteEntry.description}</p>
                ) : null}
                <p>删除后会从收藏和颜值榜隐藏，可在废纸篓恢复。</p>
                {deleteTarget === active ? <p>角色将切回默认头像。</p> : null}
              </div>
            }
          </AlertDialog.Surface>
        ) : null}
      </AlertDialog.Root>
    </>
  );
}
