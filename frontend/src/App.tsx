import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { AuthProvider } from './auth/AuthContext'
import { RequireAuth } from './auth/RequireAuth'
import CompetitorDetailPage from './pages/CompetitorDetailPage'
import CompetitorListPage from './pages/CompetitorListPage'
import HistoryDetailPage from './pages/HistoryDetailPage'
import HistoryListPage from './pages/HistoryListPage'
import Login from './pages/Login'
import ProfilePage from './pages/Profile'
import TypesPage from './pages/TypesPage'

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        path="/types"
        element={
          <RequireAuth>
            <TypesPage />
          </RequireAuth>
        }
      />
      <Route
        path="/history"
        element={
          <RequireAuth>
            <HistoryListPage />
          </RequireAuth>
        }
      />
      <Route
        path="/history/:id"
        element={
          <RequireAuth>
            <HistoryDetailPage />
          </RequireAuth>
        }
      />
      <Route
        path="/competitor"
        element={
          <RequireAuth>
            <CompetitorListPage />
          </RequireAuth>
        }
      />
      <Route
        path="/competitor/:id"
        element={
          <RequireAuth>
            <CompetitorDetailPage />
          </RequireAuth>
        }
      />
      <Route
        path="/profile"
        element={
          <RequireAuth>
            <ProfilePage />
          </RequireAuth>
        }
      />
      {/* 未开放路径回到档案页 */}
      <Route path="*" element={<Navigate to="/profile" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  )
}
