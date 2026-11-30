import type { RouteObject } from 'react-router'
import { AppShell } from './components/AppShell'
import { ListsPage } from './pages/ListsPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ReceiptsPage } from './pages/ReceiptsPage'
import { SettingsPage } from './pages/SettingsPage'
import { StatsPage } from './pages/StatsPage'

export const routes: RouteObject[] = [
  {
    element: <AppShell />,
    children: [
      { path: '/', element: <ReceiptsPage /> },
      { path: '/lists', element: <ListsPage /> },
      { path: '/stats', element: <StatsPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
