import { InputField } from '@app/components/design-system/input';
import { apiFetch } from '@app/lib/api/fetch';
import { AdminSettingPage } from '../_components/AdminSettingPage';

const endpoint = '/api/admin/community-group';
async function load(signal: AbortSignal) {
  const response = await apiFetch(endpoint, { signal, cache: 'no-store' });
  const data = await response.json();
  if (!response.ok || typeof data.groupNumber !== 'string')
    throw new Error(data.error ?? '加载QQ 交流群失败');
  return {
    value: data.groupNumber,
    source: data.customized ? '后台配置' : '默认群号',
  };
}
async function save(value: string) {
  if (!/^\d{5,12}$/.test(value))
    throw new Error('请输入 5 到 12 位数字 QQ 群号');
  const response = await apiFetch(endpoint, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ groupNumber: value }),
  });
  const data = await response.json();
  if (!response.ok || typeof data.groupNumber !== 'string')
    throw new Error(data.error ?? '保存失败');
  return { value: data.groupNumber, source: '后台配置' };
}

export default function CommunityQqGroupAdminPage() {
  return (
    <AdminSettingPage
      title="QQ 交流群"
      description="维护玩家端展示的 QQ 群号，保存后立即生效。"
      load={load}
      save={save}
      current={({ value }) => (
        <p className="font-mono text-xl font-semibold">{value}</p>
      )}
    >
      {(draft, update, saving) => (
        <InputField
          label="QQ 群号"
          inputMode="numeric"
          value={draft}
          onValueChange={update}
          disabled={saving}
          hint="仅支持 5 到 12 位数字。"
          containerClassName="max-w-sm"
        />
      )}
    </AdminSettingPage>
  );
}
