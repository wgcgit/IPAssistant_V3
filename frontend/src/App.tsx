import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'

import { AuthProvider } from './auth/AuthContext'
import { RequireAuth } from './auth/RequireAuth'
import CompetitorDetailPage from './pages/CompetitorDetailPage'
import CompetitorListPage from './pages/CompetitorListPage'
import HistoryDetailPage from './pages/HistoryDetailPage'
import HistoryListPage from './pages/HistoryListPage'
import Login from './pages/Login'
import ProfilePage from './pages/Profile'
import PromptCardPage from './pages/PromptCardPage'
import ReviewPage from './pages/ReviewPage'
import RunHistoryPage from './pages/RunHistoryPage'
import RunPage from './pages/RunPage'
import BackupDetailPage from './pages/BackupDetailPage'
import BackupListPage from './pages/BackupListPage'
import ScriptInputPage from './pages/ScriptInputPage'
import ScriptReviewPage from './pages/ScriptReviewPage'
import ScriptRunPage from './pages/ScriptRunPage'
import SettingsPage from './pages/SettingsPage'
import SnapshotPage from './pages/SnapshotPage'
import TopicDetailPage from './pages/TopicDetailPage'
import TopicInputPage from './pages/TopicInputPage'
import TopicLibraryPage from './pages/TopicLibraryPage'
import TypesPage from './pages/TypesPage'
import WorkbenchPage from './pages/WorkbenchPage'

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
      {/* M3 选题工作台 */}
      <Route
        path="/workbench/topic"
        element={
          <RequireAuth>
            <TopicInputPage />
          </RequireAuth>
        }
      />
      <Route
        path="/workbench/topic/run/:id"
        element={
          <RequireAuth>
            <RunPage />
          </RequireAuth>
        }
      />
      <Route
        path="/workbench/topic/review/:id"
        element={
          <RequireAuth>
            <ReviewPage />
          </RequireAuth>
        }
      />
      <Route
        path="/topics"
        element={
          <RequireAuth>
            <TopicLibraryPage />
          </RequireAuth>
        }
      />
      <Route
        path="/topics/:id"
        element={
          <RequireAuth>
            <TopicDetailPage />
          </RequireAuth>
        }
      />
      {/* M4 写稿工作台 */}
      <Route
        path="/workbench/script"
        element={
          <RequireAuth>
            <ScriptInputPage />
          </RequireAuth>
        }
      />
      <Route
        path="/workbench/script/run/:id"
        element={
          <RequireAuth>
            <ScriptRunPage />
          </RequireAuth>
        }
      />
      <Route
        path="/workbench/script/review/:id"
        element={
          <RequireAuth>
            <ScriptReviewPage />
          </RequireAuth>
        }
      />
      {/* M5 备选库与发布回流 */}
      <Route
        path="/backup"
        element={
          <RequireAuth>
            <BackupListPage />
          </RequireAuth>
        }
      />
      <Route
        path="/backup/:id"
        element={
          <RequireAuth>
            <BackupDetailPage />
          </RequireAuth>
        }
      />
      <Route
        path="/snapshots/:id"
        element={
          <RequireAuth>
            <SnapshotPage />
          </RequireAuth>
        }
      />
      <Route
        path="/articles/:id/card"
        element={
          <RequireAuth>
            <PromptCardPage />
          </RequireAuth>
        }
      />
      <Route
        path="/runs"
        element={
          <RequireAuth>
            <RunHistoryPage />
          </RequireAuth>
        }
      />
      {/* M6 工作台首页 + 设置（/ 重定向，保证侧栏高亮落在「工作台」） */}
      <Route path="/" element={<Navigate to="/workbench" replace />} />
      <Route
        path="/workbench"
        element={
          <RequireAuth>
            <WorkbenchPage />
          </RequireAuth>
        }
      />
      <Route
        path="/settings"
        element={
          <RequireAuth>
            <SettingsPage />
          </RequireAuth>
        }
      />
      {/* 未开放路径回工作台首页 */}
      <Route path="*" element={<Navigate to="/workbench" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      {/* 子路径部署：basename 让路由与资源都挂在 /v3 下（本地不给 = 不变） */}
      <BrowserRouter basename={import.meta.env.VITE_BASE_PATH || undefined}>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  )
}
