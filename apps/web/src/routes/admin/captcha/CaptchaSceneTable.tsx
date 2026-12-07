import type { AdminCaptchaScene } from '@daoyou/contracts/admin/captcha';

const numbers = new Intl.NumberFormat('zh-CN');
const agentPolicy = { identified: '高置信度 Agent', all: '已检测到的 Agent' };

export function CaptchaSceneTable({ scenes }: { scenes: AdminCaptchaScene[] }) {
  return (
    <div
      className="border-ink/15 overflow-x-auto border"
      tabIndex={0}
      role="region"
      aria-label="场景配置表"
    >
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
              '服务异常',
            ].map((label) => (
              <th key={label} scope="col" className="px-3 py-2 font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {scenes.map((scene) => (
            <tr key={scene.id} className="border-ink/10 border-t align-top">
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
                  <span className="font-mono">{scene.tokenTtlMs / 1000}</span>{' '}
                  秒
                </div>
              </td>
              <td className="px-3 py-3">
                {scene.blockAutomatedBrowsers && <div>自动化浏览器</div>}
                {scene.blockAgents && (
                  <div>{agentPolicy[scene.blockAgents]}</div>
                )}
                {!scene.blockAutomatedBrowsers && !scene.blockAgents && '—'}
              </td>
              {(['issued', 'passed', 'rejected', 'unavailable'] as const).map(
                (outcome) => (
                  <td
                    key={outcome}
                    className="px-3 py-3 text-right font-mono font-semibold"
                  >
                    {scene.counts ? numbers.format(scene.counts[outcome]) : '—'}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
