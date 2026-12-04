import type { RouteObject } from 'react-router'
import { GuestOnly, RequireAuth } from './auth/guards'
import { AppShell } from './components/AppShell'
import { Screens } from './components/Screens'
import { LiveProvider } from './live/LiveProvider'
import { ListPage } from './pages/ListPage'
import { ListsPage } from './pages/ListsPage'
import { LoginPage } from './pages/LoginPage'
import { EditExpensePage, ManualExpensePage } from './pages/ManualExpensePage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ReceiptDetailPage } from './pages/ReceiptDetailPage'
import { ReceiptsPage } from './pages/ReceiptsPage'
import { SettingsPage } from './pages/SettingsPage'
import { StatsPage } from './pages/StatsPage'

export const routes: RouteObject[] = [
  {
    // Every screen change slides (or cross-fades) as one.
    // The live connection for the lists stays open while moving between Seznami and a list.
    element: (
      <LiveProvider>
        <Screens />
      </LiveProvider>
    ),
    children: [
      {
        path: '/login',
        element: (
          <GuestOnly>
            <LoginPage />
          </GuestOnly>
        ),
      },
      {
        // Full-screen forms: no tab bar.
        path: '/receipts/new/manual',
        element: (
          <RequireAuth>
            <ManualExpensePage />
          </RequireAuth>
        ),
      },
      {
        path: '/receipts/:id',
        element: (
          <RequireAuth>
            <ReceiptDetailPage />
          </RequireAuth>
        ),
      },
      {
        path: '/receipts/:id/edit',
        element: (
          <RequireAuth>
            <EditExpensePage />
          </RequireAuth>
        ),
      },
      {
        path: '/lists/:id',
        element: (
          <RequireAuth>
            <ListPage />
          </RequireAuth>
        ),
      },
      {
        element: (
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        ),
        children: [
          { path: '/', element: <ReceiptsPage /> },
          { path: '/lists', element: <ListsPage /> },
          { path: '/stats', element: <StatsPage /> },
          { path: '/settings', element: <SettingsPage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
]
