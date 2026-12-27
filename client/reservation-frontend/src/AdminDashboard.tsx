import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from './supabaseClient';
import { ServiceManager } from './ServiceManager';
import { LocationManager } from './LocationManager';
import { StaffManager } from './StaffManager';
import { CreditCard, AlertCircle } from 'lucide-react';
import { AppointmentsCalendarView } from './AppointmentsCalendarView';

interface Booking {
  id: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  booking_start: string;
  booking_end: string;
  status: 'confirmed' | 'completed' | 'cancelled' | 'no-show';
  services: {
    name: string;
    duration_minutes: number;
    price: string;
  };
  locations?: {
    name: string;
  } | null;
  staff?: {
    name: string;
  } | null;
}

const TRIAL_DAYS = 90; // 3 meses

export const AdminDashboard: React.FC = () => {
  const [businessId, setBusinessId] = useState<string>('');
  const [businessSlug, setBusinessSlug] = useState<string>('');
  const [businessName, setBusinessName] = useState<string>('Loading...');
  const [packageTier, setPackageTier] = useState<string>('starter');
  const [subscriptionExpiresAt, setSubscriptionExpiresAt] = useState<string | null>(null);
  const [wasDowngradedOnExpiry, setWasDowngradedOnExpiry] = useState<boolean>(false);
  const [isTrialing, setIsTrialing] = useState<boolean>(false);

  const [activeTab, setActiveTab] = useState<'bookings' | 'calendar' | 'services' | 'locations' | 'staff'>('bookings');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [filterDate, setFilterDate] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  
  const [refreshTrigger, setRefreshTrigger] = useState<number>(0);

  const navigate = useNavigate();
  const shareableUrl = businessSlug ? `${window.location.origin}/book/${businessSlug}` : '';

  // 1. Cargar el negocio, tema y datos de suscripción / trial, y mover a starter si venció
  useEffect(() => {
    let isMounted = true;
    let loadedUserId: string | null = null;

    const redirectToLogin = (reason: string) => {
      try {
        sessionStorage.setItem(
          'auth_redirect_reason',
          JSON.stringify({ timestamp: new Date().toISOString(), reason })
        );
      } catch {
        // Ignorar errores de almacenamiento
      }
      if (isMounted) {
        navigate('/login', { replace: true });
      }
    };

    const loadBusinessForUser = async (userId: string) => {
      if (!isMounted || loadedUserId === userId) return;
      loadedUserId = userId;

      const { data, error } = await supabase
        .from('businesses')
        .select('id, name, slug, admin_theme, package_tier, subscription_expires_at, paypal_order_id')
        .eq('owner_id', userId)
        .maybeSingle();

      if (error) {
        console.error('Error fetching business record:', error.message);
      }

      if (!isMounted) return;

      if (data) {
        const resolvedTheme = data.admin_theme || 'light';
        localStorage.setItem('admin_theme', resolvedTheme);
        const root = document.documentElement;
        if (resolvedTheme === 'dark') {
          root.classList.add('dark');
        } else if (resolvedTheme === 'system') {
          const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
          root.classList.toggle('dark', prefersDark);
        } else {
          root.classList.remove('dark');
        }

        let currentTier: string = data.package_tier || 'starter';
        let effectiveExpiry: string | null = data.subscription_expires_at || null;
        let downgraded = false;

        // Si es plan Pro o Business y tiene fecha de vencimiento ya pasada -> mover a starter
        if (currentTier !== 'starter' && effectiveExpiry) {
          const expiryTime = new Date(effectiveExpiry).getTime();
          if (!Number.isNaN(expiryTime) && expiryTime <= Date.now()) {
            const { error: downgradeError } = await supabase
              .from('businesses')
              .update({
                package_tier: 'starter',
                plan: 'starter',
                subscription_tier: 'starter',
                subscription_expires_at: null,
                renewal_reminder_sent: false,
              })
              .eq('id', data.id);

            if (downgradeError) {
              console.error('Error downgrading expired subscription to starter:', downgradeError.message);
            } else {
              currentTier = 'starter';
              effectiveExpiry = null;
              downgraded = true;
            }
          }
        }

        // Consideramos trial si está en pro/business, no tiene orden de pago registrada aún y vence en <= 90 días (3 meses)
        const remainingDays = effectiveExpiry
          ? Math.ceil((new Date(effectiveExpiry).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
          : null;
        const trialActive =
          currentTier !== 'starter' &&
          !data.paypal_order_id &&
          remainingDays !== null &&
          remainingDays > 0 &&
          remainingDays <= TRIAL_DAYS;

        setBusinessId(data.id);
        setBusinessName(data.name);
        setBusinessSlug(data.slug);
        setPackageTier(currentTier);
        setSubscriptionExpiresAt(effectiveExpiry);
        setWasDowngradedOnExpiry(downgraded);
        setIsTrialing(trialActive);
      } else {
        setBusinessName('ByteFix');
      }
    };

    const checkAuthAndFetchBusiness = async () => {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();

      if (sessionError) {
        console.error('Error getting session:', sessionError.message);
      }

      if (session?.user) {
        await loadBusinessForUser(session.user.id);
        return;
      }

      // Respaldo por si la sesión aún está terminando de resolverse
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        redirectToLogin(authError?.message || 'No authenticated user in AdminDashboard');
        return;
      }

      await loadBusinessForUser(user.id);
    };

    checkAuthAndFetchBusiness();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        redirectToLogin('SIGNED_OUT event');
      } else if (session?.user) {
        loadBusinessForUser(session.user.id);
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [navigate]);

  // 2. Fetch Bookings for Business
  const fetchBookings = useCallback(async () => {
    if (!businessId) return;
    setLoading(true);
    try {
      let query = supabase
        .from('bookings')
        .select(`
          id,
          customer_name,
          customer_email,
          customer_phone,
          booking_start,
          booking_end,
          status,
          services ( name, duration_minutes, price ),
          locations ( name ),
          staff ( name )
        `)
        .eq('business_id', businessId)
        .order('booking_start', { ascending: false });

      if (filterDate) {
        const startOfDay = new Date(`${filterDate}T00:00:00`).toISOString();
        const endOfDay = new Date(`${filterDate}T23:59:59`).toISOString();
        query = query.gte('booking_start', startOfDay).lte('booking_start', endOfDay);
      }

      if (filterStatus !== 'all') {
        query = query.eq('status', filterStatus);
      }

      const { data, error } = await query;

      if (error) throw error;
      setBookings((data as unknown as Booking[]) || []);
    } catch (err) {
      console.error('Error fetching bookings:', err);
    } finally {
      setLoading(false);
    }
  }, [businessId, filterDate, filterStatus]);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  const handleRefreshAll = () => {
    fetchBookings();
    setRefreshTrigger((prev) => prev + 1);
  };

  const handleStatusChange = async (bookingId: string, newStatus: string) => {
    try {
      const { error } = await supabase
        .from('bookings')
        .update({ status: newStatus })
        .eq('id', bookingId);

      if (error) throw error;

      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, status: newStatus as Booking['status'] } : b))
      );
    } catch (err) {
      console.error('Failed to update status:', err);
    }
  };

  const handleCopy = () => {
    if (!shareableUrl) return;
    navigator.clipboard.writeText(shareableUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const filteredBookings = bookings.filter((b) => {
    const q = searchQuery.toLowerCase();
    return (
      b.customer_name.toLowerCase().includes(q) ||
      b.customer_email.toLowerCase().includes(q) ||
      (b.locations?.name && b.locations.name.toLowerCase().includes(q)) ||
      (b.staff?.name && b.staff.name.toLowerCase().includes(q))
    );
  });

  const getStatusBadge = (status: Booking['status']) => {
    const styles = {
      confirmed: 'bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 border-purple-200 dark:border-purple-800',
      completed: 'bg-green-100 dark:bg-green-950/60 text-green-800 dark:text-green-300 border-green-200 dark:border-green-800',
      cancelled: 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300 border-red-200 dark:border-red-800',
      'no-show': 'bg-gray-100 dark:bg-slate-800 text-gray-800 dark:text-slate-300 border-gray-200 dark:border-slate-700',
    };
    return (
      <span className={`px-2.5 py-1 text-xs font-semibold rounded-full border ${styles[status] || styles.confirmed}`}>
        {status ? status.toUpperCase() : 'CONFIRMED'}
      </span>
    );
  };

  // Calcular días restantes para el banner
  const getDaysRemaining = () => {
    if (!subscriptionExpiresAt) return null;
    const diffTime = new Date(subscriptionExpiresAt).getTime() - new Date().getTime();
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  };

  const daysRemaining = getDaysRemaining();

  return (
    <div className="min-h-screen bg-gray-100 dark:bg-slate-950 text-gray-900 dark:text-slate-100 p-6 transition-colors">
      <div className="max-w-6xl mx-auto space-y-6">

        {/* Aviso si el trial o suscripción venció y volvió a Starter */}
        {packageTier === 'starter' && wasDowngradedOnExpiry && (
          <div className="p-4 rounded-xl border bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row items-center justify-between gap-4 transition-colors">
            <div className="flex items-center gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
              <div>
                <h4 className="text-sm font-bold">Tu prueba gratuita o suscripción venció</h4>
                <p className="text-xs opacity-90">
                  Tu cuenta pasó al plan <strong>STARTER</strong> gratuito. Activa el plan anual (1 año) para recuperar todas las funciones Pro o Business.
                </p>
              </div>
            </div>
            <button
              onClick={() => navigate('/admin/profile')}
              className="px-4 py-2 bg-purple-700 hover:bg-purple-800 text-white text-xs font-semibold rounded-lg transition-colors shadow-sm shrink-0 cursor-pointer"
            >
              Ver Planes Anuales
            </button>
          </div>
        )}

        {/* Banner de Suscripción / Trial para Planes Pro / Business */}
        {packageTier !== 'starter' && daysRemaining !== null && (
          <div className={`p-4 rounded-xl border flex flex-col sm:flex-row items-center justify-between gap-4 transition-colors ${
            daysRemaining <= 7
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              : 'bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200'
          }`}>
            <div className="flex items-center gap-3">
              {daysRemaining <= 7 ? (
                <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
              ) : (
                <CreditCard className="w-5 h-5 text-purple-600 dark:text-purple-400 shrink-0" />
              )}
              <div>
                <h4 className="text-sm font-bold">
                  Plan {packageTier.toUpperCase()} {isTrialing ? '(Prueba gratuita de 3 meses)' : '(Suscripción anual • 1 año)'}
                </h4>
                <p className="text-xs opacity-90">
                  {daysRemaining > 0
                    ? isTrialing
                      ? `You have ${daysRemaining} day(s) left in your 3-month free trial (expires on ${new Date(subscriptionExpiresAt!).toLocaleDateString()}). If you don't pay upon expiration, you'll be downgraded to the Starter plan.`
                      : `Your annual subscription expires in ${daysRemaining} day(s) (${new Date(subscriptionExpiresAt!).toLocaleDateString()}).`
                    : 'Your period has expired.'}
                </p>
              </div>
            </div>
            <button
              onClick={() => navigate('/admin/profile')}
              className="px-4 py-2 bg-purple-700 hover:bg-purple-800 text-white text-xs font-semibold rounded-lg transition-colors shadow-sm shrink-0 cursor-pointer"
            >
              {isTrialing ? 'Activate Annual Plan' : 'Renew / Manage Plan'}
            </button>
          </div>
        )}

        {/* Header with Business Branding */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-gray-200 dark:border-slate-800 transition-colors">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-purple-600 dark:text-purple-300 bg-purple-50 dark:bg-purple-950/70 px-2 py-0.5 rounded">
                {packageTier.toUpperCase()}
              </span>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100">{businessName}</h1>
            </div>
            <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">Manage appointments, locations, staff, and service offerings</p>
          </div>

          <button
            onClick={handleRefreshAll}
            className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-medium text-sm rounded-lg transition-colors shadow-sm self-start md:self-auto cursor-pointer"
          >
            Refresh Data
          </button>
        </div>

        {/* Shareable Link Bar */}
        <div className="bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60 p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors">
          <div>
            <h3 className="text-sm font-semibold text-purple-900 dark:text-purple-200">Customer Shareable Booking Link</h3>
            <p className="text-xs text-purple-700 dark:text-purple-300">{shareableUrl || 'Generating booking URL...'}</p>
          </div>
          <button
            onClick={handleCopy}
            className="px-4 py-2 bg-purple-700 hover:bg-purple-800 text-white text-xs font-semibold rounded-lg transition-colors shadow-sm self-start sm:self-auto cursor-pointer"
          >
            {copied ? 'Copied!' : 'Copy Link'}
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-gray-200 dark:border-slate-800 space-x-6 bg-white dark:bg-slate-900 px-6 pt-3 rounded-t-xl shadow-sm overflow-x-auto transition-colors">
          <button
            onClick={() => setActiveTab('bookings')}
            className={`pb-3 font-semibold text-sm transition-colors border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'bookings'
                ? 'border-purple-600 dark:border-purple-500 text-purple-600 dark:text-purple-400'
                : 'border-transparent text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200'
            }`}
          >
            Appointments List
          </button>
          <button
            onClick={() => setActiveTab('calendar')}
            className={`pb-3 font-semibold text-sm transition-colors border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'calendar'
                ? 'border-purple-600 dark:border-purple-500 text-purple-600 dark:text-purple-400'
                : 'border-transparent text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200'
            }`}
          >
            Calendar View
          </button>
          <button
            onClick={() => setActiveTab('services')}
            className={`pb-3 font-semibold text-sm transition-colors border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'services'
                ? 'border-purple-600 dark:border-purple-500 text-purple-600 dark:text-purple-400'
                : 'border-transparent text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200'
            }`}
          >
            Manage Services
          </button>
          <button
            onClick={() => setActiveTab('locations')}
            className={`pb-3 font-semibold text-sm transition-colors border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'locations'
                ? 'border-purple-600 dark:border-purple-500 text-purple-600 dark:text-purple-400'
                : 'border-transparent text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200'
            }`}
          >
            Manage Locations
          </button>
          <button
            onClick={() => setActiveTab('staff')}
            className={`pb-3 font-semibold text-sm transition-colors border-b-2 whitespace-nowrap cursor-pointer ${
              activeTab === 'staff'
                ? 'border-purple-600 dark:border-purple-500 text-purple-600 dark:text-purple-400'
                : 'border-transparent text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200'
            }`}
          >
            Manage Staff
          </button>
        </div>

        {/* Dynamic Tab Content Views */}
        {activeTab === 'bookings' && (
          <div className="space-y-6">
            {/* Filters Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-white dark:bg-slate-900 p-4 rounded-xl shadow-sm border border-gray-200 dark:border-slate-800 transition-colors">
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase mb-1">Filter by Date</label>
                <input
                  type="date"
                  value={filterDate}
                  onChange={(e) => setFilterDate(e.target.value)}
                  className="w-full p-2.5 border border-gray-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase mb-1">Filter by Status</label>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="w-full p-2.5 border border-gray-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100"
                >
                  <option value="all">All Statuses</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="no-show">No-Show</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase mb-1">Search Customer / Staff</label>
                <input
                  type="text"
                  placeholder="Name, Email, Location or Staff..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full p-2.5 border border-gray-300 dark:border-slate-700 rounded-lg text-sm bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder-gray-400 dark:placeholder-slate-500"
                />
              </div>
            </div>

            {/* Bookings Table */}
            <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-gray-200 dark:border-slate-800 overflow-hidden transition-colors">
              {loading ? (
                <div className="p-8 space-y-4 animate-pulse">
                  {[...Array(3)].map((_, i) => (
                    <div key={i} className="flex justify-between items-center py-4 border-b border-gray-100 dark:border-slate-800 last:border-0">
                      <div className="space-y-2 w-1/4">
                        <div className="h-4 bg-gray-200 dark:bg-slate-800 rounded w-3/4"></div>
                        <div className="h-3 bg-gray-200 dark:bg-slate-800 rounded w-1/2"></div>
                      </div>
                      <div className="h-4 bg-gray-200 dark:bg-slate-800 rounded w-1/5"></div>
                      <div className="h-4 bg-gray-200 dark:bg-slate-800 rounded w-1/6"></div>
                      <div className="h-6 bg-gray-200 dark:bg-slate-800 rounded-full w-16"></div>
                    </div>
                  ))}
                </div>
              ) : filteredBookings.length === 0 ? (
                <div className="p-8 text-center text-gray-500 dark:text-slate-400">No bookings found for the selected criteria.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-gray-50 dark:bg-slate-800/60 border-b border-gray-200 dark:border-slate-800 text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wider">
                        <th className="p-4">Customer</th>
                        <th className="p-4">Service</th>
                        <th className="p-4">Location & Staff</th>
                        <th className="p-4">Date & Time</th>
                        <th className="p-4">Status</th>
                        <th className="p-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-slate-800 text-sm">
                      {filteredBookings.map((b) => (
                        <tr key={b.id} className="hover:bg-gray-50 dark:hover:bg-slate-800/40 transition-colors">
                          <td className="p-4">
                            <div className="font-semibold text-gray-900 dark:text-slate-100">{b.customer_name}</div>
                            <div className="text-xs text-gray-500 dark:text-slate-400">{b.customer_email}</div>
                            <div className="text-xs text-gray-500 dark:text-slate-400">{b.customer_phone}</div>
                          </td>
                          <td className="p-4">
                            <div className="font-medium text-gray-800 dark:text-slate-200">{b.services?.name || 'Service'}</div>
                            <div className="text-xs text-gray-500 dark:text-slate-400">
                              ${b.services?.price} ({b.services?.duration_minutes} mins)
                            </div>
                          </td>
                          <td className="p-4">
                            <div className="font-medium text-gray-800 dark:text-slate-200">
                              {b.locations?.name || 'Main Location'}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-slate-400">
                              {b.staff?.name ? `Staff: ${b.staff.name}` : 'Any Staff'}
                            </div>
                          </td>
                          <td className="p-4">
                            <div className="font-medium text-gray-900 dark:text-slate-100">
                              {new Date(b.booking_start).toLocaleDateString([], {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </div>
                            <div className="text-xs text-gray-500 dark:text-slate-400">
                              {new Date(b.booking_start).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </td>
                          <td className="p-4">{getStatusBadge(b.status)}</td>
                          <td className="p-4 text-right">
                            <select
                              value={b.status || 'confirmed'}
                              onChange={(e) => handleStatusChange(b.id, e.target.value)}
                              className="p-1.5 text-xs border border-gray-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-gray-800 dark:text-slate-200 shadow-sm font-medium"
                            >
                              <option value="confirmed">Confirmed</option>
                              <option value="completed">Completed</option>
                              <option value="cancelled">Cancelled</option>
                              <option value="no-show">No-Show</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'calendar' && (
          <AppointmentsCalendarView
            bookings={filteredBookings}
            onStatusChange={handleStatusChange}
          />
        )}

        {activeTab === 'services' && <ServiceManager key={`services-${refreshTrigger}`} />}
        {activeTab === 'locations' && <LocationManager key={`locations-${refreshTrigger}`} />}
        {activeTab === 'staff' && <StaffManager key={`staff-${refreshTrigger}`} />}
      </div>
    </div>
  );
};