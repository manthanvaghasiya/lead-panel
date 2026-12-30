import React, { useState, useEffect, useContext, lazy, Suspense, useRef } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useLocation, useNavigationType, Navigate, useNavigate } from 'react-router-dom';
import { hasSavedScrollPosition, saveAppResumeRoute, getRecentResumeRoute } from './hooks/useScrollRestore';
import { LayoutDashboard, List, Calendar, FileDown, PieChart, LogOut, Settings as SettingsIcon, Images, LayoutGrid, Zap, Building2, MessageSquare, Upload, Sliders, ChevronLeft, ChevronRight } from 'lucide-react';
import { FaLinkedin, FaGoogle } from 'react-icons/fa';
import OfflineBadge from './components/PWA/OfflineBadge';
import ReminderAlarmManager, { ReminderBellControl } from './components/ReminderAlarmManager';
import RemoteCallManager, { CallDeviceSwitcher } from './components/RemoteCallBridge';
import { AuthProvider, AuthContext } from './context/AuthContext';
import PrivateRoute from './components/PrivateRoute';
import Login from './pages/Login';
import ErrorBoundary from './components/ErrorBoundary';

// Route-level code splitting so heavy pages (Recharts, PDF, XLSX) load only when needed
const LeadsList = lazy(() => import('./pages/LeadsList'));
const Pipeline = lazy(() => import('./pages/Pipeline'));
const LeadDetail = lazy(() => import('./pages/LeadDetail'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const FollowUps = lazy(() => import('./pages/FollowUps'));
const Analytics = lazy(() => import('./pages/Analytics'));
const ImportExport = lazy(() => import('./pages/ImportExport'));
const Settings = lazy(() => import('./pages/Settings'));
const LinkedIn = lazy(() => import('./pages/LinkedIn'));
const GoogleLeads = lazy(() => import('./pages/GoogleLeads'));
const GoogleFinder = lazy(() => import('./pages/GoogleFinder'));
const GoogleOutreach = lazy(() => import('./pages/GoogleOutreach'));
const GoogleImport = lazy(() => import('./pages/GoogleImport'));
const GoogleStudio = lazy(() => import('./pages/GoogleStudio'));

const PageLoader = () => (
  <div className="flex items-center justify-center min-h-[50vh]">
    <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
  </div>
);

function Layout({ children }) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('webiox_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [hoveredNav, setHoveredNav] = useState(null);
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const { user, logout } = useContext(AuthContext);
  const coldBootCheckedRef = useRef(false);

  // Resume exact screen if Android/mobile browser restarted the backgrounded app right after a phone call
  useEffect(() => {
    if (coldBootCheckedRef.current) return;
    coldBootCheckedRef.current = true;
    try {
      const wasAliveInTab = sessionStorage.getItem('webiox_tab_alive') === '1';
      sessionStorage.setItem('webiox_tab_alive', '1');
      if (!wasAliveInTab && location.pathname === '/') {
        const resumeRoute = getRecentResumeRoute();
        if (resumeRoute && resumeRoute !== '/' && resumeRoute !== '/login') {
          navigate(resumeRoute, { replace: true });
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [location.pathname, navigate]);

  const toggleSidebarCollapsed = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('webiox_sidebar_collapsed', String(next));
      } catch {
        // ignore storage errors
      }
      if (!next) setHoveredNav(null);
      return next;
    });
  };

  // Close mobile menu and floating hover tooltip when route changes
  useEffect(() => {
    setIsMobileMenuOpen(false);
    setHoveredNav(null);
    saveAppResumeRoute(`${location.pathname}${location.search}`);

    // Only reset main scroll when navigating forward to a new route without a saved Back position
    const mainContent = document.getElementById('main-scroll-container');
    if (mainContent) {
      const hasSavedMainScroll = hasSavedScrollPosition('main-scroll-container', location.pathname);
      if (navigationType !== 'POP' || !hasSavedMainScroll) {
        mainContent.scrollTop = 0;
      }
    }
  }, [location.pathname, location.search, navigationType]);

  const isLinkedInUser = user?.role === 'linkedin';
  const isGoogleUser = user?.role === 'google';
  const isAdmin = user?.role === 'admin';
  const canAccessNetwork = isLinkedInUser || isAdmin;
  const canAccessGoogle = isGoogleUser || isAdmin;

  const navItems = isLinkedInUser
    ? [
        { path: '/linkedin', label: 'Network', icon: FaLinkedin, isNetwork: true, badge: 'LinkedIn' }
      ]
    : isGoogleUser
    ? [
        { path: '/google-finder', label: 'Lead Finder', icon: Zap, isGoogle: true, badge: 'Live' },
        { path: '/google-leads', label: 'Prospects', icon: Building2, isGoogle: true, badge: 'CRM' },
        { path: '/google-outreach', label: 'Outreach', icon: MessageSquare, isGoogle: true, badge: 'Pitch' },
        { path: '/google-import', label: 'CSV Ingestion', icon: Upload, isGoogle: true, badge: 'Import' },
        { path: '/google-studio', label: 'Scraper CLI', icon: Sliders, isGoogle: true, badge: 'Fast' },
      ]
    : [
        { path: '/', label: 'Dashboard', icon: LayoutDashboard },
        ...(isAdmin ? [
          { path: '/linkedin', label: 'Network', icon: FaLinkedin, isNetwork: true, badge: 'LinkedIn' },
          { path: '/google-finder', label: 'Google Finder', icon: Zap, isGoogle: true, badge: 'Live' },
          { path: '/google-leads', label: 'Google Leads', icon: Building2, isGoogle: true, badge: 'Maps' },
          { path: '/google-outreach', label: 'Outreach', icon: MessageSquare, isGoogle: true, badge: 'B2B' },
        ] : []),
        { path: '/leads', label: 'Leads', icon: List, badge: 'Sales' },
        { path: '/pipeline', label: 'Pipeline', icon: LayoutGrid },
        { path: '/follow-ups', label: 'Follow-ups', icon: Calendar },
        { path: '/analytics', label: 'Analytics', icon: PieChart },
        { path: '/import-export', label: 'Import / Export', icon: FileDown },
        { path: '/settings', label: 'Settings', icon: SettingsIcon },
      ];

  return (
    <div className="flex h-screen bg-background font-sans text-slate-800 overflow-hidden flex-col">
      <OfflineBadge />
      <div className="flex flex-1 overflow-hidden">
        {/* Mobile Overlay */}
        {isMobileMenuOpen && (
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-40 md:hidden transition-opacity"
            onClick={() => setIsMobileMenuOpen(false)}
          />
        )}

        {/* Sidebar */}
        <aside className={`fixed inset-y-0 left-0 transform ${isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'} md:relative md:translate-x-0 ${isSidebarCollapsed ? 'w-64 md:w-[76px]' : 'w-64'} bg-[#0f172a] border-r border-slate-800 flex flex-col shadow-2xl z-50 transition-all duration-300 ease-in-out shrink-0`}>

          {/* Desktop Collapse / Expand Toggle Button */}
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden md:flex items-center justify-center absolute -right-3 top-7 w-6 h-6 rounded-full bg-slate-800 hover:bg-indigo-600 text-slate-300 hover:text-white border border-slate-600 shadow-lg z-50 transition-colors"
          >
            {isSidebarCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>

          {/* Logo Section */}
          <div className={`h-16 md:h-20 flex items-center border-b border-slate-800/80 transition-all duration-300 ${isSidebarCollapsed ? 'justify-between px-6 md:justify-center md:px-2' : 'justify-between md:justify-start px-6'}`}>
            <div className="flex items-center min-w-0">
              <img
                src="/WEBIOX%20LOGO.png"
                alt="WEBIOX Logo"
                className={`h-8 md:h-10 shrink-0 object-contain drop-shadow-md transition-all ${isSidebarCollapsed ? 'mr-3 md:mr-0' : 'mr-3'}`}
              />
              <span className={`font-bold text-xl tracking-wider text-white whitespace-nowrap ${isSidebarCollapsed ? 'md:hidden' : ''}`}>
                WEBIOX
              </span>
            </div>
            <button
              className="md:hidden text-slate-400 hover:text-white"
              onClick={() => setIsMobileMenuOpen(false)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          </div>

          {/* Navigation */}
          <nav className={`flex-1 py-6 flex flex-col gap-2 overflow-y-auto overflow-x-hidden custom-scrollbar ${isSidebarCollapsed ? 'px-3 md:px-2.5' : 'px-3'}`}>
            {navItems.map((item) => {
              const Icon = item.icon;
              // Exact match for root, startsWith for other routes
              const isActive = item.path === '/'
                ? location.pathname === '/'
                : location.pathname.startsWith(item.path);

              return (
                <Link
                  key={item.path}
                  to={item.path}
                  title={isSidebarCollapsed ? item.label : undefined}
                  onMouseEnter={(e) => {
                    if (!isSidebarCollapsed) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    setHoveredNav({
                      label: item.label,
                      badge: item.badge,
                      top: rect.top + rect.height / 2,
                    });
                  }}
                  onMouseLeave={() => setHoveredNav(null)}
                  className={`relative flex items-center rounded-xl transition-all duration-300 group overflow-hidden ${
                    isSidebarCollapsed ? 'justify-between px-3 py-3 md:justify-center md:px-0' : 'justify-between px-3 py-3'
                  } ${isActive
                    ? item.isNetwork
                      ? 'bg-blue-600/20 text-blue-300 border border-blue-500/30'
                      : item.isGoogle
                      ? 'bg-rose-600/20 text-rose-300 border border-rose-500/30'
                      : 'bg-primary/10 text-primary'
                    : item.isNetwork
                    ? 'text-slate-400 hover:bg-slate-800/50 hover:text-blue-200'
                    : item.isGoogle
                    ? 'text-slate-400 hover:bg-slate-800/50 hover:text-rose-200'
                    : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                    }`}
                >
                  {/* Active Indicator Bar */}
                  {isActive && (
                    <div className={`absolute left-0 top-0 bottom-0 w-1 rounded-r-md ${
                      item.isNetwork
                        ? 'bg-blue-400 shadow-[0_0_10px_rgba(96,165,250,0.8)]'
                        : item.isGoogle
                        ? 'bg-rose-400 shadow-[0_0_10px_rgba(244,63,94,0.8)]'
                        : 'bg-primary shadow-[0_0_10px_rgba(6,182,212,0.8)]'
                    }`} />
                  )}

                  <div className={`flex items-center min-w-0 ${isSidebarCollapsed ? 'gap-3 md:gap-0' : 'gap-3'}`}>
                    <div className={`flex items-center justify-center shrink-0 ${
                      isActive 
                        ? item.isNetwork ? 'text-blue-400' : item.isGoogle ? 'text-rose-400' : 'text-primary' 
                        : item.isNetwork ? 'text-blue-400/80 group-hover:text-blue-300' : item.isGoogle ? 'text-rose-400/80 group-hover:text-rose-300' : 'text-slate-400 group-hover:text-slate-300'
                    }`}>
                      <Icon size={20} strokeWidth={isActive ? 2.5 : 2} />
                    </div>

                    <span className={`text-sm transition-all duration-200 truncate ${isActive ? 'font-semibold tracking-wide' : 'font-medium'} ${isSidebarCollapsed ? 'md:hidden' : ''}`}>
                      {item.label}
                    </span>
                  </div>

                  {item.badge && (
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider shrink-0 ${
                      item.isNetwork
                        ? 'bg-blue-500/20 text-blue-300 border border-blue-400/30'
                        : item.isGoogle
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                        : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/25'
                    } ${isSidebarCollapsed ? 'md:hidden' : ''}`}>
                      {item.badge}
                    </span>
                  )}

                  {/* Subtle hover gradient effect */}
                  {!isActive && (
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/5 to-transparent opacity-0 group-hover:opacity-100 -translate-x-full group-hover:animate-[shimmer_1.5s_infinite]" />
                  )}
                </Link>
              );
            })}
          </nav>

          {/* Instant Hover Tooltip when Desktop Sidebar is Collapsed */}
          {isSidebarCollapsed && hoveredNav && (
            <div
              style={{ top: `${hoveredNav.top}px` }}
              className="hidden md:flex fixed left-[84px] -translate-y-1/2 z-[60] pointer-events-none items-center gap-2 bg-slate-900 text-white text-xs font-semibold px-3 py-1.5 rounded-lg shadow-xl border border-slate-700 whitespace-nowrap"
            >
              <span>{hoveredNav.label}</span>
              {hoveredNav.badge && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 uppercase">
                  {hoveredNav.badge}
                </span>
              )}
            </div>
          )}

          {/* User Profile Section */}
          <div className={`border-t border-slate-800/80 bg-slate-900/50 flex flex-col gap-2 ${isSidebarCollapsed ? 'p-4 md:p-2.5' : 'p-4'}`}>
            <div className={`flex items-center rounded-xl hover:bg-slate-800 transition-all duration-200 cursor-pointer group ${isSidebarCollapsed ? 'gap-3 p-2 md:flex-col md:gap-2 md:p-1.5' : 'gap-3 p-2'}`}>
              <div
                className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center shrink-0 border-2 border-slate-700 group-hover:border-slate-500 transition-colors overflow-hidden"
                title={isSidebarCollapsed ? (user?.name || 'User') : undefined}
              >
                <img src="/IMG_20251110_151125[1].jpg" alt={user?.name || "Profile"} className="w-full h-full object-cover" />
              </div>
              <div className={`flex-1 min-w-0 ${isSidebarCollapsed ? 'md:hidden' : ''}`}>
                <p className="text-sm font-semibold text-slate-200 truncate">{user?.name || (user?.role === 'admin' ? 'Master Admin' : 'User')}</p>
                <div className="flex items-center gap-1 mt-0.5">
                  <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                    user?.role === 'tech'
                      ? 'bg-blue-500/20 text-blue-300 border-blue-400/40'
                      : user?.role === 'marketing'
                      ? 'bg-purple-500/20 text-purple-300 border-purple-400/40'
                      : user?.role === 'oldata'
                      ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                      : user?.role === 'linkedin'
                      ? 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                      : user?.role === 'google'
                      ? 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                      : user?.role === 'admin'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                      : 'bg-slate-700/40 text-slate-300 border-slate-600/40'
                  }`}>
                    {user?.role === 'tech'
                      ? '💻 Tech Dept'
                      : user?.role === 'marketing'
                      ? '📢 Marketing Dept'
                      : user?.role === 'oldata'
                      ? '📦 Old Data'
                      : user?.role === 'linkedin'
                      ? '🔗 LinkedIn Dept'
                      : user?.role === 'google'
                      ? '📍 Google Dept'
                      : user?.role === 'admin'
                      ? '👑 Master Admin'
                      : '👤 User'}
                  </span>
                </div>
              </div>
              <button
                onClick={logout}
                title="Logout"
                className="flex items-center justify-center w-8 h-8 rounded-lg hover:bg-red-500/10 hover:text-red-400 text-slate-500 transition-colors shrink-0"
              >
                <LogOut size={18} />
              </button>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
          {/* Mobile Header */}
          <div className="md:hidden flex items-center justify-between h-16 px-4 border-b border-slate-200 bg-white/80 backdrop-blur-md z-30 sticky top-0">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setIsMobileMenuOpen(true)}
                className="p-2 -ml-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
              </button>
              <span className="font-bold text-lg tracking-wide text-slate-800">WEBIOX</span>
            </div>
            <div className="flex items-center gap-2">
              <CallDeviceSwitcher />
              <ReminderBellControl />
            </div>
          </div>

          <main id="main-scroll-container" className={`flex-1 overflow-y-auto p-4 transition-all duration-300 ${isSidebarCollapsed ? 'md:p-5 lg:p-6' : 'md:p-6 lg:p-7'}`}>
            <div className="hidden md:flex items-center justify-end gap-2 mb-2">
              <CallDeviceSwitcher />
              <ReminderBellControl />
            </div>
            <ErrorBoundary>
              <Suspense fallback={<PageLoader />}>
                {children}
              </Suspense>
            </ErrorBoundary>
          </main>
        </div>
      </div>
      <ReminderAlarmManager />
      <RemoteCallManager />
    </div>
  );
}

function LinkedInRoute({ children }) {
  const { user, loading } = useContext(AuthContext);
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!user || (user.role !== 'linkedin' && user.role !== 'admin')) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function GoogleRoute({ children }) {
  const { user, loading } = useContext(AuthContext);
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="w-8 h-8 border-4 border-rose-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!user || (user.role !== 'google' && user.role !== 'admin')) {
    return <Navigate to="/" replace />;
  }
  return children;
}

function NonSpecialDeptRoute({ children }) {
  const { user, loading } = useContext(AuthContext);
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (user && user.role === 'linkedin') {
    return <Navigate to="/linkedin" replace />;
  }
  if (user && user.role === 'google') {
    return <Navigate to="/google-finder" replace />;
  }
  return children;
}

function RootRoute() {
  const { user, loading } = useContext(AuthContext);
  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (user && user.role === 'linkedin') {
    return <Navigate to="/linkedin" replace />;
  }
  if (user && user.role === 'google') {
    return <Navigate to="/google-finder" replace />;
  }
  return <Dashboard />;
}

function App() {
  return (
    <AuthProvider>
      <Router>
        <Routes>
          <Route path="/login" element={<Login />} />

          <Route element={<PrivateRoute />}>
            <Route path="/*" element={
              <Layout>
                <Routes>
                  <Route path="/" element={<RootRoute />} />
                  <Route path="/linkedin" element={<LinkedInRoute><LinkedIn /></LinkedInRoute>} />
                  <Route path="/google-finder" element={<GoogleRoute><GoogleFinder /></GoogleRoute>} />
                  <Route path="/google-leads" element={<GoogleRoute><GoogleLeads /></GoogleRoute>} />
                  <Route path="/google-outreach" element={<GoogleRoute><GoogleOutreach /></GoogleRoute>} />
                  <Route path="/google-import" element={<GoogleRoute><GoogleImport /></GoogleRoute>} />
                  <Route path="/google-studio" element={<GoogleRoute><GoogleStudio /></GoogleRoute>} />
                  <Route path="/leads" element={<NonSpecialDeptRoute><LeadsList /></NonSpecialDeptRoute>} />
                  <Route path="/pipeline" element={<NonSpecialDeptRoute><Pipeline /></NonSpecialDeptRoute>} />
                  <Route path="/leads/:id" element={<NonSpecialDeptRoute><LeadDetail /></NonSpecialDeptRoute>} />
                  <Route path="/follow-ups" element={<NonSpecialDeptRoute><FollowUps /></NonSpecialDeptRoute>} />
                  <Route path="/analytics" element={<NonSpecialDeptRoute><Analytics /></NonSpecialDeptRoute>} />
                  <Route path="/import-export" element={<NonSpecialDeptRoute><ImportExport /></NonSpecialDeptRoute>} />
                  <Route path="/settings" element={<NonSpecialDeptRoute><Settings /></NonSpecialDeptRoute>} />
                </Routes>
              </Layout>
            } />
          </Route>
        </Routes>
      </Router>
    </AuthProvider>
  );
}

export default App;
