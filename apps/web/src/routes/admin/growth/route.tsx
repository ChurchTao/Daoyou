import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import {
  OptionStrip,
  Tabs,
  TabStrip,
} from '@app/components/design-system/tabs';
import type { GrowthQuery } from '@daoyou/contracts/admin/growth';
import { useState } from 'react';
import { AdminPageHeader } from '../_components/AdminPage';
import { useMonitoringQuery } from '../_components/useMonitoringQuery';
import { Channels, Journey, Overview, Retention, type Snapshot } from './views';

const tabs = [
  { value: 'overview', label: '运营总览' },
  { value: 'retention', label: '玩家留存' },
  { value: 'journey', label: '新手成长' },
  { value: 'channels', label: '渠道质量' },
];
const ranges = [
  { value: '7', label: '近 7 天' },
  { value: '30', label: '近 30 天' },
  { value: '90', label: '近 90 天' },
] as const;

export default function GrowthPage() {
  const [tab, setTab] = useState<string | number>('overview');
  const [days, setDays] = useState<GrowthQuery['days']>('30');
  const [refresh, setRefresh] = useState(0);
  const response = useMonitoringQuery<Snapshot>(
    `/api/admin/growth?days=${days}`,
    refresh,
    300000,
  );
  const data = response?.data;
  const available = data?.daily.filter((d) => d.values).length ?? 0;
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="玩家增长"
        description="按账号去重，当前在线按角色统计。北京时间，每 5 分钟刷新，今日数据仍在累积。"
        actions={
          <Button variant="secondary" onClick={() => setRefresh((n) => n + 1)}>
            刷新
          </Button>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <OptionStrip
          label="统计区间"
          options={ranges}
          value={days}
          onValueChange={setDays}
        />
        {data && (
          <span className="text-ink-secondary font-mono text-xs">
            {data.from} 至 {data.today} ·{' '}
            {new Date(data.generatedAt).toLocaleTimeString('zh-CN', {
              timeZone: 'Asia/Shanghai',
              hour12: false,
            })}{' '}
            更新
          </span>
        )}
      </div>
      {!response && <p role="status">正在读取增长数据…</p>}
      {response?.error && (
        <ContentState kind="error">
          {response.error}
          {data ? '，当前显示上次读取结果。' : ''}
        </ContentState>
      )}
      {data && (
        <Tabs.Root value={tab} onValueChange={setTab}>
          <TabStrip label="增长分析" options={tabs} />
          <div className="mt-5 space-y-5">
            {!available && tab !== 'channels' ? (
              <ContentState kind="empty">
                {data.firstDay
                  ? '所选时段没有采集记录，请扩大日期范围。'
                  : '尚无增长记录。新版服务收到首笔注册或有效操作后开始统计。'}
              </ContentState>
            ) : (
              <>
                {(available < data.daily.length ||
                  data.firstDay === data.from) && (
                  <p className="text-ink-secondary text-xs leading-5">
                    区间内有 {available} 天记录。首次记录日 {data.firstDay}{' '}
                    可能不完整，留存和滚动指标排除首日及有缺口的观察窗口。
                  </p>
                )}
                <Tabs.Panel value="overview">
                  <Overview data={data} />
                </Tabs.Panel>
                <Tabs.Panel value="retention">
                  <Retention data={data} />
                </Tabs.Panel>
                <Tabs.Panel value="journey">
                  <Journey data={data} />
                </Tabs.Panel>
                <Tabs.Panel value="channels">
                  <Channels data={data} />
                </Tabs.Panel>
                <p className="text-ink-secondary border-ink/15 border-t pt-3 text-xs leading-6">
                  “—”
                  表示样本为空、数据缺失或观察期未满。激活以新账号首次完成石滩山豕战为准。登录、挂机和单纯创角不计有效活跃。统计未过滤刷初始号。
                  {days !== '90' && ' 查看 D30 请选近 90 天。'}
                </p>
              </>
            )}
          </div>
        </Tabs.Root>
      )}
    </div>
  );
}
