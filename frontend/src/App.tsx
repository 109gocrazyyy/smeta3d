import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/layout/AppShell';
import { ProtectedRoute } from './components/layout/ProtectedRoute';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AuthPage } from './pages/AuthPage';
import { CalculatorPage } from './pages/CalculatorPage';
import { LandingPage } from './pages/LandingPage';
import { OrdersPage } from './pages/OrdersPage';
import { PresetsPage } from './pages/PresetsPage';
import { PublicQuotePage } from './pages/PublicQuotePage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/q/:slug" element={<PublicQuotePage />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route path="/calculator" element={<CalculatorPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/presets" element={<PresetsPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
