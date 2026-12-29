import { Button, ButtonLink } from '@app/components/design-system/button';
import { Fieldset } from '@app/components/design-system/form';
import { InputField, TextareaField } from '@app/components/design-system/input';
import { Toast } from '@app/components/design-system/toast';
import { apiFetch } from '@app/lib/api/fetch';

import { useState } from 'react';
import { AdminSteps } from '../../_components/AdminPage';
import {
  RewardSelectionEditor,
  RewardSelectionPreview,
} from '../../_components/RewardSelectionEditor';
import {
  parseRewardSelectionDrafts,
  type RewardSelectionDraft,
} from '../../_components/RewardSelectionEditor.helpers';

export function RedeemCodeCreateForm() {
  const { add: addToast } = Toast.useToastManager();
  const [step, setStep] = useState(0);
  const [code, setCode] = useState('');
  const [rewardSelections, setRewardSelections] = useState<
    RewardSelectionDraft[]
  >([]);
  const [mailTitle, setMailTitle] = useState('');
  const [mailContent, setMailContent] = useState('');
  const [totalLimit, setTotalLimit] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [loading, setLoading] = useState(false);
  const [createdCode, setCreatedCode] = useState('');
  const [error, setError] = useState('');
  const next = () => {
    try {
      if (step === 0) {
        if (!mailTitle.trim() || !mailContent.trim())
          throw new Error('请填写奖励邮件的标题与正文');
        parseRewardSelectionDrafts(rewardSelections);
      } else {
        if (
          totalLimit &&
          (!Number.isInteger(Number(totalLimit)) ||
            Number(totalLimit) < 1 ||
            Number(totalLimit) > 100000000)
        )
          throw new Error('领取名额必须为 1 至 100000000 的整数');
        if (startsAt && endsAt && startsAt > endsAt)
          throw new Error('结束时间不能早于生效时间');
      }
      setError('');
      setStep(step + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '请检查配置');
    }
  };
  const submit = async () => {
    if (loading) return;
    setError('');
    setLoading(true);
    try {
      const response = await apiFetch('/api/admin/redeem-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: code.trim() || undefined,
          rewardSelections: parseRewardSelectionDrafts(rewardSelections),
          mailTitle: mailTitle.trim(),
          mailContent: mailContent.trim(),
          totalLimit: totalLimit.trim() ? Number(totalLimit) : null,
          startsAt: startsAt || undefined,
          endsAt: endsAt || undefined,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? '创建兑换码失败');
      setCreatedCode(data.redeemCode.code);
      setStep(3);
    } catch (e) {
      setError(e instanceof Error ? e.message : '创建兑换码失败');
    } finally {
      setLoading(false);
    }
  };
  if (step === 3)
    return (
      <div className="space-y-5 py-8" role="status">
        <h3 className="text-xl font-semibold">兑换码已创建</h3>
        <p className="font-mono text-2xl break-all">{createdCode}</p>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(createdCode);
                addToast({ title: '兑换码已复制', type: 'success' });
              } catch {
                addToast({
                  title: '复制失败，请手动选择兑换码复制',
                  type: 'warning',
                });
              }
            }}
          >
            复制兑换码
          </Button>
          <ButtonLink href="/admin/redeem-codes">返回列表</ButtonLink>
        </div>
      </div>
    );
  return (
    <div className="space-y-5">
      <AdminSteps
        labels={['奖励与邮件', '领取设置', '核对创建']}
        current={step}
      />
      <Fieldset.Root
        disabled={loading}
        className="border-ink/15 min-w-0 space-y-5 rounded-lg border p-4 sm:p-6"
      >
        <Fieldset.Legend className="sr-only">兑换码设置</Fieldset.Legend>
        {step === 0 && (
          <>
            <section className="space-y-3">
              <h3 className="font-semibold">每次兑换获得</h3>
              <RewardSelectionEditor
                value={rewardSelections}
                onChange={setRewardSelections}
                disabled={loading}
              />
            </section>
            <div className="border-ink/10 space-y-4 border-t pt-5">
              <h3 className="font-semibold">奖励邮件</h3>
              <InputField
                label="邮件标题"
                maxLength={200}
                value={mailTitle}
                onValueChange={setMailTitle}
                placeholder="例如：活动兑换奖励"
              />
              <TextareaField
                label="邮件正文"
                maxLength={10000}
                value={mailContent}
                onChange={(event) => setMailContent(event.currentTarget.value)}

                rows={4}
              />
            </div>
          </>
        )}
        {step === 1 && (
          <>
            <h3 className="font-semibold">兑换规则</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <InputField
                label="兑换码"
                hint="自定义时使用 6–64 位大写字母或数字"
                maxLength={64}
                value={code}
                onValueChange={(v) => setCode(v.toUpperCase())}
                placeholder="留空自动生成"
              />
              <InputField
                label="领取名额"
                type="number"
                min={1}
                max={100000000}
                value={totalLimit}
                onValueChange={setTotalLimit}
                placeholder="留空表示不限"
              />
            </div>
            <h3 className="border-ink/10 border-t pt-5 font-semibold">
              有效期
            </h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <InputField
                label="生效时间"
                type="datetime-local"
                value={startsAt}
                onValueChange={setStartsAt}
                hint="留空立即生效"
              />
              <InputField
                label="结束时间"
                type="datetime-local"
                value={endsAt}
                onValueChange={setEndsAt}
                hint="留空长期有效"
              />
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <h3 className="font-semibold">核对领取设置</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
              <dt className="text-ink-secondary">兑换码</dt>
              <dd className="font-mono break-all">
                {code.trim() || '自动生成'}
              </dd>
              <dt className="text-ink-secondary">领取名额</dt>
              <dd className="font-mono">{totalLimit || '不限'}</dd>
              <dt className="text-ink-secondary">生效时间</dt>
              <dd>
                {startsAt ? new Date(startsAt).toLocaleString() : '立即生效'}
              </dd>
              <dt className="text-ink-secondary">结束时间</dt>
              <dd>{endsAt ? new Date(endsAt).toLocaleString() : '长期有效'}</dd>
            </dl>
            <section className="border-ink/10 space-y-3 border-y py-5">
              <h3 className="font-semibold break-words">{mailTitle}</h3>
              <p className="text-sm leading-7 break-words whitespace-pre-wrap">
                {mailContent}
              </p>
            </section>
            <section className="space-y-3">
              <h3 className="text-sm font-semibold">每次兑换获得</h3>
              <RewardSelectionPreview value={rewardSelections} />
            </section>
          </>
        )}
      </Fieldset.Root>
      {error && (
        <p role="alert" className="text-crimson text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        {step === 0 ? (
          <ButtonLink disabled={loading} href="/admin/redeem-codes">
            取消
          </ButtonLink>
        ) : (
          <Button
            disabled={loading}
            onClick={() => {
              setError('');
              setStep(step - 1);
            }}
          >
            上一步
          </Button>
        )}
        <Button
          variant="primary"
          loading={loading}
          onClick={() => (step < 2 ? next() : void submit())}
        >
          {step === 2 ? '确认创建' : '下一步'}
        </Button>
      </div>
    </div>
  );
}
