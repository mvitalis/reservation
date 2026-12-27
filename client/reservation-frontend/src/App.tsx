import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Link, Navigate, useNavigate } from 'react-router-dom';
import { AdminDashboard } from './AdminDashboard';
import { PublicBookingView } from './PublicBookingView';
import { ClientLogin } from './ClientLogin';
import { ResetPasswordPage } from './ResetPasswordPage';
import { SetupBusiness } from './SetupBusiness';
import { ProfilePage } from './ProfilePage';
import AnalyticsPage from './analytics';
import { SupportTicketForm } from './SupportTicketForm';
import { SupportTicketHistory } from './SupportTicketHistory';
import { supabase } from './supabaseClient';
import { MasterAdminDashboard } from './MasterAdminDashboard';
import { AdminGuard } from './AdminGuard';
import { ThemeToggle } from './ThemeToggle';
import { useLocation } from 'react-router-dom';


// Verifica que exista una sesión activa antes de renderizar rutas protegidas
function RequireAuth({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [checking, setChecking] = useState<boolean>(true);
  const [authenticated, setAuthenticated] = useState<boolean>(false);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      const isAuthed = Boolean(session?.user);
      setAuthenticated(isAuthed);
      setChecking(false);
      if (!isAuthed) {
        navigate('/login', { replace: true });
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const isAuthed = Boolean(session?.user);
      setAuthenticated(isAuthed);
      if (!isAuthed) {
        navigate('/login', { replace: true });
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [navigate]);

  if (checking) {
    return (
      <div className="w-full p-8 text-center text-sm text-gray-500 dark:text-slate-400">
        Verifying session...
      </div>
    );
  }

  if (!authenticated) {
    return null;
  }

  return <>{children}</>;
}

// Wrapper interno para la vista previa desde el panel de administración
function CustomerPreviewWrapper() {
  const [previewSlug, setPreviewSlug] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [resolved, setResolved] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;

    const resolveBusinessForPreview = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();

        if (user) {
          // 1. Buscar negocio donde owner_id coincida con user.id
          const { data: ownerBusiness } = await supabase
            .from('businesses')
            .select('id, slug')
            .eq('owner_id', user.id)
            .maybeSingle();

          if (ownerBusiness) {
            if (isMounted) {
              setPreviewSlug(ownerBusiness.slug || null);
              setPreviewId(ownerBusiness.id);
              setResolved(true);
            }
            return;
          }

          // 2. Respaldo directo: negocio donde id coincida con user.id
          const { data: directBusiness } = await supabase
            .from('businesses')
            .select('id, slug')
            .eq('id', user.id)
            .maybeSingle();

          if (directBusiness) {
            if (isMounted) {
              setPreviewSlug(directBusiness.slug || null);
              setPreviewId(directBusiness.id);
              setResolved(true);
            }
            return;
          }

          // 3. Respaldo desde profiles o user_metadata usando slug
          const { data: profile } = await supabase
            .from('profiles')
            .select('id, slug')
            .eq('id', user.id)
            .maybeSingle();

          const candidateSlug =
            profile?.slug ||
            (typeof user.user_metadata?.slug === 'string' ? user.user_metadata.slug : null);

          if (candidateSlug) {
            const { data: businessBySlug } = await supabase
              .from('businesses')
              .select('id, slug')
              .eq('slug', candidateSlug)
              .maybeSingle();

            if (businessBySlug) {
              if (isMounted) {
                setPreviewSlug(businessBySlug.slug || candidateSlug);
                setPreviewId(businessBySlug.id);
                setResolved(true);
              }
              return;
            }
          }

          // 4. Respaldo con el id del perfil/usuario si no se encontró por slug directo
          if (profile) {
            if (isMounted) {
              setPreviewSlug(profile.slug || null);
              setPreviewId(profile.id || user.id);
              setResolved(true);
            }
            return;
          }
        }

        // 5. Respaldo general: primer negocio disponible en la tabla businesses
        const { data: fallbackBusiness } = await supabase
          .from('businesses')
          .select('id, slug')
          .limit(1)
          .maybeSingle();

        if (isMounted && fallbackBusiness) {
          setPreviewSlug(fallbackBusiness.slug || null);
          setPreviewId(fallbackBusiness.id || null);
        }
      } catch (err) {
        console.error('Error resolving customer preview business:', err);
      } finally {
        if (isMounted) {
          setResolved(true);
        }
      }
    };

    resolveBusinessForPreview();

    return () => {
      isMounted = false;
    };
  }, []);

  if (!resolved) {
    return (
      <div className="w-full p-8 text-center text-sm text-gray-500 dark:text-slate-400">
        Loading customer preview...
      </div>
    );
  }

  return (
    <PublicBookingView
      key={`${previewSlug || ''}-${previewId || ''}`}
      fallbackSlug={previewSlug}
      fallbackId={previewId}
    />
  );
}

// Vista de soporte con envío de tickets (con fotos) e historial del usuario
function AdminSupportPage() {
  const [businessId, setBusinessId] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState<string>('');
  const [packageTier, setPackageTier] = useState<string>('starter');
  const [ticketRefreshKey, setTicketRefreshKey] = useState<number>(0);

  useEffect(() => {
    let active = true;

    const loadBusinessContext = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || !active) return;

        const { data: biz } = await supabase
          .from('businesses')
          .select('*')
          .eq('owner_id', user.id)
          .maybeSingle();

        if (biz && active) {
          setBusinessId(biz.id);
          setBusinessName(biz.business_name || biz.name || user.user_metadata?.business_name || '');
          setPackageTier(biz.package_tier || biz.plan || user.user_metadata?.package_tier || 'starter');
        } else if (active) {
          setBusinessName(user.user_metadata?.business_name || '');
          setPackageTier(user.user_metadata?.package_tier || 'starter');
        }
      } catch (err) {
        console.error('Error loading business context for support:', err);
      }
    };

    loadBusinessContext();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
      <SupportTicketForm
        businessId={businessId}
        businessName={businessName}
        packageTier={packageTier}
        onTicketCreated={() => setTicketRefreshKey((k) => k + 1)}
      />
      <SupportTicketHistory
        businessId={businessId}
        refreshKey={ticketRefreshKey}
      />
    </div>
  );
}
function RequirePaidSupport({ children }: { children: React.ReactNode }) {
  const [checking, setChecking] = useState(true);
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    let active = true;

    const checkTier = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || !active) return;

        const { data: biz } = await supabase
          .from('businesses')
          .select('package_tier, plan')
          .eq('owner_id', user.id)
          .maybeSingle();

        const tier = String(
          biz?.package_tier || biz?.plan || user.user_metadata?.package_tier || 'starter'
        ).toLowerCase();

        if (active) {
          setAllowed(tier !== 'starter');
          setChecking(false);
        }
      } catch {
        if (active) {
          setAllowed(false);
          setChecking(false);
        }
      }
    };

    checkTier();
    return () => {
      active = false;
    };
  }, []);

  if (checking) {
    return (
      <div className="w-full p-8 text-center text-sm text-gray-500 dark:text-slate-400">
        Verifying plan...
      </div>
    );
  }

  if (!allowed) {
    return <Navigate to="/admin/profile" replace />;
  }

  return <>{children}</>;
}
function applyThemeToRoot(theme: string | null) {
  const root = document.documentElement;
  const normalized = (theme || 'light').toLowerCase();

  if (normalized === 'dark') {
    root.classList.add('dark');
  } else if (normalized === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.classList.toggle('dark', prefersDark);
  } else {
    root.classList.remove('dark');
  }
}
// Internal admin navigation wrapper with mobile hamburger menu
function AdminLayout({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const handleLogout = async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      navigate('/login', { replace: true });
    } catch (err: any) {
      console.error('Error logging out:', err.message);
    }
  };
  const location = useLocation();
  const [packageTier, setPackageTier] = useState<string>('starter');
  const [planLoaded, setPlanLoaded] = useState<boolean>(false);

  const normalizedTier = packageTier.trim().toLowerCase();
  const canAccessSupport = planLoaded && normalizedTier !== 'starter';

  useEffect(() => {
    // No tocar el tema mientras el usuario está en la vista previa pública
    if (location.pathname === '/admin/demo-booking') return;

    const savedAdminTheme = localStorage.getItem('admin_theme') || 'light';
    applyThemeToRoot(savedAdminTheme);

    // Si el usuario tiene "system", escuchar cambios en el tema del dispositivo en tiempo real
    if (savedAdminTheme === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const handleChange = () => applyThemeToRoot('system');
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }
  }, [location.pathname]);


  useEffect(() => {
    let active = true;

    const loadPlan = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || !active) return;

        const { data: biz, error } = await supabase
          .from('businesses')
          .select('package_tier, plan')
          .eq('owner_id', user.id)
          .maybeSingle();

        if (error) {
          console.error('Error loading business tier for nav:', error.message);
        }

        if (!active) return;

        const rawTier =
          biz?.package_tier ??
          biz?.plan ??
          user.user_metadata?.package_tier ??
          'starter';

        setPackageTier(String(rawTier));
      } catch (err) {
        console.error('Error loading user package tier for nav:', err);
      } finally {
        if (active) setPlanLoaded(true);
      }
    };

    loadPlan();
    return () => {
      active = false;
    };
  }, [location.pathname]);
  

  return (
    <div className="w-full min-h-screen overflow-x-hidden bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100 transition-colors duration-200">
      <nav className="w-full bg-purple-900 text-white p-3 shadow-sm relative z-50">
        <div className="max-w-7xl mx-auto flex justify-between items-center gap-3 text-sm">
          <span className="font-bold tracking-wide whitespace-nowrap shrink-0">
            Appointment Pro
          </span>

          {/* Desktop Links (se muestran desde lg; antes de lg se usa el menú hamburguesa) */}
          <div className="hidden lg:flex items-center gap-2 shrink-0">
            {canAccessSupport && (
            <Link
              to="/admin/support"
              className="px-3 py-1 rounded transition-colors hover:bg-purple-800 whitespace-nowrap"
            >
              Support
            </Link>)}
            <Link
              to="/admin/demo-booking"
              className="px-3 py-1 rounded transition-colors hover:bg-purple-800 whitespace-nowrap"
            >
              Customer Preview
            </Link>
            <Link
              to="/admin"
              className="px-3 py-1 rounded transition-colors hover:bg-purple-800 whitespace-nowrap"
            >
              Admin Dashboard
            </Link>
            <Link
              to="/admin/analytics"
              className="px-3 py-1 rounded transition-colors hover:bg-purple-800 flex items-center gap-1 whitespace-nowrap"
            >
              Analytics
            </Link>
            
            <Link
              to="/admin/profile"
              className="px-3 py-1 rounded transition-colors hover:bg-purple-800 whitespace-nowrap"
            >
              Profile
            </Link>
            
            <div className="shrink-0">
              <ThemeToggle />
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="ml-2 px-3 py-1 rounded bg-purple-950 text-purple-200 hover:text-white hover:bg-red-700 transition-colors font-medium focus:outline-none cursor-pointer whitespace-nowrap shrink-0"
            >
              Sign Out
            </button>
          </div>

          {/* Hamburger & Theme Toggle (activos por debajo de lg) */}
          <div className="flex lg:hidden items-center gap-2 shrink-0">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded bg-purple-800 text-white focus:outline-none cursor-pointer"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                {mobileMenuOpen ? (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16" />
                )}
              </svg>
            </button>
          </div>
        </div>

        {/* Dropdown Menu Links */}
        {mobileMenuOpen && (
          <div className="lg:hidden mt-3 pt-3 border-t border-purple-800 flex flex-col space-y-2">
            {canAccessSupport && (
            <Link
              to="/admin/support"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded hover:bg-purple-800 transition-colors"
            >
              Support
            </Link>)}
            <Link
              to="/admin/demo-booking"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded hover:bg-purple-800 transition-colors"
            >
              Customer Preview
            </Link>
            <Link
              to="/admin"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded hover:bg-purple-800 transition-colors"
            >
              Admin Dashboard
            </Link>
            <Link
              to="/admin/analytics"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded hover:bg-purple-800 transition-colors"
            >
              Analytics
            </Link>
            
            <Link
              to="/admin/profile"
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded hover:bg-purple-800 transition-colors"
            >
              Profile
            </Link>
            
            <button
              type="button"
              onClick={handleLogout}
              className="text-left px-3 py-2 rounded bg-red-700/60 hover:bg-red-700 text-white font-medium transition-colors cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        )}
      </nav>

      <main className="w-full">{children}</main>
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* AUTHENTICATION & ONBOARDING */}
        <Route path="/login" element={<ClientLogin />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/setup-business" element={<SetupBusiness />} />

        {/* PUBLIC CUSTOMER ROUTES */}
        <Route path="/book/:slug" element={<PublicBookingView />} />
        <Route path="/book-id/:id" element={<PublicBookingView />} />

        {/* MASTER ADMIN ROUTE */}
        <Route
          path="/super-admin"
          element={
            <AdminGuard>
              <MasterAdminDashboard />
            </AdminGuard>
          }
        />

        {/* INTERNAL ADMIN ROUTES */}
        <Route
          path="/admin"
          element={
            <RequireAuth>
              <AdminLayout>
                <AdminDashboard />
              </AdminLayout>
            </RequireAuth>
          }
        />

        <Route
          path="/admin/analytics"
          element={
            <RequireAuth>
              <AdminLayout>
                <AnalyticsPage />
              </AdminLayout>
            </RequireAuth>
          }
        />

        <Route
          path="/admin/demo-booking"
          element={
            <RequireAuth>
              <AdminLayout>
                <CustomerPreviewWrapper />
              </AdminLayout>
            </RequireAuth>
          }
        />

        <Route
          path="/admin/profile"
          element={
            <RequireAuth>
              <AdminLayout>
                <ProfilePage />
              </AdminLayout>
            </RequireAuth>
          }
        />
        <Route
          path="/admin/support"
          element={
            <RequireAuth>
              <RequirePaidSupport>
                <AdminLayout>
                  <AdminSupportPage />
                </AdminLayout>
              </RequirePaidSupport>
            </RequireAuth>
          }
        />

        {/* COMPATIBILITY REDIRECTS FOR OLD ADMIN PATHS */}
        <Route path="/demo-booking" element={<Navigate to="/admin/demo-booking" replace />} />
        <Route path="/profile" element={<Navigate to="/admin/profile" replace />} />
        <Route path="/support" element={<Navigate to="/admin/support" replace />} />

        {/* FALLBACK REDIRECTS */}
        <Route path="/" element={<Navigate to="/login" replace />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;