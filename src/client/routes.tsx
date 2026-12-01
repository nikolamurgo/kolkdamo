import type { RouteObject } from 'react-router'
import { GuestOnly, RequireAuth } from './auth/guards'
import { AppShell } from './components/AppShell'
import { ListsPage } from './pages/ListsPage'
import { LoginPage } from './pages/LoginPage'
import { ManualExpensePage } from './pages/ManualExpensePage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ReceiptsPage } from './pages/ReceiptsPage'
import { SettingsPage } from './pages/SettingsPage'
import { StatsPage } from './pages/StatsPage'

export const routes: RouteObject[] = [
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
]
