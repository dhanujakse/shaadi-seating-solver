import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './components/AppShell';
import ProtectedRoute from './components/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import CelebrationsPage from './pages/CelebrationsPage';
import EventsPage from './pages/EventsPage';
import FinalPlanPage from './pages/FinalPlanPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import GoogleCallbackPage from './pages/GoogleCallbackPage';
import GuestsPage from './pages/GuestsPage';
import HomePage from './pages/HomePage';
import OptimizationStudioPage from './pages/OptimizationStudioPage';
import OverviewPage from './pages/OverviewPage';
import ParkingPage from './pages/ParkingPage';
import RegisterPage from './pages/RegisterPage';
import RsvpHubPage from './pages/RsvpHubPage';
import RsvpPublicPage from './pages/RsvpPublicPage';
import SettingsPage from './pages/SettingsPage';
import SignInPage from './pages/SignInPage';
import VenueDesignerPage from './pages/VenueDesignerPage';
import VenuesPage from './pages/VenuesPage';
import VerifyEmailPage from './pages/VerifyEmailPage';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/signin" element={<SignInPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/auth/google/callback" element={<GoogleCallbackPage />} />
          <Route path="/rsvp/:token" element={<RsvpPublicPage />} />

          <Route
            path="/app"
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
          <Route index element={<CelebrationsPage />} />
          <Route path="weddings/:weddingId/overview" element={<OverviewPage />} />
          <Route path="weddings/:weddingId/events" element={<EventsPage />} />
          <Route path="weddings/:weddingId/guests" element={<GuestsPage />} />
          <Route path="weddings/:weddingId/venues" element={<VenuesPage />} />
          <Route path="weddings/:weddingId/rsvp" element={<RsvpHubPage />} />
          <Route path="weddings/:weddingId/settings" element={<SettingsPage />} />
          <Route path="weddings/:weddingId/events/:eventId/designer" element={<VenueDesignerPage />} />
          <Route path="weddings/:weddingId/events/:eventId/parking" element={<ParkingPage />} />
          <Route
            path="weddings/:weddingId/events/:eventId/optimization"
            element={<OptimizationStudioPage />}
          />
          <Route path="weddings/:weddingId/events/:eventId/plan" element={<FinalPlanPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
    </AuthProvider>
  );
}
