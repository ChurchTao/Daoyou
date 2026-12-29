import { lazyRoute } from '@app/lib/router/lazyRoute';
import { adminRoute, workbench } from '@app/routes/admin/_config/nav';
import { Route } from 'react-router';
import { title } from './handles';

export const adminRoutes = (
  <Route
    path="/admin"
    lazy={lazyRoute(() => import('@app/routes/admin/layout'))}
    handle={title('万界司天台')}
  >
    <Route
      index
      lazy={lazyRoute(() => import('@app/routes/admin/route'))}
      handle={title(workbench.title)}
    />
    <Route
      {...adminRoute('feedback')}
      lazy={lazyRoute(() => import('@app/routes/admin/feedback/route'))}
    />
    <Route
      {...adminRoute('accounts')}
      lazy={lazyRoute(() => import('@app/routes/admin/accounts/route'))}
    />
    <Route
      {...adminRoute('captcha')}
      lazy={lazyRoute(() => import('@app/routes/admin/captcha/route'))}
    />
    <Route
      {...adminRoute('world-chat')}
      lazy={lazyRoute(() => import('@app/routes/admin/world-chat/route'))}
    />
    <Route
      {...adminRoute('transfers')}
      lazy={lazyRoute(() => import('@app/routes/admin/transfers/route'))}
    />
    <Route
      {...adminRoute('broadcast/game-mail')}
      lazy={lazyRoute(
        () => import('@app/routes/admin/broadcast/game-mail/route'),
      )}
    />
    <Route
      {...adminRoute('announcement')}
      lazy={lazyRoute(() => import('@app/routes/admin/announcement/route'))}
    />
    <Route
      {...adminRoute('item-library')}
      lazy={lazyRoute(() => import('@app/routes/admin/item-library/route'))}
    />
    <Route
      {...adminRoute('reputation-shop')}
      lazy={lazyRoute(() => import('@app/routes/admin/reputation-shop/route'))}
    />
    <Route
      {...adminRoute('sect-shop')}
      lazy={lazyRoute(() => import('@app/routes/admin/sect-shop/route'))}
    />
    <Route
      {...adminRoute('redeem-codes')}
      lazy={lazyRoute(() => import('@app/routes/admin/redeem-codes/route'))}
    />
    <Route
      {...adminRoute('redeem-codes', { segment: 'new', title: '新建兑换码' })}
      lazy={lazyRoute(() => import('@app/routes/admin/redeem-codes/new/route'))}
    />
    <Route
      {...adminRoute('sponsorship')}
      lazy={lazyRoute(() => import('@app/routes/admin/sponsorship/route'))}
    />
    <Route
      {...adminRoute('growth')}
      lazy={lazyRoute(() => import('@app/routes/admin/growth/route'))}
    />
    <Route
      {...adminRoute('ai-usage')}
      lazy={lazyRoute(() => import('@app/routes/admin/ai-usage/route'))}
    />
    <Route
      {...adminRoute('online-users')}
      lazy={lazyRoute(() => import('@app/routes/admin/online-users/route'))}
    />
    <Route
      {...adminRoute('enemy-simulator')}
      lazy={lazyRoute(() => import('@app/routes/admin/enemy-simulator/route'))}
    />
    <Route
      {...adminRoute('tower-enemy-sets')}
      lazy={lazyRoute(() => import('@app/routes/admin/tower-enemy-sets/route'))}
    />
    <Route
      {...adminRoute('alchemy-contest')}
      lazy={lazyRoute(() => import('@app/routes/admin/alchemy-contest/route'))}
    />
    <Route
      {...adminRoute('baixiao-meet')}
      lazy={lazyRoute(() => import('@app/routes/admin/baixiao-meet/route'))}
    />
    <Route
      {...adminRoute('dungeon-scenarios')}
      lazy={lazyRoute(
        () => import('@app/routes/admin/dungeon-scenarios/route'),
      )}
    />
    <Route
      {...adminRoute('community-group')}
      lazy={lazyRoute(() => import('@app/routes/admin/community-qrcode/route'))}
    />
  </Route>
);
