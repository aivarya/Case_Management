import React, { createContext, useContext, useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { api } from './api';
import Navbar from './components/Navbar';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import KanbanBoard from './pages/KanbanBoard';
import CalendarView from './pages/CalendarView';
import ListView from './pages/ListView';
import AdminPanel from './pages/AdminPanel';
import InvoicePage from './pages/InvoicePage';
import CompassPage from './pages/CompassPage';
import MyDay from './pages/MyDay';
import TimeReport from './pages/TimeReport';
import ChecksSchedule from './pages/ChecksSchedule';
import EndUsers from './pages/EndUsers';
import PortalPage from './pages/PortalPage';
import PcHealth from './pages/PcHealth';

export const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

function ProtectedRoute({ children, adminOnly = false }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <div className="loading">Loading...</div>;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  // A department login only ever sees the portal.
  if (user.role === 'PORTAL') return <Navigate to="/portal" replace />;
  if (adminOnly && user.role !== 'ADMIN') return <Navigate to="/" replace />;
  return children;
}

function PortalRoute() {
  const { user, loading } = useAuth();
  if (loading) return <div className="loading">Loading...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'PORTAL') return <Navigate to="/" replace />;
  return <PortalPage />;
}

function Layout({ children }) {
  return (
    <>
      <Navbar />
      <main className="main-content">{children}</main>
    </>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.me()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AuthContext.Provider value={{ user, setUser, loading }}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={
            <ProtectedRoute>
              <Layout><Dashboard /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/kanban" element={
            <ProtectedRoute>
              <Layout><KanbanBoard /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/calendar" element={
            <ProtectedRoute>
              <Layout><CalendarView /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/list" element={
            <ProtectedRoute>
              <Layout><ListView /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/admin" element={
            <ProtectedRoute adminOnly>
              <Layout><AdminPanel /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/invoices" element={
            <ProtectedRoute adminOnly>
              <Layout><InvoicePage /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/compass" element={
            <ProtectedRoute adminOnly>
              <Layout><CompassPage /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/myday" element={
            <ProtectedRoute>
              <Layout><MyDay /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/time" element={
            <ProtectedRoute adminOnly>
              <Layout><TimeReport /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/checks" element={
            <ProtectedRoute adminOnly>
              <Layout><ChecksSchedule /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/pchealth" element={
            <ProtectedRoute adminOnly>
              <Layout><PcHealth /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/endusers" element={
            <ProtectedRoute>
              <Layout><EndUsers /></Layout>
            </ProtectedRoute>
          } />
          <Route path="/portal" element={<PortalRoute />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthContext.Provider>
  );
}
