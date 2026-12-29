import { AdminPageHeader } from '../_components/AdminPage';
import { FeedbackTable } from './_components/FeedbackTable';

export default function FeedbackPage() {
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="用户反馈"
        description="查看玩家提交的问题与建议，跟进处理进度。"
      />
      <FeedbackTable />
    </div>
  );
}
