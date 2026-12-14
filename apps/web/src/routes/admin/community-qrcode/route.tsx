import { Toast } from '@app/components/design-system/toast';
import { InputField } from '@app/components/design-system/input';
import { Button } from '@app/components/design-system/button';
import { apiFetch } from '@app/lib/api/fetch';

import { useCallback, useEffect, useState } from 'react';

type LoadState = {
  groupNumber: string;
  customized: boolean;
};

export default function CommunityQqGroupAdminPage() {
  const { add: addToast } = Toast.useToastManager();
  const [groupNumber, setGroupNumber] = useState('');
  const [customized, setCustomized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const response = await apiFetch('/api/admin/community-group');
    const data = (await response.json()) as LoadState & { error?: string };
    if (!response.ok) {
      throw new Error(data.error ?? '加载配置失败');
    }
    setGroupNumber(data.groupNumber ?? '');
    setCustomized(Boolean(data.customized));
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await load();
      } catch (error) {
        if (!cancelled) {
          addToast({
            title: error instanceof Error ? error.message : '加载配置失败',
            type: 'danger',
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load, addToast]);

  const submit = async () => {
    const trimmed = groupNumber.trim();
    if (!trimmed) {
      addToast({ title: '请填写 QQ 群号', type: 'warning' });
      return;
    }

    setSaving(true);
    try {
      const response = await apiFetch('/api/admin/community-group', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupNumber: trimmed }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error ?? '保存失败');
      }
      setGroupNumber(data.groupNumber ?? trimmed);
      setCustomized(true);
      addToast({ title: '已保存，玩家端将显示新的 QQ 群号', type: 'success' });
      await load();
    } catch (error) {
      addToast({
        title: error instanceof Error ? error.message : '保存失败',
        type: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <header className="border-ink/15 bg-paper border border-dashed p-6">
        <p className="text-ink-secondary text-xs tracking-[0.22em]">
          COMMUNITY
        </p>
        <h2 className="font-heading text-ink mt-2 text-3xl">QQ 交流群</h2>
        <p className="text-ink-secondary mt-3 max-w-2xl text-sm leading-7">
          在这里维护玩家端展示的 QQ 群号。保存后即时生效，玩家页会直接读取最新配置；
          若数据库没有配置，则回退为默认群号 `1107586928`。
        </p>
      </header>

      <section className="border-ink/15 bg-paper border border-dashed p-6 space-y-4">
        {!customized && !loading ? (
          <p className="text-ink-secondary text-sm">
            当前尚未写入数据库，玩家端显示的是代码内建默认群号。保存后即可改为后台控制。
          </p>
        ) : null}

        <InputField
          label="QQ 群号"
          value={groupNumber}
          onValueChange={setGroupNumber}
          placeholder="1107586928"
          hint="仅支持 5 到 12 位数字。"
          disabled={loading || saving}
        />

        <div className="flex flex-wrap gap-3">
          <Button
            type="button"
            variant="primary"
            disabled={loading || saving}
            onClick={() => void submit()}
          >
            {saving ? '保存中…' : '保存'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={loading || saving}
            onClick={() => void load()}
          >
            重新加载
          </Button>
        </div>

        <div className="border-ink/20 bg-paper p-4">
          <p className="text-ink-secondary text-xs tracking-[0.16em]">当前生效群号</p>
          <p className="text-ink mt-2 text-2xl tracking-[0.18em]">{groupNumber || '1107586928'}</p>
        </div>
      </section>
    </div>
  );
}
