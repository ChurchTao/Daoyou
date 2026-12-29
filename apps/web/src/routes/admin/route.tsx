import { ButtonLink } from '@app/components/design-system/button';
import Link from '@app/components/router/AppLink';
import { GameIcon } from '@app/components/ui/GameIcon';
import { AdminPageHeader } from './_components/AdminPage';
import { adminGroups, workbench } from './_config/nav';

export default function AdminOverviewPage() {
  return (
    <div className="space-y-6">
      <AdminPageHeader title={workbench.title} />
      <section className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h3 className="font-semibold">常用操作</h3>
        <ButtonLink href="/admin/feedback">处理反馈</ButtonLink>
        <ButtonLink href="/admin/accounts">查询账号</ButtonLink>
        <ButtonLink href="/admin/broadcast/game-mail">发送系统邮件</ButtonLink>
        <ButtonLink href="/admin/redeem-codes/new">新建兑换码</ButtonLink>
      </section>
      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
        {adminGroups.map((group) => (
          <section key={group.title} className="border-ink/15 border-t pt-4">
            <h3 className="mb-2 flex items-center gap-2 font-semibold">
              <GameIcon value={group.icon} monochrome />
              {group.title}
            </h3>
            {group.items.map((item) => (
              <Link
                key={item.path}
                href={`/admin/${item.path}`}
                className="text-ink-secondary hover:text-crimson flex min-h-10 items-center justify-between text-sm no-underline"
              >
                {item.title}
                <span aria-hidden>›</span>
              </Link>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
