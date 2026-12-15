import { Button } from '@app/components/design-system/button';
import { Menu } from '@app/components/design-system/menu';
import { Toast } from '@app/components/design-system/toast';
import { Toolbar } from '@app/components/design-system/toolbar';
import { combatV6Request } from '@app/components/feature/combat-v6/request';
import { useState } from 'react';

export function ReplayShare({ id }: { id: string }) {
  const [sharing, setSharing] = useState(false);
  const { add } = Toast.useToastManager();
  async function share(kind: 'link' | 'world') {
    setSharing(true);
    try {
      if (kind === 'link') {
        const result = await combatV6Request<{ shareCode: string }>(
          `/api/combat-v6/replays/${encodeURIComponent(id)}/share`,
          { method: 'POST' },
        );
        await navigator.clipboard.writeText(
          `${window.location.origin}/combat-replay/${result.shareCode}`,
        );
        add({
          title: '公开回放链接已复制，可发给其他道友查看。',
          type: 'success',
        });
      } else {
        await combatV6Request('/api/world-chat/messages', {
          method: 'POST',
          body: JSON.stringify({
            messageType: 'combat_v6_replay',
            battleId: id,
          }),
        });
        add({ title: '战绩已分享到世界聊天。', type: 'success' });
      }
    } catch (error) {
      add({
        title: error instanceof Error ? error.message : '分享失败',
        type: 'error',
      });
    } finally {
      setSharing(false);
    }
  }

  return (
    <Menu.Root>
      <Toolbar.Button
        render={<Menu.Trigger render={<Button variant="secondary" />} />}
        disabled={sharing}
        aria-busy={sharing}
      >
        分享
      </Toolbar.Button>
      <Menu.Surface align="end">
        <Menu.Item disabled={sharing} onClick={() => void share('world')}>
          分享到世界聊天
        </Menu.Item>
        <Menu.Item disabled={sharing} onClick={() => void share('link')}>
          复制公开链接
        </Menu.Item>
      </Menu.Surface>
    </Menu.Root>
  );
}
