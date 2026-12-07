import React from 'react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { PreferencesProvider } from './context/PreferencesContext';
import { Navbar } from './components/Navbar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LandingPage } from './pages/LandingPage';
import { PatientPage } from './pages/PatientPage';
import { DoctorPage } from './pages/DoctorPage';
import { AdminPage } from './pages/AdminPage';
import { DemoSplitPage } from './pages/DemoSplitPage';

export function App() {
  return (
    <PreferencesProvider>
      <AuthProvider>
        <BrowserRouter>
          <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
            <Navbar />
            <main className="flex-1">
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route
                  path="/patient"
                  element={
                    <ProtectedRoute allowedRoles={['PATIENT']}>
                      <PatientPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/doctor"
                  element={
                    <ProtectedRoute allowedRoles={['DOCTOR']}>
                      <DoctorPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin"
                  element={
                    <ProtectedRoute allowedRoles={['HOSPITAL_ADMIN', 'SUPER_ADMIN']}>
                      <AdminPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/demo" element={<DemoSplitPage />} />
              </Routes>
            </main>
            <footer className="border-t border-slate-200 bg-white py-4 px-6 text-center text-xs text-slate-500">
              QueueLess Pre-Visit AI Clinic · Built for Indian Hospitals · AI assists intake only; physicians decide all care.
            </footer>
            <OfflineIndicator />
          </div>
        </BrowserRouter>
      </AuthProvider>
    </PreferencesProvider>
  );
}

export default App;
