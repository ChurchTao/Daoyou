import { Button } from '@app/components/design-system/button';
import { AssistantEditor } from '@app/components/feature/assistants/AssistantEditor';
import { roles } from '@app/components/feature/assistants/roles';
import { useCultivatorIdentity } from '@app/lib/resources/player';
import type { useTravelParty } from './useTravelParty';

export function TravelParty({
  party,
  beast,
  busy,
  onPreview,
}: {
  beast?: string | null;
  party: ReturnType<typeof useTravelParty>;
  busy: boolean;
  onPreview: (
    selection: import('@daoyou/game-domain/assistants').AssistantSelection,
    reloadParty: () => Promise<void>,
  ) => Promise<void>;
}) {
  const {
    directory,
    error,
    reload,
    update,
    editing,
    setEditing,
    solo,
    setSolo,
    members,
    replacements,
    confirmed,
    selection,
  } = party;
  const actor = useCultivatorIdentity().data?.cultivator;
  return (
    <section className="border-ink/15 space-y-2 border-t border-dashed pt-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>
          同行 ·{' '}
          {solo
            ? '本次独行'
            : directory
              ? directory.book.presets[directory.book.active].name
              : '读取中…'}
        </strong>
        <div className="flex flex-wrap gap-2">
          {!editing && (members.length > 0 || solo || error) && (
            <Button disabled={busy} onClick={() => setSolo(!solo)}>
              {solo ? '使用阵容' : '本次独行'}
            </Button>
          )}
          {directory && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setSolo(false);
                setEditing(!editing);
              }}
            >
              {editing ? '返回备战' : '调整同行'}
            </Button>
          )}
        </div>
      </div>
      {error && (
        <p role="alert">
          {error}
          <Button onClick={() => void reload()}>重试</Button>
        </p>
      )}
      {editing && directory ? (
        <>
          <p>保存并启用后返回备战，返回时未保存的调整会丢失。</p>
          <AssistantEditor
            name={actor?.name ?? '本人'}
            directory={directory}
            beast={beast ?? '未安排'}
            reload={reload}
            update={update}
            stale={!!error}
          />
        </>
      ) : (
        <>
          {(directory || solo) && (
            <p>
              本人
              {!solo &&
                members.map((c, i) => (
                  <span key={i} className={c?.available ? '' : 'text-crimson'}>
                    {' '}
                    · {c?.name ?? '未知道友'}（
                    {c?.available ? roles[c.role] : '已失效'}）
                  </span>
                ))}
              {(solo || !members.length) && '独行'}
            </p>
          )}
          {!solo && replacements.length > 0 && (
            <p>{replacements.join('，')}。原预设不变。</p>
          )}
          <p className="text-ink-secondary leading-6">
            道友每场满状态入战，自行出手。敌阵随修士人数调整，灵兽不占席。
          </p>
          {!confirmed && selection && (
            <div className="mt-2 space-y-1 text-sm">
              <p>上方仍为原敌阵，更新预览后方可迎战。</p>
              <Button
                disabled={busy}
                variant="primary"
                onClick={() => void onPreview(selection, reload)}
              >
                更新敌阵预览
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
