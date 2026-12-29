import { TextareaField } from '@app/components/design-system/input';
import { apiFetch } from '@app/lib/api/fetch';
import { AdminSettingPage } from '../_components/AdminSettingPage';

const endpoint = '/api/admin/announcement';
async function load(signal: AbortSignal) {
  const response = await apiFetch(endpoint, { signal, cache: 'no-store' });
  const data = await response.json();
  if (!response.ok || typeof data.announcement !== 'string')
    throw new Error(data.error ?? '加载游戏公告失败');
  return { value: data.announcement };
}
async function save(value: string) {
  const response = await apiFetch(endpoint, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ announcement: value }),
  });
  const data = await response.json();
  if (!response.ok || typeof data.announcement !== 'string')
    throw new Error(data.error ?? '保存失败');
  return { value: data.announcement };
}

export default function AuthAnnouncementAdminPage() {
  return (
    <AdminSettingPage
      title="游戏公告"
      description="公告显示在登录、注册等认证页顶部，保存后立即生效。"
      load={load}
      save={save}
      current={({ value }) => (
        <p className="wrap-anywhere whitespace-pre-wrap">
          {value || '未展示公告横幅'}
        </p>
      )}
    >
      {(draft, update, saving) => (
        <TextareaField
          label="公告内容"
          rows={5}
          disabled={saving}
          value={draft}
          onChange={(e) => update(e.currentTarget.value)}
          placeholder="例如：今晚 23:00 至 23:30 例行维护，请提前下线。"
          hint={
            draft.trim()
              ? '仅支持纯文本，保存时自动去除首尾空格。'
              : '清空并保存后，玩家端将隐藏公告横幅。'
          }
        />
      )}
    </AdminSettingPage>
  );
}
