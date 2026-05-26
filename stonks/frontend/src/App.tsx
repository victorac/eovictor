import { Navigate, Routes, Route } from "react-router-dom";
import { useAuth } from "./hooks/useAuth";
import { ViewProvider } from "./contexts/ViewProvider";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Settings from "./pages/Settings";
import OperationDetail from "./pages/OperationDetail";
import OperationsFileDetail from "./pages/OperationsFileDetail";
import NoteDetail from "./pages/NoteDetail";
import AssetDetail from "./pages/AssetDetail";

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <ViewProvider>
      <div className="min-h-screen bg-slate-950 text-slate-100">
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<Dashboard />} />
          <Route path="/operations/:id" element={<ProtectedRoute><OperationDetail /></ProtectedRoute>} />
          <Route path="/operations-files/:id" element={<ProtectedRoute><OperationsFileDetail /></ProtectedRoute>} />
          <Route path="/notes/:id" element={<ProtectedRoute><NoteDetail /></ProtectedRoute>} />
          <Route path="/assets/:ticker" element={<AssetDetail />} />
          <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
        </Routes>
      </div>
    </ViewProvider>
  );
}
