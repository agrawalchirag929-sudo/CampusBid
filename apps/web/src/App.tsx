import { lazy, Suspense } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { ProtectedRoute } from './components/ProtectedRoute';
import { SiteLayout } from './components/SiteLayout';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { VerifyEmailPage } from './pages/VerifyEmailPage';

const AuctionDetailPage = lazy(() =>
  import('./pages/AuctionDetailPage').then((m) => ({
    default: m.AuctionDetailPage,
  })),
);
const CreateAuctionPage = lazy(() =>
  import('./pages/CreateAuctionPage').then((m) => ({
    default: m.CreateAuctionPage,
  })),
);
const MePage = lazy(() =>
  import('./pages/MePage').then((m) => ({ default: m.MePage })),
);
const AuctionBrowsePage = lazy(() =>
  import('./pages/AuctionBrowsePage').then((m) => ({
    default: m.AuctionBrowsePage,
  })),
);
const router = createBrowserRouter([
  {
    path: '/',
    element: <SiteLayout />,
    children: [
      { index: true, element: <HomePage /> },
      {
        path: 'auctions',
        element: (
          <ProtectedRoute>
            <Suspense fallback={<p role="status">Loading…</p>}>
              <AuctionBrowsePage />
            </Suspense>
          </ProtectedRoute>
        ),
      },
      {
        path: 'auctions/new',
        element: (
          <ProtectedRoute requiredRole="SELLER">
            <Suspense fallback={<p role="status">Loading…</p>}>
              <CreateAuctionPage />
            </Suspense>
          </ProtectedRoute>
        ),
      },
      {
        path: 'auctions/:id',
        element: (
          <ProtectedRoute>
            <Suspense fallback={<p role="status">Loading…</p>}>
              <AuctionDetailPage />
            </Suspense>
          </ProtectedRoute>
        ),
      },
      { path: 'signup', element: <SignupPage /> },
      { path: 'login', element: <LoginPage /> },
      { path: 'verify-email', element: <VerifyEmailPage /> },
      {
        path: 'me',
        element: (
          <ProtectedRoute>
            <Suspense fallback={<p role="status">Loading…</p>}>
              <MePage />
            </Suspense>
          </ProtectedRoute>
        ),
      },
      {
        path: '*',
        element: (
          <section className="campus-card mx-auto max-w-xl rounded-3xl p-8 text-center">
            <h1 className="font-display text-4xl font-bold">
              That path wandered off
            </h1>
            <p className="mt-3 opacity-75">
              The campus map does not have that stop.
            </p>
          </section>
        ),
      },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
