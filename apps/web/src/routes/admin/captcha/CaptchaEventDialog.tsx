import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';

import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Drawer } from '@app/components/design-system/drawer';
import type {
  AdminCaptchaEventDetail,
  AdminCaptchaSensitiveDetail,
} from '@daoyou/contracts/admin/captcha';
import { useEffect, useState } from 'react';
import {
  CAPTCHA_ENDPOINT,
  captchaDuration,
  captchaTime,
  loadCaptchaData,
  outcomeLabels,
  rejectionLabels,
  stageLabels,
} from './captchaView';

function DetailFields({
  fields,
}: {
  fields: [string, string | number | null][];
}) {
  return (
    <dl className="grid grid-cols-[minmax(6.5rem,auto)_1fr] gap-x-4 gap-y-2 text-sm">
      {fields.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-ink-secondary">{label}</dt>
          <dd className="min-w-0 break-words">{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CaptchaEventDialog({
  id,
  onClose,
}: {
  id: string;
  onClose: () => void;
}) {
  const [event, setEvent] = useState<AdminCaptchaEventDetail | null>();
  const [sensitive, setSensitive] =
    useState<AdminCaptchaSensitiveDetail | null>();
  const [loadingSensitive, setLoadingSensitive] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const path = `${CAPTCHA_ENDPOINT}/events/${id}`;

  useEffect(() => {
    const controller = new AbortController();
    void loadCaptchaData<AdminCaptchaEventDetail>(path, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setEvent(data);
      },
    );
    return () => controller.abort();
  }, [path]);

  async function revealSensitive() {
    setLoadingSensitive(true);
    setSensitive(
      await loadCaptchaData<AdminCaptchaSensitiveDetail>(`${path}/sensitive`),
    );
    setLoadingSensitive(false);
  }

  return (
    <Drawer.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Drawer.Surface title="验证事件详情" size="lg">
        <div className="space-y-4">
          {event === undefined && <p role="status">正在读取详情…</p>}
          {event === null && (
            <ContentState kind="error">读取失败或这条记录已过期。</ContentState>
          )}
          {event && (
            <>
              <DetailFields
                fields={[
                  ['事件 ID', event.id],
                  ['时间', captchaTime.format(event.occurredAt)],
                  ['场景', event.scene],
                  ['阶段', stageLabels[event.stage]],
                  ['结果', outcomeLabels[event.outcome]],
                  [
                    '原因',
                    event.reason
                      ? rejectionLabels[event.reason]
                      : event.reasonCode,
                  ],
                  ['原因码', event.reasonCode],
                  ['策略版本', event.policyVersion],
                  ['挑战关联 ID', event.challengeRef],
                  [
                    '浏览器与系统',
                    [event.browser, event.os, event.device]
                      .filter(Boolean)
                      .join(' · ') || null,
                  ],
                  ['来源网段', event.ipNetwork],
                  [
                    'IP 来源',
                    event.ipSource === 'proxy'
                      ? '代理请求头'
                      : event.ipSource === 'local'
                        ? '本地连接'
                        : '未知',
                  ],
                  ['服务端处理', captchaDuration(event.serverMs)],
                  ['签发至验签完成', captchaDuration(event.challengeAgeMs)],
                  ...(event.accountId
                    ? ([
                        ['参赛账号 ID', event.accountId],
                        ['赛期', event.matchWeek],
                        ['已答题数', event.questionPosition],
                      ] satisfies [string, string | number | null][])
                    : []),
                ]}
              />
              {event.signals && (
                <section className="border-ink/10 space-y-2 border-t pt-3">
                  <h4 className="font-semibold">Cap 判定信号</h4>
                  <DetailFields
                    fields={[
                      ['风险标记', event.signals.flags.join('、') || null],
                      ['拦截依据', event.signals.blockedBy.join('、') || null],
                      ['行为评分', event.signals.behavior?.score ?? null],
                      ['行为判定', event.signals.behavior?.verdict ?? null],
                      [
                        '代理',
                        event.signals.agent
                          ? [
                              event.signals.agent.name,
                              event.signals.agent.confidence,
                              event.signals.agent.verified
                                ? '已验证'
                                : '未验证',
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : null,
                      ],
                    ]}
                  />
                </section>
              )}
              {event.canReadSensitive && (
                <section className="border-ink/10 space-y-2 border-t pt-3">
                  {sensitive ? (
                    <DetailFields
                      fields={[
                        ['原始 UA', sensitive.userAgent],
                        ['完整 IP', sensitive.ip],
                        ['访问截止', captchaTime.format(sensitive.expiresAt)],
                      ]}
                    />
                  ) : (
                    <>
                      <Button
                        loading={loadingSensitive}
                        onClick={() => setConfirm(true)}
                      >
                        查看原始请求信息
                      </Button>
                      {sensitive === null && (
                        <p role="status" className="text-ink-secondary text-sm">
                          原始请求信息已过期、未采集或暂时无法读取。
                        </p>
                      )}
                    </>
                  )}
                </section>
              )}
            </>
          )}
        </div>
        <AlertDialog.Root open={confirm} onOpenChange={setConfirm}>
          <AlertDialog.Surface
            title="查看原始请求信息？"
            footer={
              <DialogActions>
                <AlertDialog.Close render={<Button variant="secondary" />}>
                  取消
                </AlertDialog.Close>
                <Button
                  variant="primary"
                  onClick={() => {
                    setConfirm(false);
                    void revealSensitive();
                  }}
                >
                  确认查看
                </Button>
              </DialogActions>
            }
          >
            将显示完整 IP 地址和浏览器原始 UA，仅在排查该事件时查看。
          </AlertDialog.Surface>
        </AlertDialog.Root>
      </Drawer.Surface>
    </Drawer.Root>
  );
}
