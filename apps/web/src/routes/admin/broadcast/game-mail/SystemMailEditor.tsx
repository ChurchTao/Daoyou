import { Button } from '@app/components/design-system/button';
import { Checkbox, CheckboxGroup } from '@app/components/design-system/choices';
import { InputField, TextareaField } from '@app/components/design-system/input';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';

import {
  AlertDialog,
  DialogActions,
} from '@app/components/design-system/dialog';
import { Fieldset } from '@app/components/design-system/form';
import { REALM_STAGE_VALUES, REALM_VALUES } from '@daoyou/constants/realms';
import {
  type MailRealm,
  type SystemMailCampaign,
  type SystemMailInput,
} from '@daoyou/game-domain/mail';
import {
  SPONSORSHIP_TIER_IDS,
  SPONSORSHIP_TIER_META,
  type SponsorshipTierId,
} from '@daoyou/game-domain/sponsorship';
import {
  SystemMailInputSchema,
  formatMailTime,
  systemMailConditionSummary,
} from '@daoyou/game-rules/mail';
import { useLayoutEffect, useRef, useState } from 'react';
import { AdminPageHeader, AdminSteps } from '../../_components/AdminPage';
import { AdminUnsavedChanges } from '../../_components/AdminUnsavedChanges';
import {
  RewardSelectionEditor,
  RewardSelectionPreview,
} from '../../_components/RewardSelectionEditor';
import { parseRewardSelectionDrafts } from '../../_components/RewardSelectionEditor.helpers';
import {
  beijingInput,
  beijingInstant,
  rewardDrafts,
  systemMailRequest,
} from './systemMailUi';

const realmOptions = REALM_VALUES.flatMap((realm) =>
  REALM_STAGE_VALUES.map((stage) => ({ realm, stage })),
);
const realmKey = (realm?: MailRealm) =>
  realm ? `${realm.realm}/${realm.stage}` : '';
const parseRealm = (value: string) =>
  realmOptions.find((realm) => realmKey(realm) === value);

export function SystemMailEditor({
  initial,
  copy = false,
  onClose,
  onSaved,
}: {
  initial?: SystemMailCampaign;
  copy?: boolean;
  onClose: () => void;
  onSaved: (published: boolean) => void;
}) {
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState(initial?.title ?? '');
  const [content, setContent] = useState(initial?.content ?? '');
  const [rewards, setRewards] = useState(() =>
    rewardDrafts(initial?.rewardSelections ?? []),
  );
  const [mode, setMode] = useState(
    initial?.conditions.targetCultivatorId
      ? 'single'
      : (initial &&
            Object.keys(initial.conditions).some(
              (k) => k !== 'createdBeforePublication',
            )) ||
          initial?.conditions.createdBeforePublication
        ? 'filtered'
        : 'all',
  );
  const [target, setTarget] = useState(
    initial?.conditions.targetCultivatorId ?? '',
  );
  const [startsAt, setStartsAt] = useState(() =>
    beijingInput(copy ? Date.now() : (initial?.startsAt ?? Date.now())),
  );
  const [endsAt, setEndsAt] = useState(() =>
    beijingInput(
      copy
        ? Date.now() + 7 * 86400000
        : (initial?.endsAt ?? Date.now() + 7 * 86400000),
    ),
  );
  const [createdFrom, setCreatedFrom] = useState(
    initial?.conditions.createdFrom
      ? beijingInput(initial.conditions.createdFrom)
      : '',
  );
  const [createdBefore, setCreatedBefore] = useState(
    initial?.conditions.createdBefore
      ? beijingInput(initial.conditions.createdBefore)
      : '',
  );
  const [beforePublication, setBeforePublication] = useState(
    initial?.conditions.createdBeforePublication ?? false,
  );
  const [realmMin, setRealmMin] = useState(
    realmKey(initial?.conditions.realmMin),
  );
  const [realmMax, setRealmMax] = useState(
    realmKey(initial?.conditions.realmMax),
  );
  const [sponsorMode, setSponsorMode] = useState(
    initial?.conditions.sponsorship?.mode ?? 'none',
  );
  const [tiers, setTiers] = useState<SponsorshipTierId[]>(
    initial?.conditions.sponsorship?.tiers ?? [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [returning, setReturning] = useState(false);
  // Compare raw fields, including incomplete inputs that do not pass schema validation yet.
  const draft = JSON.stringify({
    title,
    content,
    rewards,
    mode,
    target,
    startsAt,
    endsAt,
    createdFrom,
    createdBefore,
    beforePublication,
    realmMin,
    realmMax,
    sponsorMode,
    tiers,
  });
  const [original] = useState(draft);
  const dirty = draft !== original;
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);
  const [review, setReview] = useState<SystemMailInput | null>(null);
  const saved = useRef<{
    id: string;
    revision: number;
    fingerprint?: string;
  } | null>(
    initial && !copy ? { id: initial.id, revision: initial.revision } : null,
  );
  const creation = useRef<{ id: string; fingerprint: string } | null>(null);

  function input(): SystemMailInput {
    const filtered = mode !== 'all';
    const result = SystemMailInputSchema.safeParse({
      title,
      content,
      rewardSelections: parseRewardSelectionDrafts(rewards, {
        allowEmpty: true,
      }),
      startsAt: beijingInstant(startsAt),
      endsAt: beijingInstant(endsAt),
      conditions: {
        ...(mode === 'single' ? { targetCultivatorId: target.trim() } : {}),
        createdBeforePublication: filtered && beforePublication,
        ...(filtered && createdFrom
          ? { createdFrom: beijingInstant(createdFrom) }
          : {}),
        ...(filtered && createdBefore
          ? { createdBefore: beijingInstant(createdBefore) }
          : {}),
        ...(filtered && realmMin ? { realmMin: parseRealm(realmMin) } : {}),
        ...(filtered && realmMax ? { realmMax: parseRealm(realmMax) } : {}),
        ...(filtered && sponsorMode !== 'none'
          ? { sponsorship: { mode: sponsorMode, tiers } }
          : {}),
      },
    });
    if (!result.success)
      throw new Error(result.error.issues[0]?.message ?? '请检查邮件配置');
    if (
      mode === 'filtered' &&
      !beforePublication &&
      !createdFrom &&
      !createdBefore &&
      !realmMin &&
      !realmMax &&
      sponsorMode === 'none'
    )
      throw new Error('请设置至少一项条件，或选择全部有效角色');
    return result.data;
  }
  function next() {
    setError('');
    try {
      if (step === 0) {
        if (!title.trim() || !content.trim())
          throw new Error('请填写标题和正文');
        parseRewardSelectionDrafts(rewards, { allowEmpty: true });
      } else setReview(input());
      setStep(step + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : '请检查配置');
    }
  }
  async function submit(publish: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const value = input();
      if (publish && Date.parse(value.endsAt) <= Date.now())
        throw new Error('投递结束时间已过，请修改时间');
      const fingerprint = JSON.stringify(value);
      if (saved.current?.fingerprint !== fingerprint) {
        if (saved.current) {
          const updated = await systemMailRequest<{
            id: string;
            revision: number;
          }>(`/${saved.current.id}`, 'PUT', {
            revision: saved.current.revision,
            input: value,
          });
          saved.current = { ...updated, fingerprint };
        } else {
          if (creation.current?.fingerprint !== fingerprint)
            creation.current = { id: crypto.randomUUID(), fingerprint };
          const created = await systemMailRequest<{
            id: string;
            revision: number;
          }>('', 'POST', { requestId: creation.current.id, input: value });
          saved.current = { ...created, fingerprint };
        }
      }
      if (publish)
        await systemMailRequest(`/${saved.current!.id}/publish`, 'POST', {
          revision: saved.current!.revision,
        });
      onSaved(publish);
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setConfirmPublish(false);
      setBusy(false);
    }
  }
  return (
    <div className="max-w-4xl space-y-5">
      <AdminUnsavedChanges
        dirty={dirty}
        busy={busy}
        onReturn={returning ? onClose : undefined}
        cancelReturn={() => setReturning(false)}
      />
      <AdminPageHeader
        title={initial && !copy ? '编辑系统邮件' : '新建系统邮件'}
        description="保存草稿不会投递。发布前请核对收件范围、投递时间和附件。"
        actions={
          <Button
            disabled={busy}
            variant="secondary"
            onClick={() => (dirty ? setReturning(true) : onClose())}
          >
            返回列表
          </Button>
        }
      />
      <AdminSteps
        labels={['内容与奖励', '条件与时间', '核对发布']}
        current={step}
      />
      <Fieldset.Root
        disabled={busy}
        className="border-ink/15 min-w-0 space-y-5 rounded-lg border p-4 sm:p-6"
      >
        <Fieldset.Legend className="sr-only">系统邮件设置</Fieldset.Legend>
        {step === 0 && (
          <>
            <h3 className="font-semibold">邮件内容</h3>
            <InputField
              label="邮件标题"
              value={title}
              onValueChange={setTitle}
            />
            <TextareaField
              label="邮件正文"
              value={content}
              onChange={(event) => setContent(event.currentTarget.value)}
              rows={4}
            />
            <section className="border-ink/10 space-y-3 border-t pt-4">
              <h4 className="font-semibold">附件奖励</h4>
              <RewardSelectionEditor
                value={rewards}
                onChange={setRewards}
                disabled={busy}
                allowEmpty
              />
            </section>
          </>
        )}
        {step === 1 && (
          <>
            <h3 className="font-semibold">投递时间（北京时间）</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              <InputField
                label="投递开始"
                type="datetime-local"
                value={startsAt}
                onValueChange={setStartsAt}
              />
              <InputField
                label="投递结束（不含此时刻）"
                type="datetime-local"
                value={endsAt}
                onValueChange={setEndsAt}
              />
            </div>
            <h3 className="border-ink/10 border-t pt-4 font-semibold">
              收件条件
            </h3>
            <SelectField label="投递范围" value={mode} onValueChange={setMode}>
              <SelectOption value="all">全部有效角色</SelectOption>
              <SelectOption value="filtered">按条件筛选</SelectOption>
              <SelectOption value="single">指定角色</SelectOption>
            </SelectField>
            {mode === 'single' && (
              <InputField
                label="目标角色 ID"
                value={target}
                onValueChange={setTarget}
                placeholder="填写角色的 cultivatorId"
              />
            )}
            {mode !== 'all' && (
              <>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={beforePublication}
                    onCheckedChange={(checked) => setBeforePublication(checked)}
                  />
                  仅发布前创建的角色
                </label>
                <div className="grid gap-4 sm:grid-cols-2">
                  <InputField
                    label="角色创建不早于（可选）"
                    type="datetime-local"
                    value={createdFrom}
                    onValueChange={setCreatedFrom}
                  />
                  <InputField
                    label="角色创建早于（可选）"
                    type="datetime-local"
                    value={createdBefore}
                    onValueChange={setCreatedBefore}
                  />
                  <SelectField
                    label="境界下限"
                    value={realmMin}
                    onValueChange={setRealmMin}
                  >
                    <SelectOption value="">不限</SelectOption>
                    {realmOptions.map((r) => (
                      <SelectOption key={realmKey(r)} value={realmKey(r)}>
                        {r.realm}
                        {r.stage}
                      </SelectOption>
                    ))}
                  </SelectField>
                  <SelectField
                    label="境界上限"
                    value={realmMax}
                    onValueChange={setRealmMax}
                  >
                    <SelectOption value="">不限</SelectOption>
                    {realmOptions.map((r) => (
                      <SelectOption key={realmKey(r)} value={realmKey(r)}>
                        {r.realm}
                        {r.stage}
                      </SelectOption>
                    ))}
                  </SelectField>
                </div>
                <SelectField
                  label="历史最高赞助级别"
                  value={sponsorMode}
                  onValueChange={(v) => {
                    setSponsorMode(v);
                    setTiers([]);
                  }}
                >
                  <SelectOption value="none">不限</SelectOption>
                  <SelectOption value="at_least">不低于指定级别</SelectOption>
                  <SelectOption value="one_of">属于指定级别</SelectOption>
                </SelectField>
                {sponsorMode === 'at_least' && (
                  <SelectField
                    label="最低级别"
                    value={tiers[0] ?? ''}
                    onValueChange={(v) =>
                      setTiers(v ? [v as SponsorshipTierId] : [])
                    }
                  >
                    <SelectOption value="">请选择</SelectOption>
                    {SPONSORSHIP_TIER_IDS.map((t) => (
                      <SelectOption key={t} value={t}>
                        {SPONSORSHIP_TIER_META[t].name}
                      </SelectOption>
                    ))}
                  </SelectField>
                )}
                {sponsorMode === 'one_of' && (
                  <CheckboxGroup
                    value={tiers}
                    onValueChange={(selected) =>
                      setTiers(selected as SponsorshipTierId[])
                    }
                    aria-label="赞助级别"
                    className="grid gap-3 sm:grid-cols-2"
                  >
                    {SPONSORSHIP_TIER_IDS.map((t) => (
                      <label
                        key={t}
                        className="flex items-center gap-2 text-sm"
                      >
                        <Checkbox value={t} />
                        {SPONSORSHIP_TIER_META[t].name}
                      </label>
                    ))}
                  </CheckboxGroup>
                )}
              </>
            )}
            <p className="text-ink-secondary text-sm">
              所有条件须同时满足。角色上线或在线期间检查，符合条件后每位角色投递一次。
            </p>
          </>
        )}
        {step === 2 && review && (
          <>
            <article className="space-y-3">
              <h4 className="text-lg font-semibold break-words">
                {review.title}
              </h4>
              <p className="text-sm leading-7 break-words whitespace-pre-wrap">
                {review.content}
              </p>
            </article>
            <section className="border-ink/10 space-y-2 border-y py-4">
              <p className="text-sm">
                {formatMailTime(review.startsAt)} 至{' '}
                {formatMailTime(review.endsAt)}（北京时间，结束时刻不含）
              </p>
              {systemMailConditionSummary(review.conditions).map((line) => (
                <p key={line} className="text-sm break-words">
                  {line}
                </p>
              ))}
            </section>
            <h3 className="font-semibold">每位角色获得</h3>
            <RewardSelectionPreview value={rewards} />
            <p className="text-ink-secondary text-sm">
              发布后内容与条件固定，可停止后续投递。已收到的邮件仍可正常领取。
            </p>
          </>
        )}
      </Fieldset.Root>
      {error && (
        <p role="alert" className="text-crimson text-sm">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {step > 0 && (
          <Button
            disabled={busy}
            variant="secondary"
            onClick={() => {
              setStep(step - 1);
              setError('');
            }}
          >
            上一步
          </Button>
        )}
        <Button disabled={busy} onClick={() => void submit(false)}>
          保存草稿
        </Button>
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => (step === 2 ? setConfirmPublish(true) : next())}
        >
          {step === 2 ? '发布邮件' : '下一步'}
        </Button>
      </div>
      {review && (
        <AlertDialog.Root
          open={confirmPublish}
          busy={busy}
          onOpenChange={setConfirmPublish}
        >
          <AlertDialog.Surface
            title="确认发布系统邮件？"
            footer={
              <DialogActions>
                <AlertDialog.Close render={<Button variant="secondary" />}>
                  取消
                </AlertDialog.Close>
                <Button
                  variant="primary"
                  loading={busy}
                  onClick={() => void submit(true)}
                >
                  确认发布
                </Button>
              </DialogActions>
            }
          >
            <div className="space-y-3 text-sm wrap-anywhere">
              <p className="font-semibold">{review.title}</p>
              {systemMailConditionSummary(review.conditions).map((line) => (
                <p key={line}>{line}</p>
              ))}
              <p>
                {formatMailTime(review.startsAt)} 至{' '}
                {formatMailTime(review.endsAt)}（北京时间，不含结束时刻）
              </p>
              <p>发布后不能修改内容和条件，已投递的邮件无法撤回。</p>
            </div>
          </AlertDialog.Surface>
        </AlertDialog.Root>
      )}
    </div>
  );
}
