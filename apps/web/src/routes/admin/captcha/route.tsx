import { InkButton } from '@app/components/ui/InkButton';
import { InkNotice } from '@app/components/ui/InkNotice';
import { apiFetch } from '@app/lib/api/fetch';
import type { AdminCaptchaOverview } from '@daoyou/contracts/admin/captcha';
import type { ApiResult } from '@daoyou/contracts/http';
import {
  useLoaderData,
  useRevalidator,
  type LoaderFunctionArgs,
} from 'react-router';
import { AdminPageHeader } from '../_components/AdminPage';

const numbers = new Intl.NumberFormat('zh-CN');
const agentPolicy = { identified: '高置信度 Agent', all: '已检测到的 Agent' };

export async function loader({ request }: LoaderFunctionArgs) {
  try {
    const response = await apiFetch('/api/admin/captcha', {
      cache: 'no-store',
      signal: request.signal,
    });
    const payload = (await response.json()) as ApiResult<AdminCaptchaOverview>;
    if (response.ok && payload.success) return payload.data;
  } catch {
    // The page offers a retry for network errors and unsuccessful reads.
  }
  return null;
}

export default function AdminCaptchaPage() {
  const overview = useLoaderData<typeof loader>();
  const refresh = useRevalidator();
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="人机验证"
        description={
          (overview && (overview.enabled ? 'Cap 已启用' : 'Cap 已关闭')) ||
          undefined
        }
        actions={
          <InkButton
            pending={refresh.state === 'loading'}
            pendingLabel="正在刷新…"
            onClick={() => void refresh.revalidate()}
          >
            刷新
          </InkButton>
        }
      />
      {overview ? (
        <>
          <p className="text-ink-secondary text-sm">
            近 7 天 · {overview.fromDate} 至 {overview.toDate}
            （北京时间）。统计从功能启用后开始累积。
          </p>
          {overview.scenes.some((scene) => scene.counts === null) && (
            <InkNotice tone="warning">验证统计暂不可用，请刷新重试。</InkNotice>
          )}
          <div className="border-ink/15 overflow-x-auto border">
            <table
              className="w-full min-w-max text-left text-sm"
              aria-label="各场景验证配置和统计"
            >
              <thead className="bg-ink/5 text-ink-secondary">
                <tr>
                  {[
                    '场景',
                    '验证方式',
                    'HashWX',
                    '有效期上限',
                    '拦截',
                    '签发',
                    '验签通过',
                    '验签拒绝',
                  ].map((label) => (
                    <th
                      key={label}
                      scope="col"
                      className="px-3 py-2 font-medium"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {overview.scenes.map((scene) => (
                  <tr
                    key={scene.id}
                    className="border-ink/10 border-t align-top"
                  >
                    <th scope="row" className="px-3 py-3 font-semibold">
                      {scene.label}
                    </th>
                    <td className="px-3 py-3">
                      {scene.interaction === 'invisible' ? '隐形' : '勾选'}
                      <div className="text-ink-secondary text-xs">
                        {scene.protocols.join(' + ')}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span className="font-mono font-semibold">
                        {numbers.format(scene.hashwxDifficulty)}
                      </span>
                      <div className="text-ink-secondary text-xs">
                        {scene.hashwxChallengeCount} 组 · 每函数{' '}
                        {numbers.format(scene.hashwxNoncesPerHash)} 个 nonce
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div>
                        挑战{' '}
                        <span className="font-mono">
                          {scene.challengeTtlMs / 1000}
                        </span>{' '}
                        秒
                      </div>
                      <div>
                        凭证{' '}
                        <span className="font-mono">
                          {scene.tokenTtlMs / 1000}
                        </span>{' '}
                        秒
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      {scene.blockAutomatedBrowsers && <div>自动化浏览器</div>}
                      {scene.blockAgents && (
                        <div>{agentPolicy[scene.blockAgents]}</div>
                      )}
                      {!scene.blockAutomatedBrowsers &&
                        !scene.blockAgents &&
                        '—'}
                    </td>
                    {(['issued', 'passed', 'rejected'] as const).map(
                      (outcome) => (
                        <td
                          key={outcome}
                          className="px-3 py-3 text-right font-mono font-semibold"
                        >
                          {scene.counts
                            ? numbers.format(scene.counts[outcome])
                            : '—'}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <InkNotice tone="warning">无法读取人机验证，请刷新重试。</InkNotice>
      )}
    </div>
  );
}
