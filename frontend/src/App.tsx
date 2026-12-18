import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useOutletContext } from 'react-router-dom';
import { getSession } from './api';
import { Button, Loading, TalkProvider } from './components/ui';

// Each screen is downloaded when it is first opened, so a guest's phone only loads the reply form
const AppShell = lazy(() => import('./components/AppShell'));
const Landing = lazy(() => import('./pages/Landing'));
const Login = lazy(() => import('./pages/Login'));
const Weddings = lazy(() => import('./pages/Weddings'));
const WeddingHome = lazy(() => import('./pages/WeddingHome'));
const Events = lazy(() => import('./pages/Events'));
const Invitation = lazy(() => import('./pages/Invitation'));
const Guests = lazy(() => import('./pages/Guests'));
const Seating = lazy(() => import('./pages/Seating'));
const Plan = lazy(() => import('./pages/Plan'));
const Parking = lazy(() => import('./pages/Parking'));
const Settings = lazy(() => import('./pages/Settings'));
const Reply = lazy(() => import('./pages/Reply'));
const PersonalReply = lazy(() => import('./pages/PersonalReply'));

/** Only chooses which screens to show. The server checks every request on its own. */
function SignedIn({ only }: { only?: 'organizer' }) {
  const session = getSession();
  if (!session) return <Navigate to="/login" replace />;
  if (only && session.user.role !== only) return <Navigate to={`/app/weddings/${session.user.weddingId}`} replace />;
  return <Outlet />;
}

class ErrorScreen extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="mx-auto max-w-md px-6 py-24 text-center">
        <h1 className="text-3xl font-semibold">Something went wrong on this page</h1>
        <p className="mt-2 mb-6">Your saved work is safe. Please load the page again.</p>
        <Button onClick={() => window.location.reload()}>Load again</Button>
      </div>
    );
  }
}

export default function App() {
  return (
    <ErrorScreen>
      <TalkProvider>
        <BrowserRouter>
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<Login />} />
              <Route path="/invite/:token" element={<Reply key="new" />} />
              <Route path="/reply/:token" element={<Reply key="change" change />} />
              <Route path="/rsvp/:token" element={<PersonalReply />} />
              <Route element={<SignedIn only="organizer" />}>
                <Route path="/app" element={<Weddings />} />
              </Route>
              <Route element={<SignedIn />}>
                <Route path="/app/weddings/:weddingId" element={<AppShell />}>
                  <Route index element={<WeddingHome />} />
                  <Route path="invitation" element={<Invitation />} />
                  <Route path="events/:eventId/parking" element={<Parking />} />
                  <Route path="events/:eventId/plan" element={<Plan />} />
                  <Route element={<OrganizerPages />}>
                    <Route path="events" element={<Events />} />
                    <Route path="guests" element={<Guests />} />
                    <Route path="events/:eventId/seating" element={<Seating />} />
                    <Route path="settings" element={<Settings />} />
                  </Route>
                </Route>
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </TalkProvider>
    </ErrorScreen>
  );
}

function OrganizerPages() {
  const context = useOutletContext(); // passes the wedding on to the page inside
  const session = getSession();
  return session?.user.role === 'organizer' ? <Outlet context={context} /> : <Navigate to={`/app/weddings/${session?.user.weddingId}`} replace />;
}
