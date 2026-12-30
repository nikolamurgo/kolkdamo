import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { I18nextProvider } from 'react-i18next'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { AuthProvider } from './auth/AuthProvider'
import { initI18n } from './i18n'
import { watchKeyboard } from './lib/keyboard'
import { setNavDirection } from './navigation'
import { routes } from './routes'
import './styles.css'

const i18n = initI18n()
const router = createBrowserRouter(routes)

// The system back (a browser button or gesture) slides back, like the app's own Nazaj.
window.addEventListener('popstate', () => setNavDirection('back'))

watchKeyboard()

const root = document.getElementById('root')
if (!root) throw new Error('Missing #root element')

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </I18nextProvider>
  </StrictMode>,
)
