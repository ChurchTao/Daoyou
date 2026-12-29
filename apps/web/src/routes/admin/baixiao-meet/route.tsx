import { Button } from '@app/components/design-system/button';
import { ContentState } from '@app/components/design-system/content-state';
import { Notice } from '@app/components/design-system/notice';
import { baixiaoPost, requestBaixiao } from '@app/lib/api/baixiao';
import {
  BAIXIAO_IMPORT_BATCH_SIZE,
  type BaixiaoAdminView,
  type BaixiaoImportResult,
  type BaixiaoPracticeQuestion,
  type BaixiaoQuestionStatus,
} from '@daoyou/contracts/baixiao/meet';
import type { BaixiaoQuestionData } from '@daoyou/game-domain/baixiao/question';
import { useEffect, useRef, useState } from 'react';
import { AdminPageHeader } from '../_components/AdminPage';
import { BaixiaoBankList } from './BaixiaoBankList';
import { BaixiaoBankOverview, BaixiaoRoundStatus } from './BaixiaoBankOverview';
import { BaixiaoImportDialog } from './BaixiaoImportDialog';
import { BaixiaoPractice } from './BaixiaoPractice';
import { statusLabels } from './presentation';

const endpoint = '/api/admin/baixiao-meet';

export default function BaixiaoAdminRoute() {
  const [data, setData] = useState<BaixiaoAdminView | null>(null);
  const [dialog, setDialog] = useState<'import' | 'practice' | null>(null);
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<{
    message: string;
    source: 'read' | 'action';
  }>();
  const reading = useRef<AbortController>(null);

  useEffect(() => {
    const request = new AbortController();
    reading.current = request;
    void requestBaixiao<BaixiaoAdminView>(endpoint, { signal: request.signal })
      .then((result) => {
        if (!request.signal.aborted) setData(result);
      })
      .catch((cause: unknown) => {
        if (!request.signal.aborted)
          setError({
            message: cause instanceof Error ? cause.message : '题库读取失败。',
            source: 'read',
          });
      });
    return () => {
      request.abort();
      if (reading.current === request) reading.current = null;
    };
  }, [revision]);

  function refresh() {
    setError(undefined);
    setRevision((value) => value + 1);
  }

  async function importBank({
    questions,
  }: {
    questions: BaixiaoQuestionData[];
  }) {
    setNotice('');
    const total: BaixiaoImportResult = { inserted: 0, skipped: 0 };
    try {
      for (
        let start = 0;
        start < questions.length;
        start += BAIXIAO_IMPORT_BATCH_SIZE
      ) {
        const result = await requestBaixiao<BaixiaoImportResult>(
          `${endpoint}/import`,
          baixiaoPost({
            questions: questions.slice(
              start,
              start + BAIXIAO_IMPORT_BATCH_SIZE,
            ),
          }),
        );
        total.inserted += result.inserted;
        total.skipped += result.skipped;
      }
      return total;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '题库导入失败。';
      if (total.inserted + total.skipped === 0)
        throw new Error(message, { cause });
      throw new Error(
        `导入中断，已导入 ${total.inserted} 题，跳过 ${total.skipped} 题。可重试，已有启用题会自动跳过。${message}`,
        { cause },
      );
    } finally {
      refresh();
    }
  }

  async function changeStatus(ids: string[], status: BaixiaoQuestionStatus) {
    reading.current?.abort();
    setPending(true);
    setNotice('');
    setError(undefined);
    try {
      await requestBaixiao(`${endpoint}/status`, baixiaoPost({ ids, status }));
      refresh();
      setNotice(`已${statusLabels[status]} ${ids.length} 题。`);
      return true;
    } catch (cause) {
      setError({
        message: cause instanceof Error ? cause.message : '题目状态更新失败。',
        source: 'action',
      });
      return false;
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="百晓盛会题库"
        actions={
          <>
            <Button disabled={pending} onClick={refresh}>
              刷新
            </Button>
            <Button
              variant="secondary"

              disabled={!data || pending}
              onClick={() => setDialog('practice')}
            >
              答题试玩
            </Button>
            <Button
              variant="primary"

              disabled={pending}
              onClick={() => setDialog('import')}
            >
              批量导入
            </Button>
          </>
        }
      />
      {error?.source === 'read' ? (
        <ContentState
          kind="error"
          action={<Button onClick={refresh}>刷新题库</Button>}
        >
          {error.message}
        </ContentState>
      ) : error ? (
        <div role="alert">
          <Notice tone="warning">
            {error.message} <Button onClick={refresh}>刷新题库</Button>
          </Notice>
        </div>
      ) : null}
      {notice && (
        <p role="status" className="text-teal text-sm">
          {notice}
        </p>
      )}
      {data ? (
        <>
          <BaixiaoRoundStatus data={data} />
          <BaixiaoBankOverview data={data} />
          <BaixiaoBankList
            revision={revision}
            pending={pending}
            changeStatus={changeStatus}
          />
          <BaixiaoPractice
            open={dialog === 'practice'}
            onClose={() => setDialog(null)}
            loadPaper={() =>
              requestBaixiao<BaixiaoPracticeQuestion[]>(`${endpoint}/practice`)
            }
          />
        </>
      ) : (
        !error && (
          <p role="status" className="text-ink-secondary text-sm">
            正在读取题库…
          </p>
        )
      )}
      <BaixiaoImportDialog
        open={dialog === 'import'}
        onClose={() => setDialog(null)}
        onImport={importBank}
      />
    </div>
  );
}
