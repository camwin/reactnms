import { lazy, Suspense, useEffect } from 'react';
import { Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import { fetchBranding } from './lib/api';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Devices = lazy(() => import('./pages/Devices'));
const Topology = lazy(() => import('./pages/Topology'));
const Discovery = lazy(() => import('./pages/Discovery'));
const Alerts = lazy(() => import('./pages/Alerts'));
const AlertHistory = lazy(() => import('./pages/AlertHistory'));
const Events = lazy(() => import('./pages/Events'));
const NetworkSearch = lazy(() => import('./pages/NetworkSearch'));
const SyslogPage = lazy(() => import('./pages/Syslog'));
const Login = lazy(() => import('./pages/Login'));
const DeviceDetail = lazy(() => import('./pages/DeviceDetail'));
const DeviceSettings = lazy(() => import('./pages/DeviceSettings'));
const Settings = lazy(() => import('./pages/Settings'));
const InterfaceGraph = lazy(() => import('./pages/InterfaceGraph'));

function ApplyBranding() {
  useEffect(() => {
    let cancel = false;
    fetchBranding()
      .then((brand) => {
        if (cancel) return;
        const href = brand.favicon || '/favicon.svg';
        let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
        if (!link) {
          link = document.createElement('link');
          link.rel = 'icon';
          document.head.appendChild(link);
        }
        link.href = href;
        const name = brand.networkName || 'Network';
        document.title = name && name !== 'Network' ? `ReactNMS · ${name}` : 'ReactNMS';
      })
      .catch(() => undefined);
    return () => {
      cancel = true;
    };
  }, []);
  return null;
}

function Loading() {
  return <div className="px-4 py-10 text-sm text-muted">Loading…</div>;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ApplyBranding />
      <Routes>
        <Route path="/login" element={<Suspense fallback={<Loading />}><Login /></Suspense>} />
        <Route element={<Layout />}>
          <Route path="/" element={<Suspense fallback={<Loading />}><Dashboard /></Suspense>} />
          <Route path="/devices" element={<Suspense fallback={<Loading />}><Devices /></Suspense>} />
          <Route path="/topology" element={<Suspense fallback={<Loading />}><Topology /></Suspense>} />
          <Route path="/discovery" element={<Suspense fallback={<Loading />}><Discovery /></Suspense>} />
          <Route path="/alerts" element={<Suspense fallback={<Loading />}><Alerts /></Suspense>} />
          <Route path="/alerts/history" element={<Suspense fallback={<Loading />}><AlertHistory /></Suspense>} />
          <Route path="/events" element={<Suspense fallback={<Loading />}><Events /></Suspense>} />
          <Route path="/search" element={<Suspense fallback={<Loading />}><NetworkSearch /></Suspense>} />
          <Route path="/syslog" element={<Suspense fallback={<Loading />}><SyslogPage /></Suspense>} />
          <Route path="/devices/:ip" element={<Suspense fallback={<Loading />}><DeviceDetail /></Suspense>} />
          <Route path="/devices/:ip/interfaces/:index" element={<Suspense fallback={<Loading />}><InterfaceGraph /></Suspense>} />
          <Route path="/devices/:ip/settings" element={<Suspense fallback={<Loading />}><DeviceSettings /></Suspense>} />
          <Route path="/settings" element={<Suspense fallback={<Loading />}><Settings /></Suspense>} />
        </Route>
      </Routes>
    </ErrorBoundary>
  );
}
