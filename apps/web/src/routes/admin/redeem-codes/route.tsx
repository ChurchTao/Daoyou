import { ButtonLink } from '@app/components/design-system/button';

import { AdminPageHeader } from '../_components/AdminPage';
import { RedeemCodesTable } from './_components/RedeemCodesTable';
export default function RedeemCodesPage() {
  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="兑换码管理"
        description="查看领取进度、奖励与有效期，管理兑换码的启用状态。"
        actions={
          <ButtonLink href="/admin/redeem-codes/new" variant="primary">
            新建兑换码
          </ButtonLink>
        }
      />
      <RedeemCodesTable />
    </div>
  );
}
