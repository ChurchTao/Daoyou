import { ItemExchangeShopAdminPage } from '../_components/ItemExchangeShopAdminPage';

export default function AdminSectShopPage() {
  return (
    <ItemExchangeShopAdminPage
      endpoint="/api/admin/sect-shop"
      title="宗门宝库管理"
      priceLabel="贡献价格"
      currencyLabel="宗门贡献"
      successText="宗门宝库商品已保存"
    />
  );
}
