import { ItemExchangeShopAdminPage } from '../_components/ItemExchangeShopAdminPage';

export default function AdminReputationShopPage() {
  return (
    <ItemExchangeShopAdminPage
      endpoint="/api/admin/reputation-shop"
      title="声望商店管理"
      priceLabel="声望价格"
      currencyLabel="声望"
      successText="声望商店商品已保存"
    />
  );
}
