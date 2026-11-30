import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from './supabaseClient';
import { PLANS, type PlanId as PackageTier } from './plans';
import {
  Building,
  Lock,
  Phone,
  Bell,
  CheckCircle2,
  AlertCircle,
  ShieldAlert,
  Save,
  CreditCard,
  XCircle,
  KeyRound,
  Clock,
  Palette,
  Image,
  Sparkles,
  Wallet,
} from 'lucide-react';

interface DaySchedule {
  open: string;
  close: string;
  closed: boolean;
}

interface BusinessHours {
  [day: string]: DaySchedule;
}

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const DEFAULT_HOURS: BusinessHours = {
  monday: { open: '09:00', close: '17:00', closed: false },
  tuesday: { open: '09:00', close: '17:00', closed: false },
  wednesday: { open: '09:00', close: '17:00', closed: false },
  thursday: { open: '09:00', close: '17:00', closed: false },
  friday: { open: '09:00', close: '17:00', closed: false },
  saturday: { open: '10:00', close: '15:00', closed: false },
  sunday: { open: '00:00', close: '00:00', closed: true },
};

interface UserProfileData {
  businessId: string | null;
  usernameEmail: string;
  businessName: string;
  phone: string;
  slug: string;
  notificationEmail: string;
  selectedPackage: PackageTier;
  subscriptionExpiresAt: string | null;
  businessHours: BusinessHours;
  logoUrl: string;
  headerImageUrl: string;
  primaryColor: string;
  publicTheme: 'light' | 'dark' | 'system';
}

function createInitialSlug(businessName?: string | null): string {
  const cleaned = (businessName ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const basePart = cleaned.slice(0, 16).replace(/-+$/g, '') || 'biz';
  const randomPart = Math.random().toString(36).substring(2, 8);
  return `${basePart}-${randomPart}`;
}

export const ProfilePage: React.FC = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState<boolean>(true);
  const [savingProfile, setSavingProfile] = useState<boolean>(false);
  const [updatingPassword, setUpdatingPassword] = useState<boolean>(false);
  const [updatingPlan, setUpdatingPlan] = useState<boolean>(false);

  const [targetPlan, setTargetPlan] = useState<PackageTier>('pro');
  const [paypalTxRef, setPaypalTxRef] = useState<string>('');
  const [originalBusinessName, setOriginalBusinessName] = useState<string>('');

  const [profile, setProfile] = useState<UserProfileData>({
    businessId: null,
    usernameEmail: '',
    businessName: '',
    phone: '',
    slug: '',
    notificationEmail: '',
    selectedPackage: 'starter',
    subscriptionExpiresAt: null,
    businessHours: DEFAULT_HOURS,
    logoUrl: '',
    headerImageUrl: '',
    primaryColor: '#7e22ce',
    publicTheme: 'light',
  });

  const [passwords, setPasswords] = useState({
    newPassword: '',
    confirmPassword: '',
  });

  const [message, setMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const upgradeParam = params.get('upgrade');
    if (upgradeParam === 'pro' || upgradeParam === 'business') {
      setTargetPlan(upgradeParam);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    const fetchUserData = async () => {
      setLoading(true);
      setMessage(null);

      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();

        if (authError || !user) {
          if (isMounted) {
            setLoading(false);
            navigate('/login', { replace: true });
          }
          return;
        }

        let { data: business, error: bizError } = await supabase
          .from('businesses')
          .select('id, name, phone, slug, notification_email, package_tier, subscription_expires_at, business_hours, logo_url, header_image_url, primary_color, public_theme')
          .eq('owner_id', user.id)
          .maybeSingle();

        if (bizError) {
          console.error('Error fetching business info by owner_id:', bizError);
        }

        if (!business) {
          const { data: byIdBiz, error: byIdErr } = await supabase
            .from('businesses')
            .select('id, name, phone, slug, notification_email, package_tier, subscription_expires_at, business_hours, logo_url, header_image_url, primary_color, public_theme')
            .eq('id', user.id)
            .maybeSingle();

          if (byIdErr) {
            console.error('Error fetching business info by id:', byIdErr);
          }
          if (byIdBiz) {
            business = byIdBiz;
          }
        }

        if (!isMounted) return;

        const userPackage = (business?.package_tier || user.user_metadata?.selected_package || 'starter') as PackageTier;
        const resolvedName = business?.name || user.user_metadata?.business_name || '';
        const resolvedSlug = business?.slug || (typeof user.user_metadata?.slug === 'string' ? user.user_metadata.slug : '') || '';

        setOriginalBusinessName(resolvedName.trim());
        setProfile({
          businessId: business?.id || null,
          usernameEmail: user.email || '',
          businessName: resolvedName,
          phone: business?.phone || '',
          slug: resolvedSlug,
          notificationEmail: business?.notification_email || user.email || '',
          selectedPackage: userPackage,
          subscriptionExpiresAt: business?.subscription_expires_at || null,
          businessHours: business?.business_hours || DEFAULT_HOURS,
          logoUrl: business?.logo_url || '',
          headerImageUrl: business?.header_image_url || '',
          primaryColor: business?.primary_color || '#7e22ce',
          publicTheme: business?.public_theme || 'light',
        });

        const params = new URLSearchParams(window.location.search);
        const upgradeParam = params.get('upgrade');
        if (upgradeParam === 'pro' || upgradeParam === 'business') {
          setTargetPlan(upgradeParam);
        } else {
          setTargetPlan(userPackage === 'starter' ? 'pro' : userPackage);
        }
      } catch (err) {
        console.error('Unexpected error loading profile:', err);
        if (isMounted) {
          setMessage({ type: 'error', text: 'Error loading profile settings.' });
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchUserData();

    return () => {
      isMounted = false;
    };
  }, [navigate]);

  const selectedPkgConfig = PLANS[targetPlan] || PLANS['pro'];
  const parsedAmount = parseFloat(selectedPkgConfig.price.replace(/[^0-9.]/g, ''));
  const numericPrice =
    Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount.toFixed(2) : '19.00';

  const paypalPersonalUrl = (import.meta.env.VITE_PAYPAL_PERSONAL_URL as string | undefined)?.trim();
  const paypalRecipientEmail = (import.meta.env.VITE_PAYPAL_EMAIL as string | undefined)?.trim();

  const buildPayPalPaymentUrl = () => {
    if (paypalPersonalUrl) {
      const separator = paypalPersonalUrl.includes('?') ? '&' : '?';
      return `${paypalPersonalUrl}${separator}amount=${encodeURIComponent(numericPrice)}&currencyCode=USD`;
    }
    if (paypalRecipientEmail) {
      return `https://www.paypal.com/cgi-bin/webscr?cmd=_xclick&business=${encodeURIComponent(
        paypalRecipientEmail
      )}&item_name=${encodeURIComponent(
        `${selectedPkgConfig.name} Plan (1 Year)`
      )}&amount=${encodeURIComponent(numericPrice)}&currency_code=USD`;
    }
    return `https://www.paypal.com/myaccount/transfer/send`;
  };

  const handleOpenPayPal = () => {
    setMessage(null);
    const url = buildPayPalPaymentUrl();
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleConfirmPersonalPayPalPayment = async () => {
    if (targetPlan === 'starter') return;

    const cleanRef = paypalTxRef.trim();
    if (!cleanRef) {
      setMessage({
        type: 'error',
        text: 'Please enter your PayPal transaction ID or payment note before confirming.',
      });
      return;
    }

    setUpdatingPlan(true);
    setMessage(null);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        throw new Error('No active session found. Please sign in again.');
      }

      const nextExpiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
      const matchColumn = profile.businessId ? 'id' : 'owner_id';
      const matchValue = profile.businessId || user.id;

      const { error } = await supabase
        .from('businesses')
        .update({
          package_tier: targetPlan,
          plan: targetPlan,
          subscription_tier: targetPlan,
          subscription_expires_at: nextExpiresAt,
          renewal_reminder_sent: false,
        })
        .eq(matchColumn, matchValue);

      if (error) throw error;

      setProfile((prev) => ({
        ...prev,
        selectedPackage: targetPlan,
        subscriptionExpiresAt: nextExpiresAt,
      }));
      setPaypalTxRef('');

      const recipientEmail = profile.notificationEmail || profile.usernameEmail;
      if (recipientEmail) {
        try {
          await fetch('/api/mailer', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              toEmail: recipientEmail,
              businessName: profile.businessName,
              planName: selectedPkgConfig.name,
              amount: numericPrice,
              currency: 'USD',
              transactionId: `PAYPAL-${cleanRef}`,
              expiresAt: nextExpiresAt,
              provider: 'PayPal (Personal)',
            }),
          });
        } catch (emailErr) {
          console.error('Failed to send PayPal receipt email:', emailErr);
        }
      }

      setMessage({
        type: 'success',
        text: `PayPal payment recorded (${cleanRef})! ${selectedPkgConfig.name} plan activated for 1 year (365 days).`,
      });
    } catch (err: any) {
      console.error('PayPal confirmation error:', err);
      setMessage({
        type: 'error',
        text: err?.message || 'Error confirming PayPal payment.',
      });
    } finally {
      setUpdatingPlan(false);
    }
  };

  const handleToggleClosed = (day: string) => {
    setProfile((prev) => ({
      ...prev,
      businessHours: {
        ...prev.businessHours,
        [day]: {
          ...prev.businessHours[day],
          closed: !prev.businessHours[day]?.closed,
        },
      },
    }));
  };

  const handleTimeChange = (day: string, field: 'open' | 'close', value: string) => {
    setProfile((prev) => ({
      ...prev,
      businessHours: {
        ...prev.businessHours,
        [day]: {
          ...prev.businessHours[day],
          [field]: value,
        },
      },
    }));
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setMessage(null);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('No active session.');

      const trimmedName = profile.businessName.trim();
      const nameChanged = trimmedName !== originalBusinessName.trim();

      const nextSlug =
        nameChanged || !profile.slug.trim()
          ? createInitialSlug(trimmedName)
          : profile.slug.trim();

      const payload = {
        name: trimmedName,
        phone: profile.phone.trim() || null,
        slug: nextSlug,
        notification_email: profile.notificationEmail.trim(),
        business_hours: profile.businessHours,
        logo_url: profile.logoUrl.trim() || null,
        header_image_url: profile.headerImageUrl.trim() || null,
        primary_color: profile.primaryColor,
        public_theme: profile.publicTheme,
      };

      let finalId = profile.businessId;
      let finalSlug = nextSlug;

      if (profile.businessId) {
        const { error: updateErr } = await supabase
          .from('businesses')
          .update(payload)
          .eq('id', profile.businessId);

        if (updateErr) throw updateErr;
      } else {
        const { data: existingByOwner } = await supabase
          .from('businesses')
          .select('id, slug')
          .eq('owner_id', user.id)
          .maybeSingle();

        if (existingByOwner) {
          const slugForExisting =
            nameChanged || !existingByOwner.slug
              ? nextSlug
              : existingByOwner.slug;

          const { error: updateOwnerErr } = await supabase
            .from('businesses')
            .update({
              ...payload,
              slug: slugForExisting,
            })
            .eq('id', existingByOwner.id);

          if (updateOwnerErr) throw updateOwnerErr;

          finalId = existingByOwner.id;
          finalSlug = slugForExisting;
        } else {
          const currentTier = profile.selectedPackage || 'starter';
          const { data: insertedBiz, error: insertErr } = await supabase
            .from('businesses')
            .insert([
              {
                owner_id: user.id,
                package_tier: currentTier,
                plan: currentTier,
                subscription_tier: currentTier,
                ...payload,
              },
            ])
            .select('id, slug')
            .single();

          if (insertErr) throw insertErr;

          finalId = insertedBiz?.id || null;
          finalSlug = insertedBiz?.slug || nextSlug;
        }
      }

      setOriginalBusinessName(trimmedName);
      setProfile((prev) => ({
        ...prev,
        businessId: finalId,
        businessName: trimmedName,
        slug: finalSlug,
      }));

      setMessage({
        type: 'success',
        text: nameChanged
          ? `Business name updated and new booking slug generated: ${finalSlug}`
          : 'Profile settings, branding, operating hours, and public theme updated successfully!',
      });
    } catch (err: any) {
      console.error('Save profile error:', err);
      setMessage({ type: 'error', text: err.message || 'Failed to save profile changes.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDowngradeToStarter = async () => {
    const confirmed = window.confirm(
      'Are you sure you want to cancel your paid plan and revert to the free Starter tier?'
    );
    if (!confirmed) return;

    setUpdatingPlan(true);
    setMessage(null);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('No active user session.');

      const matchColumn = profile.businessId ? 'id' : 'owner_id';
      const matchValue = profile.businessId || user.id;

      const { error } = await supabase
        .from('businesses')
        .update({
          package_tier: 'starter',
          plan: 'starter',
          subscription_tier: 'starter',
          subscription_expires_at: null,
          renewal_reminder_sent: false,
        })
        .eq(matchColumn, matchValue);

      if (error) throw error;

      setProfile((prev) => ({ ...prev, selectedPackage: 'starter', subscriptionExpiresAt: null }));
      setMessage({
        type: 'success',
        text: 'Subscription cancelled. Your account has been reverted to the Starter plan.',
      });
    } catch (err: any) {
      console.error('Cancellation error:', err);
      setMessage({ type: 'error', text: err.message || 'Failed to cancel subscription.' });
    } finally {
      setUpdatingPlan(false);
    }
  };

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);

    if (passwords.newPassword.length < 6) {
      setMessage({ type: 'error', text: 'Password must be at least 6 characters long.' });
      return;
    }

    if (passwords.newPassword !== passwords.confirmPassword) {
      setMessage({ type: 'error', text: 'Passwords do not match.' });
      return;
    }

    setUpdatingPassword(true);

    try {
      const { error } = await supabase.auth.updateUser({
        password: passwords.newPassword,
      });

      if (error) throw error;

      setMessage({ type: 'success', text: 'Password updated successfully!' });
      setPasswords({ newPassword: '', confirmPassword: '' });
    } catch (err: any) {
      console.error('Password update error:', err);
      setMessage({ type: 'error', text: err.message || 'Failed to update password.' });
    } finally {
      setUpdatingPassword(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-slate-950 flex items-center justify-center p-4">
        <div className="flex items-center gap-3 text-gray-500 dark:text-slate-400 font-medium">
          <div className="w-5 h-5 border-2 border-purple-600 border-t-transparent rounded-full animate-spin"></div>
          <span>Loading settings...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950 py-10 px-4 sm:px-6 text-slate-900 dark:text-slate-100 font-sans">
      <div className="max-w-3xl mx-auto space-y-8">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white dark:bg-slate-800 p-6 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/60 px-2 py-0.5 rounded border border-purple-200 dark:border-purple-800">
                Account Management
              </span>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100">Account & Settings</h1>
            </div>
            <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">Manage your business information, page customization, operating hours, and security.</p>
          </div>
        </div>

        {message && (
          <div
            className={`p-4 rounded-xl flex items-center gap-3 text-sm font-medium ${
              message.type === 'success'
                ? 'bg-green-50 dark:bg-green-950/60 border border-green-200 dark:border-green-800 text-green-800 dark:text-green-300'
                : 'bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300'
            }`}
          >
            {message.type === 'success' ? (
              <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
            )}
            <span>{message.text}</span>
          </div>
        )}

        {/* SECTION 1: Read-Only Account Identity */}
        <div className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-xl shadow-md border border-gray-100 dark:border-slate-700 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-gray-100 dark:border-slate-700">
            <ShieldAlert className="w-5 h-5 text-purple-600 dark:text-purple-400" />
            <h2 className="text-lg font-bold text-gray-800 dark:text-slate-100">Login Identity</h2>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-wide mb-1">
              Account Email / Username
            </label>
            <div className="relative">
              <input
                type="email"
                value={profile.usernameEmail}
                disabled
                className="w-full p-3 pl-10 border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-900 text-gray-500 dark:text-slate-400 rounded-lg cursor-not-allowed select-none font-medium"
              />
              <Lock className="w-4 h-4 text-gray-400 dark:text-slate-500 absolute left-3 top-3.5" />
            </div>
          </div>
        </div>

        {/* SECTION 2: Subscription & Plan Management with PayPal */}
        <div className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-xl shadow-md border border-gray-100 dark:border-slate-700 space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-slate-700">
            <div className="flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-purple-600 dark:text-purple-400" />
              <h2 className="text-lg font-bold text-gray-800 dark:text-slate-100">
                Subscription Plan (30-Day Free Trial • 1 Year)
              </h2>
            </div>
            <span className="text-xs font-bold uppercase tracking-wider bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300 px-3 py-1 rounded-full border border-purple-200 dark:border-purple-800">
              Active: {profile.selectedPackage.toUpperCase()}
            </span>
          </div>

          {profile.subscriptionExpiresAt && (
            <div className="bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 p-3 rounded-lg text-xs text-purple-900 dark:text-purple-200 flex items-center justify-between">
              <span>Current period expires on: <strong>{new Date(profile.subscriptionExpiresAt).toLocaleDateString('en-US')}</strong></span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {Object.values(PLANS).map((pkg) => {
              const isSelected = targetPlan === pkg.id;
              const isCurrentActive = profile.selectedPackage === pkg.id;

              return (
                <div
                  key={pkg.id}
                  onClick={() => pkg.id !== 'starter' && setTargetPlan(pkg.id as PackageTier)}
                  className={`p-4 rounded-xl border-2 transition-all relative ${
                    isSelected
                      ? 'border-purple-600 bg-purple-50/40 dark:bg-purple-950/40 shadow-sm'
                      : 'border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                  } ${pkg.id !== 'starter' ? 'cursor-pointer' : ''}`}
                >
                  <div className="flex justify-between items-center mb-1">
                    <h3 className="font-bold text-gray-900 dark:text-slate-100">{pkg.name}</h3>
                    <span className="text-xs font-semibold text-purple-600 dark:text-purple-400">{pkg.price}</span>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-slate-400 mb-3">{pkg.description}</p>

                  {isCurrentActive && (
                    <span className="inline-flex items-center text-xs font-semibold text-green-700 dark:text-green-300">
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-green-600" /> Current Plan
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {targetPlan !== 'starter' && (
            <div className="bg-gray-50 dark:bg-slate-900 p-4 rounded-xl border border-gray-200 dark:border-slate-700 space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-xs font-semibold text-gray-700 dark:text-slate-300 uppercase">
                  Pay / Renew {selectedPkgConfig.name} Plan (${numericPrice} USD for 1 year • 365 days)
                </span>
              </div>

              <p className="text-xs text-gray-600 dark:text-slate-400">
                {paypalRecipientEmail
                  ? `Send $${numericPrice} USD to your personal PayPal account (${paypalRecipientEmail}), then enter the transaction reference below to activate the plan.`
                  : `Open PayPal to send $${numericPrice} USD to your personal PayPal account, then enter the transaction reference below to activate the plan.`}
              </p>

              <button
                type="button"
                disabled={updatingPlan}
                onClick={handleOpenPayPal}
                className="w-full py-3 px-4 bg-[#0070ba] hover:bg-[#005ea6] text-white font-semibold rounded-lg transition-colors shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Wallet className="w-4 h-4" />
                <span>
                  Open PayPal — {selectedPkgConfig.name} (${numericPrice} USD)
                </span>
              </button>

              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <input
                  type="text"
                  value={paypalTxRef}
                  onChange={(e) => setPaypalTxRef(e.target.value)}
                  placeholder="Enter PayPal Transaction ID / reference"
                  className="flex-1 p-2.5 border border-gray-300 dark:border-slate-600 rounded-lg text-xs bg-white dark:bg-slate-800 text-gray-800 dark:text-slate-100 focus:ring-2 focus:ring-[#0070ba] placeholder-slate-400"
                />
                <button
                  type="button"
                  disabled={updatingPlan || !paypalTxRef.trim()}
                  onClick={handleConfirmPersonalPayPalPayment}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {updatingPlan ? 'Activating...' : 'Confirm PayPal Payment'}
                </button>
              </div>
            </div>
          )}

          {profile.selectedPackage !== 'starter' && (
            <div className="pt-2 border-t border-gray-100 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-gray-700 dark:text-slate-300">Want to switch back to the free plan?</p>
                <p className="text-xs text-gray-500 dark:text-slate-400">
                  This will move your account to the Starter plan right away.
                </p>
              </div>
              <button
                type="button"
                disabled={updatingPlan}
                onClick={handleDowngradeToStarter}
                className="text-xs px-4 py-2 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 font-semibold rounded-lg transition-colors flex items-center justify-center gap-1 shrink-0 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Downgrade to Starter</span>
              </button>
            </div>
          )}
        </div>

        {/* SECTION 3: Business Details, Branding & Operating Hours */}
        <form onSubmit={handleProfileSave} className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-xl shadow-md border border-gray-100 dark:border-slate-700 space-y-6">
          <div className="flex items-center gap-2 pb-3 border-b border-gray-100 dark:border-slate-700">
            <Building className="w-5 h-5 text-purple-600 dark:text-purple-400" />
            <h2 className="text-lg font-bold text-gray-800 dark:text-slate-100">Business Details & Branding</h2>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase tracking-wide mb-1">
                Business Name
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={profile.businessName}
                  onChange={(e) => setProfile({ ...profile, businessName: e.target.value })}
                  className="w-full p-3 pl-10 border border-gray-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-purple-500 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-medium placeholder-slate-400"
                  placeholder="e.g. Kimba Imperial Barbershop"
                />
                <Building className="w-4 h-4 text-gray-400 dark:text-slate-500 absolute left-3 top-3.5" />
              </div>
            </div>

            {profile.slug && (
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase tracking-wide mb-1">
                  Booking Slug (Auto-updated on Business Name change)
                </label>
                <input
                  type="text"
                  value={profile.slug}
                  disabled
                  className="w-full p-3 border border-gray-200 dark:border-slate-700 bg-gray-100 dark:bg-slate-900 text-gray-500 dark:text-slate-400 rounded-lg cursor-not-allowed font-mono text-sm"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase tracking-wide mb-1">
                Public Phone Number
              </label>
              <div className="relative">
                <input
                  type="tel"
                  value={profile.phone}
                  onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                  className="w-full p-3 pl-10 border border-gray-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-purple-500 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-medium placeholder-slate-400"
                  placeholder="(868) 555-0199"
                />
                <Phone className="w-4 h-4 text-gray-400 dark:text-slate-500 absolute left-3 top-3.5" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase tracking-wide mb-1">
                Notification Email
              </label>
              <div className="relative">
                <input
                  type="email"
                  required
                  value={profile.notificationEmail}
                  onChange={(e) => setProfile({ ...profile, notificationEmail: e.target.value })}
                  className="w-full p-3 pl-10 border border-gray-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-purple-500 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-medium placeholder-slate-400"
                  placeholder="alerts@yourdomain.com"
                />
                <Bell className="w-4 h-4 text-gray-400 dark:text-slate-500 absolute left-3 top-3.5" />
              </div>
            </div>

            {/* BRANDING */}
            <div className="pt-4 border-t border-gray-100 dark:border-slate-700 space-y-4">
              <div className="flex items-center gap-2 mb-1">
                <Palette className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase tracking-wide">
                  Public Page Custom Branding & Theme
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-slate-400 mb-1">
                  Public Booking Page Theme Mode
                </label>
                <div className="grid grid-cols-3 gap-3">
                  {[
                    { id: 'light', label: '☀️ Light', desc: 'Light background' },
                    { id: 'dark', label: '🌙 Dark', desc: 'Dark background' },
                    { id: 'system', label: '💻 System', desc: 'Device preference' },
                  ].map((themeOpt) => (
                    <button
                      key={themeOpt.id}
                      type="button"
                      onClick={() => setProfile({ ...profile, publicTheme: themeOpt.id as any })}
                      className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                        profile.publicTheme === themeOpt.id
                          ? 'border-purple-600 bg-purple-50 dark:bg-purple-950/60 text-purple-900 dark:text-purple-200 font-semibold shadow-sm'
                          : 'border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="text-xs font-bold">{themeOpt.label}</div>
                      <div className="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5">{themeOpt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-slate-400 mb-1">
                  Logo Image URL
                </label>
                <div className="relative">
                  <input
                    type="url"
                    value={profile.logoUrl}
                    onChange={(e) => setProfile({ ...profile, logoUrl: e.target.value })}
                    className="w-full p-3 pl-10 border border-gray-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-purple-500 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-medium placeholder-slate-400"
                    placeholder="https://example.com/logo.png"
                  />
                  <Sparkles className="w-4 h-4 text-gray-400 dark:text-slate-500 absolute left-3 top-3.5" />
                </div>

                {profile.logoUrl.trim() && (
                  <div className="mt-3 p-3 rounded-lg bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700 flex items-center gap-4">
                    <img
                      src={profile.logoUrl.trim()}
                      alt="Logo Preview"
                      className="h-14 w-14 rounded-lg object-contain bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 p-1"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                    <div className="text-xs text-gray-500 dark:text-slate-400">
                      <p className="font-semibold text-gray-700 dark:text-slate-200">Logo Preview</p>
                      <p className="truncate max-w-xs">{profile.logoUrl.trim()}</p>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-slate-400 mb-1">
                  Header Cover Image URL
                </label>
                <div className="relative">
                  <input
                    type="url"
                    value={profile.headerImageUrl}
                    onChange={(e) => setProfile({ ...profile, headerImageUrl: e.target.value })}
                    className="w-full p-3 pl-10 border border-gray-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-purple-500 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-medium placeholder-slate-400"
                    placeholder="https://example.com/banner.jpg"
                  />
                  <Image className="w-4 h-4 text-gray-400 dark:text-slate-500 absolute left-3 top-3.5" />
                </div>

                {profile.headerImageUrl.trim() && (
                  <div className="mt-3 rounded-lg overflow-hidden border border-gray-200 dark:border-slate-700 bg-gray-50 dark:bg-slate-900">
                    <img
                      src={profile.headerImageUrl.trim()}
                      alt="Header Cover Preview"
                      className="w-full h-36 object-cover"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 dark:text-slate-400 mb-1">
                  Primary Brand Accent Color
                </label>
                <div className="flex items-center space-x-3">
                  <input
                    type="color"
                    value={profile.primaryColor}
                    onChange={(e) => setProfile({ ...profile, primaryColor: e.target.value })}
                    className="h-10 w-20 cursor-pointer rounded-lg border border-gray-300 dark:border-slate-600 p-1 bg-white dark:bg-slate-900"
                  />
                  <span className="text-gray-600 dark:text-slate-400 font-mono text-sm">{profile.primaryColor}</span>
                </div>
              </div>
            </div>

            {/* Operating Hours */}
            <div className="pt-4 border-t border-gray-100 dark:border-slate-700">
              <div className="flex items-center gap-2 mb-2">
                <Clock className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase tracking-wide">
                  Business Operating Hours
                </label>
              </div>

              <div className="space-y-3 bg-gray-50 dark:bg-slate-900 p-4 rounded-xl border border-gray-200 dark:border-slate-700">
                {DAYS.map((day) => {
                  const dayConfig = profile.businessHours[day] || { open: '09:00', close: '17:00', closed: false };

                  return (
                    <div
                      key={day}
                      className="flex flex-col sm:flex-row sm:items-center justify-between p-2.5 rounded-lg bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 gap-2 sm:gap-0"
                    >
                      <span className="capitalize font-semibold text-sm text-gray-700 dark:text-slate-300 w-28">
                        {day}
                      </span>

                      <div className="flex items-center space-x-4">
                        <label className="flex items-center space-x-2 text-xs font-medium text-gray-600 dark:text-slate-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={dayConfig.closed}
                            onChange={() => handleToggleClosed(day)}
                            className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4"
                          />
                          <span>Closed</span>
                        </label>

                        {!dayConfig.closed && (
                          <div className="flex items-center space-x-2 text-xs">
                            <input
                              type="time"
                              value={dayConfig.open}
                              onChange={(e) => handleTimeChange(day, 'open', e.target.value)}
                              className="p-1.5 border border-gray-300 dark:border-slate-600 rounded-lg text-gray-800 dark:text-slate-100 font-medium focus:ring-2 focus:ring-purple-500 bg-white dark:bg-slate-900"
                            />
                            <span className="text-gray-400 font-medium">to</span>
                            <input
                              type="time"
                              value={dayConfig.close}
                              onChange={(e) => handleTimeChange(day, 'close', e.target.value)}
                              className="p-1.5 border border-gray-300 dark:border-slate-600 rounded-lg text-gray-800 dark:text-slate-100 font-medium focus:ring-2 focus:ring-purple-500 bg-white dark:bg-slate-900"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="w-full sm:w-auto px-6 py-3 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-lg transition-colors shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{savingProfile ? 'Saving Changes...' : 'Save Profile Changes'}</span>
          </button>
        </form>

        {/* SECTION 4: Change Password */}
        <form onSubmit={handlePasswordUpdate} className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-xl shadow-md border border-gray-100 dark:border-slate-700 space-y-6">
          <div className="flex items-center gap-2 pb-3 border-b border-gray-100 dark:border-slate-700">
            <KeyRound className="w-5 h-5 text-purple-600 dark:text-purple-400" />
            <h2 className="text-lg font-bold text-gray-800 dark:text-slate-100">Security & Password</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase tracking-wide mb-1">
                New Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={passwords.newPassword}
                onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
                className="w-full p-3 border border-gray-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-purple-500 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-medium placeholder-slate-400"
                placeholder="••••••••"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase tracking-wide mb-1">
                Confirm New Password
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={passwords.confirmPassword}
                onChange={(e) => setPasswords({ ...passwords, confirmPassword: e.target.value })}
                className="w-full p-3 border border-gray-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-purple-500 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-medium placeholder-slate-400"
                placeholder="••••••••"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={updatingPassword || !passwords.newPassword}
            className="w-full sm:w-auto px-6 py-3 bg-purple-700 hover:bg-purple-800 text-white font-semibold rounded-lg transition-colors shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            <span>{updatingPassword ? 'Updating Password...' : 'Update Password'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};

export default ProfilePage;