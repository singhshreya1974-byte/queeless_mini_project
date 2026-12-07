import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { UserRole } from '../types';

export const ProtectedRoute: React.FC<{
  allowedRoles: UserRole[];
  children: React.ReactNode;
  fallbackPath?: string;
}> = ({ allowedRoles, children, fallbackPath }) => {
  const { session, loading } = useAuth();

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto p-8 text-center text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  if (!session) {
    return fallbackPath ? <Navigate to={fallbackPath} replace /> : <>{children}</>;
  }

  if (!allowedRoles.includes(session.role)) {
    return (
      <div className="max-w-xl mx-auto my-12 rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
        <h2 className="text-lg font-semibold text-red-900">Access Restricted</h2>
        <p className="mt-2 text-sm text-red-800">
          Your active role ({session.role}) does not have permission for this portal. Sign out first to switch accounts.
        </p>
      </div>
    );
  }

  return <>{children}</>;
};
