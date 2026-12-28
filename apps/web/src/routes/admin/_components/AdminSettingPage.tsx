import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Toast } from '@app/components/design-system/toast';
import { useEffect, useState, type ReactNode } from 'react';
import { AdminPageHeader } from './AdminPage';
import { AdminUnsavedChanges } from './AdminUnsavedChanges';

type Setting = { value: string; source?: string };

/** Single-value settings: the effective value is only replaced by a server response. */
export function AdminSettingPage({
  title,
  description,
  load,
  save,
  current,
  children,
}: {
  title: string;
  description: string;
  load: (signal: AbortSignal) => Promise<Setting>;
  save: (value: string) => Promise<Setting>;
  current: (setting: Setting) => ReactNode;
  children: (
    draft: string,
    update: (value: string) => void,
    saving: boolean,
  ) => ReactNode;
}) {
  const { add } = Toast.useToastManager();
  const [saved, setSaved] = useState<Setting>();
  const [draft, setDraft] = useState('');
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const dirty = saved && draft.trim() !== saved.value;

  function apply(setting: Setting) {
    setSaved(setting);
    setDraft(setting.value);
    setError('');
  }
  function reload() {
    setSaved(undefined);
    setError('');
    setRevision((v) => v + 1);
  }
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .then((setting) => {
        if (!controller.signal.aborted) apply(setting);
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : '加载失败');
      });
    return () => controller.abort();
  }, [load, revision]);

  async function submit() {
    if (!dirty || saving) return;
    setSaving(true);
    setError('');
    try {
      apply(await save(draft.trim()));
      add({ title: `${title}已更新`, type: 'success' });
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-5">
      <AdminUnsavedChanges dirty={!!dirty} busy={saving} />
      <AdminPageHeader title={title} description={description} />
      {!saved ? (
        error ? (
          <ContentState
            kind="error"
            action={<Button onClick={reload}>重试</Button>}
          >
            {error}
          </ContentState>
        ) : (
          <p role="status">加载中…</p>
        )
      ) : (
        <>
          <section className="space-y-2">
            <h3 className="text-ink-secondary text-sm">
              当前生效{saved.source && ` · ${saved.source}`}
            </h3>
            {current(saved)}
          </section>
          <form
            className="border-ink/15 space-y-5 rounded-lg border p-4 sm:p-6"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {children(
              draft,
              (value) => {
                setDraft(value);
                setError('');
              },
              saving,
            )}
            {error && (
              <p role="alert" className="text-crimson text-sm">
                {error}
              </p>
            )}
            <div className="border-ink/10 flex flex-wrap items-center justify-end gap-3 border-t pt-4">
              {dirty && (
                <span className="text-ink-secondary mr-auto text-sm">
                  尚未保存
                </span>
              )}
              <Button
                type="button"
                variant="secondary"
                disabled={saving}
                onClick={() => (dirty ? apply(saved) : reload())}
              >
                {dirty ? '撤销修改' : '重新加载'}
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={!dirty}
                loading={saving}
              >
                保存修改
              </Button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
