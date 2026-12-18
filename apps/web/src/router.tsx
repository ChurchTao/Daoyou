import App, { RootRouteErrorBoundary } from '@app/App';
import { AppBootScreen } from '@app/components/feature/app-boot/AppBootScreen';
import { startAnalytics, trackPage } from '@app/lib/analytics';
import { lazyRoute } from '@app/lib/router/lazyRoute';
import {
  createBrowserRouter,
  createRoutesFromElements,
  Route,
} from 'react-router';
import { adminRoutes } from './route-definitions/admin';
import { authRoutes } from './route-definitions/auth';
import { gameRoutes } from './route-definitions/game';
import { title } from './route-definitions/handles';

startAnalytics();

export const router = createBrowserRouter(
  createRoutesFromElements(
    <Route
      element={<App />}
      errorElement={<RootRouteErrorBoundary />}
      HydrateFallback={AppBootScreen}
    >
      <Route index lazy={lazyRoute(() => import('@app/routes/index/route'))} />
      <Route
        path="/combat-replay/:shareCode"
        lazy={lazyRoute(() => import('@app/routes/combat-replay/route'))}
        handle={title('公开战谱')}
      />
      {authRoutes}
      <Route
        path="/transfer"
        lazy={lazyRoute(() => import('@app/routes/transfer/route'))}
        handle={title('跨服转移')}
      />
      {gameRoutes}

      {adminRoutes}

      <Route
        path="*"
        lazy={lazyRoute(() => import('@app/routes/not-found'))}
        handle={title('缘分未至')}
      />
    </Route>,
  ),
);

// Only static route definitions, never parameter values, search strings or hashes.
router.subscribe(({ initialized, matches, navigation, errors }) => {
  if (!initialized || navigation.state !== 'idle' || errors) return;
  const pattern = matches
    .map(({ route }) => route.path)
    .filter(Boolean)
    .join('/');
  trackPage(('/' + pattern).replace(/\/+/g, '/'));
});
