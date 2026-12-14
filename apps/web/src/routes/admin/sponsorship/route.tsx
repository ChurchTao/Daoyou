import { Tabs, TabStrip } from '@app/components/design-system/tabs';
import { AdminPageHeader } from '@app/routes/admin/_components/AdminPage';
import { useState } from 'react';
import { ManualPanel } from './ManualPanel';
import { OrdersPanel } from './OrdersPanel';
import { PlansPanel } from './PlansPanel';

const TABS = [
  ['orders', '订单'],
  ['plans', '方案'],
  ['manual', '人工处理'],
] as const;

type Tab = (typeof TABS)[number][0];

export default function SponsorshipAdminPage() {
  const [tab, setTab] = useState<Tab>('orders');
  const [notice, setNotice] = useState('');

  return (
    <div className="space-y-5">
      <AdminPageHeader
        title="功德簿管理"
        description="处理爱发电订单，并分别维护功德档位、订阅物资和历史补记。"
      />
      <Tabs.Root
        value={tab}
        onValueChange={(value: Tab) => {
          setNotice('');
          setTab(value);
        }}
      >
        <TabStrip
          label="功德簿管理"
          options={TABS.map(([value, label]) => ({ value, label }))}
          className="mb-4"
        />
        {notice && (
          <p className="border-ink/10 text-sm" role="status">
            {notice}
          </p>
        )}
        <Tabs.Panel value="orders">
          <OrdersPanel onNotice={setNotice} />
        </Tabs.Panel>
        <Tabs.Panel value="plans">
          <PlansPanel onNotice={setNotice} />
        </Tabs.Panel>
        <Tabs.Panel value="manual">
          <ManualPanel onNotice={setNotice} />
        </Tabs.Panel>
      </Tabs.Root>
    </div>
  );
}
