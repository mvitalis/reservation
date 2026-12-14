import React, { useState, useEffect, useCallback } from 'react';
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
  Image as ImageIcon,
  Upload,
  Trash2,
  Loader2,
} from 'lucide-react';

interface DaySchedule {
  open: string;
  close: string;
  closed: boolean;
}

interface BusinessHours {
  [day: string]: DaySchedule;
}

type ProfileSectionId = 'identity' | 'business' | 'subscription' | 'security';

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const BRANDING_BUCKET = 'business-branding';
const MAX_IMAGE_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'];

const DEFAULT_HOURS: BusinessHours = {
  monday: { open: '09:00', close: '17:00', closed: false },
  tuesday: { open: '09:00', close: '17:00', closed: false },
  wednesday: { open: '09:00', close: '17:00', closed: false },
  thursday: { open: '09:00', close: '17:00', closed: false },
  friday: { open: '09:00', close: '17:00', closed: false },
  saturday: { open: '10:00', close: '15:00', closed: false },
  sunday: { open: '00:00', close: '00:00', closed: true },
};

const NAV_SECTIONS: {
  id: ProfileSectionId;
  label: string;
  subtitle?: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'identity',
    label: 'Login Identity',
    icon: ShieldAlert,
  },
  {
    id: 'business',
    label: 'Business Details & Branding',
    icon: Building,
  },
  {
    id: 'subscription',
    label: 'Subscription Plan',
    icon: CreditCard,
  },
  {
    id: 'security',
    label: 'Security & Password',
    icon: KeyRound,
  },
];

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

async function extractEdgeFunctionError(error: any, fallbackData: any): Promise<string> {
  if (fallbackData?.error) {
    return typeof fallbackData.details === 'string'
      ? `${fallbackData.error}: ${fallbackData.details}`
      : fallbackData.error;
  }

  if (error && 'context' in error && error.context && typeof error.context.json === 'function') {
    try {
      const errBody = await error.context.json();
      if (errBody?.error) {
        const extra = errBody?.details ? ` (${JSON.stringify(errBody.details)})` : '';
        return `${errBody.error}${extra}`;
      }
    } catch {
      // Ignore non-JSON error body
    }
  }

  return error?.message || 'Unexpected error while communicating with the server.';
}

async function uploadBusinessAsset(
  file: File,
  userId: string,
  kind: 'logo' | 'header'
): Promise<string> {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error('Please upload a valid JPG, PNG, WebP, or SVG image.');
  }

  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    throw new Error('Image size must be 2 MB or smaller.');
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
  const filePath = `${userId}/${kind}-${Date.now()}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(BRANDING_BUCKET)
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: true,
    });

  if (uploadError) {
    throw new Error(uploadError.message);
  }

  const { data } = supabase.storage.from(BRANDING_BUCKET).getPublicUrl(filePath);
  return data.publicUrl;
}

export const ProfilePage: React.FC = () => {
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState<ProfileSectionId>('identity');
  const [loading, setLoading] = useState<boolean>(true);
  const [savingProfile, setSavingProfile] = useState<boolean>(false);
  const [updatingPassword, setUpdatingPassword] = useState<boolean>(false);
  const [updatingPlan, setUpdatingPlan] = useState<boolean>(false);
  const [uploadingLogo, setUploadingLogo] = useState<boolean>(false);
  const [uploadingHeader, setUploadingHeader] = useState<boolean>(false);

  const [targetPlan, setTargetPlan] = useState<PackageTier>('pro');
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

    const sectionParam = params.get('section') as ProfileSectionId | null;
    if (
      sectionParam === 'identity' ||
      sectionParam === 'subscription' ||
      sectionParam === 'business' ||
      sectionParam === 'security'
    ) {
      setActiveSection(sectionParam);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    const fetchUserData = async () => {
      setLoading(true);
      setMessage(null);

      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          if (isMounted) {
            setLoading(false);
            navigate('/login', { replace: true });
          }
          return;
        }

        let { data: business, error: bizError } = await supabase
          .from('businesses')
          .select(
            'id, name, phone, slug, notification_email, package_tier, subscription_expires_at, business_hours, logo_url, header_image_url, primary_color, public_theme'
          )
          .eq('owner_id', user.id)
          .maybeSingle();

        if (bizError) {
          console.error('Error fetching business info by owner_id:', bizError);
        }

        if (!business) {
          const { data: byIdBiz, error: byIdErr } = await supabase
            .from('businesses')
            .select(
              'id, name, phone, slug, notification_email, package_tier, subscription_expires_at, business_hours, logo_url, header_image_url, primary_color, public_theme'
            )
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

        const userPackage = (business?.package_tier ||
          user.user_metadata?.selected_package ||
          'starter') as PackageTier;
        const resolvedName = business?.name || user.user_metadata?.business_name || '';
        const resolvedSlug =
          business?.slug ||
          (typeof user.user_metadata?.slug === 'string' ? user.user_metadata.slug : '') ||
          '';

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
          setActiveSection('subscription');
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

  const handleWiPayReturn = useCallback(async () => {
    const params = new URLSearchParams(window.location.search);
    const status = params.get('status');
    const transactionId = params.get('transaction_id');
    const orderId = params.get('order_id');
    const total = params.get('total');
    const hash = params.get('hash');
    const returnedPlan = params.get('plan') as PackageTier | null;

    if (!status && !transactionId && !orderId) return;

    setActiveSection('subscription');
    window.history.replaceState({}, '', window.location.pathname);

    if (!status || status.toLowerCase() !== 'success') {
      setMessage({
        type: 'error',
        text: 'WiPay payment was not completed or was cancelled.',
      });
      return;
    }

    setUpdatingPlan(true);
    setMessage(null);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        throw new Error('Session expired. Please sign in again to confirm your payment.');
      }

      const planToActivate =
        returnedPlan && (returnedPlan === 'pro' || returnedPlan === 'business')
          ? returnedPlan
          : targetPlan;

      const { data: result, error } = await supabase.functions.invoke('wipay-order', {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
        body: {
          action: 'verify',
          status,
          transactionId,
          orderId,
          total,
          hash,
          planId: planToActivate,
          businessId: profile.businessId,
        },
      });

      if (error || !result?.success) {
        const detailMsg = await extractEdgeFunctionError(error, result);
        throw new Error(detailMsg);
      }

      const activatedTier = (result.packageTier || planToActivate) as PackageTier;
      const nextExpiresAt =
        result.subscriptionExpiresAt ||
        new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();

      setProfile((prev) => ({
        ...prev,
        selectedPackage: activatedTier,
        subscriptionExpiresAt: nextExpiresAt,
      }));

      const recipientEmail = profile.usernameEmail || profile.notificationEmail;
      const paidPlanConfig = PLANS[activatedTier] || PLANS[targetPlan] || PLANS.pro;
      const parsedPlanAmount = parseFloat(paidPlanConfig.price.replace(/[^0-9.]/g, ''));
      const fallbackAmount =
        Number.isFinite(parsedPlanAmount) && parsedPlanAmount > 0
          ? parsedPlanAmount.toFixed(2)
          : '19.00';

      if (recipientEmail) {
        try {
          await fetch('/api/mailer', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              toEmail: recipientEmail,
              businessName: profile.businessName,
              planName: paidPlanConfig.name,
              amount: total || fallbackAmount,
              currency: 'USD',
              transactionId: result.transactionId || transactionId,
              expiresAt: nextExpiresAt,
              provider: 'WiPay',
            }),
          });
        } catch (emailErr) {
          console.error('Failed to send subscription receipt email:', emailErr);
        }
      }

      setMessage({
        type: 'success',
        text: 'WiPay payment confirmed! Your plan has been activated/extended for 1 year (365 days), and a receipt has been sent to your email.',
      });
    } catch (err: any) {
      console.error('WiPay return verification error:', err);
      setMessage({
        type: 'error',
        text: err?.message || 'Payment could not be verified.',
      });
    } finally {
      setUpdatingPlan(false);
    }
  }, [
    profile.businessId,
    profile.businessName,
    profile.notificationEmail,
    profile.usernameEmail,
    targetPlan,
  ]);

  useEffect(() => {
    if (!loading) {
      handleWiPayReturn();
    }
  }, [loading, handleWiPayReturn]);

  const handleWiPayCheckout = async () => {
    if (targetPlan === 'starter') return;

    setUpdatingPlan(true);
    setMessage(null);

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        throw new Error('No active session found. Please sign in again.');
      }

      const returnUrl = `${window.location.origin}${window.location.pathname}?plan=${targetPlan}`;

      const { data, error } = await supabase.functions.invoke('wipay-order', {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
        body: {
          action: 'create',
          planId: targetPlan,
          businessId: profile.businessId,
          returnUrl,
        },
      });

      if (error || !data?.url) {
        const detailMsg = await extractEdgeFunctionError(error, data);
        throw new Error(detailMsg);
      }

      window.location.href = data.url;
    } catch (err: any) {
      console.error('WiPay checkout error:', err);
      setMessage({
        type: 'error',
        text: err?.message || 'Error redirecting to WiPay.',
      });
      setUpdatingPlan(false);
    }
  };

  const handleImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'logo' | 'header'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const setUploading = kind === 'logo' ? setUploadingLogo : setUploadingHeader;
    const stateField = kind === 'logo' ? 'logoUrl' : 'headerImageUrl';
    const dbColumn = kind === 'logo' ? 'logo_url' : 'header_image_url';

    setUploading(true);
    setMessage(null);

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        throw new Error('No active session. Please sign in again.');
      }

      const publicUrl = await uploadBusinessAsset(file, user.id, kind);

      setProfile((prev) => ({
        ...prev,
        [stateField]: publicUrl,
      }));

      if (profile.businessId) {
        const { error: updateErr } = await supabase
          .from('businesses')
          .update({ [dbColumn]: publicUrl })
          .eq('id', profile.businessId);

        if (updateErr) throw updateErr;
      }

      setMessage({
        type: 'success',
        text:
          kind === 'logo'
            ? 'Business logo uploaded successfully!'
            : 'Header cover image uploaded successfully!',
      });
    } catch (err: any) {
      console.error(`Error uploading ${kind} image:`, err);
      setMessage({
        type: 'error',
        text: err?.message || 'Failed to upload image.',
      });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleClearImage = async (kind: 'logo' | 'header') => {
    const stateField = kind === 'logo' ? 'logoUrl' : 'headerImageUrl';
    const dbColumn = kind === 'logo' ? 'logo_url' : 'header_image_url';

    setProfile((prev) => ({
      ...prev,
      [stateField]: '',
    }));

    if (profile.businessId) {
      try {
        const { error } = await supabase
          .from('businesses')
          .update({ [dbColumn]: null })
          .eq('id', profile.businessId);
        if (error) throw error;
      } catch (err: any) {
        console.error(`Error clearing ${kind} image:`, err);
      }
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
      const {
        data: { user },
      } = await supabase.auth.getUser();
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
            nameChanged || !existingByOwner.slug ? nextSlug : existingByOwner.slug;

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
      const {
        data: { user },
      } = await supabase.auth.getUser();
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

  const selectedPkgConfig = PLANS[targetPlan] || PLANS['pro'];
  const parsedAmount = parseFloat(selectedPkgConfig.price.replace(/[^0-9.]/g, ''));
  const numericPrice =
    Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount.toFixed(2) : '19.00';

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950 py-10 px-4 sm:px-6 text-slate-900 dark:text-slate-100 font-sans">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Top Header Card */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white dark:bg-slate-800 p-6 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/60 px-2 py-0.5 rounded border border-purple-200 dark:border-purple-800">
                Account Management
              </span>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-slate-100">
                Account &amp; Settings
              </h1>
            </div>
            <p className="text-sm text-gray-500 dark:text-slate-400 mt-1">
              Manage your business information, page customization, operating hours, and security.
            </p>
          </div>
        </div>

        {/* Feedback Banner */}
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

        {/* Two-Column Layout: Left Sidebar Menu + Active Section Content */}
        <div className="grid grid-cols-1 md:grid-cols-[260px_minmax(0,1fr)] gap-6 items-start">
          <nav
            aria-label="Profile settings sections"
            className="bg-white dark:bg-slate-800 p-2.5 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 flex md:flex-col gap-1.5 overflow-x-auto"
          >
            {NAV_SECTIONS.map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMessage(null);
                    setActiveSection(item.id);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full md:w-full shrink-0 md:shrink text-left px-3.5 py-2.5 rounded-lg transition-all flex items-start gap-3 cursor-pointer ${
                    isActive
                      ? 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-semibold shadow-2xs'
                      : 'text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700/60 border border-transparent font-medium'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      isActive
                        ? 'text-purple-600 dark:text-purple-400'
                        : 'text-gray-400 dark:text-slate-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-sm leading-snug">{item.label}</div>
                    {item.subtitle && (
                      <div className="text-[11px] font-normal text-gray-500 dark:text-slate-400 mt-0.5 leading-tight">
                        {item.subtitle}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </nav>

          <div className="min-w-0">
            {/* SECTION 1: Read-Only Account Identity */}
            {activeSection === 'identity' && (
              <div className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-xl shadow-md border border-gray-100 dark:border-slate-700 space-y-4">
                <div className="flex items-center gap-2 pb-3 border-b border-gray-100 dark:border-slate-700">
                  <ShieldAlert className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                  <h2 className="text-lg font-bold text-gray-800 dark:text-slate-100">
                    Login Identity
                  </h2>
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
            )}

            {/* SECTION 2: Subscription & Plan Management with WiPay */}
            {activeSection === 'subscription' && (
              <div className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-xl shadow-md border border-gray-100 dark:border-slate-700 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100 dark:border-slate-700">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                    <h2 className="text-lg font-bold text-gray-800 dark:text-slate-100">
                      Subscription Plan
                    </h2>
                  </div>
                  <span className="text-xs font-bold uppercase tracking-wider bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300 px-3 py-1 rounded-full border border-purple-200 dark:border-purple-800">
                    Active: {profile.selectedPackage.toUpperCase()}
                  </span>
                </div>

                {profile.subscriptionExpiresAt && (
                  <div className="bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 p-3 rounded-lg text-xs text-purple-900 dark:text-purple-200 flex items-center justify-between">
                    <span>
                      Current period expires on:{' '}
                      <strong>
                        {new Date(profile.subscriptionExpiresAt).toLocaleDateString('en-US')}
                      </strong>
                    </span>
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
                          <span className="text-xs font-semibold text-purple-600 dark:text-purple-400">
                            {pkg.price}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500 dark:text-slate-400 mb-3">
                          {pkg.description}
                        </p>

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
                        Pay / Renew {selectedPkgConfig.name} Plan (${numericPrice} USD for 1 year •
                        365 days)
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={updatingPlan}
                      onClick={handleWiPayCheckout}
                      className="w-full py-3 px-4 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-lg transition-colors shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>
                        {updatingPlan
                          ? 'Redirecting to WiPay...'
                          : `Pay with WiPay — ${selectedPkgConfig.name} ($${numericPrice} USD)`}
                      </span>
                    </button>
                  </div>
                )}

                {profile.selectedPackage !== 'starter' && (
                  <div className="pt-2 border-t border-gray-100 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium text-gray-700 dark:text-slate-300">
                        Want to switch back to the free plan?
                      </p>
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
            )}

            {/* SECTION 3: Business Details, Branding & Operating Hours */}
            {activeSection === 'business' && (
              <form
                onSubmit={handleProfileSave}
                className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-xl shadow-md border border-gray-100 dark:border-slate-700 space-y-6"
              >
                <div className="flex items-center gap-2 pb-3 border-b border-gray-100 dark:border-slate-700">
                  <Building className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                  <h2 className="text-lg font-bold text-gray-800 dark:text-slate-100">
                    Business Details &amp; Branding
                  </h2>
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
                        onChange={(e) =>
                          setProfile({ ...profile, notificationEmail: e.target.value })
                        }
                        className="w-full p-3 pl-10 border border-gray-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-purple-500 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-medium placeholder-slate-400"
                        placeholder="alerts@yourdomain.com"
                      />
                      <Bell className="w-4 h-4 text-gray-400 dark:text-slate-500 absolute left-3 top-3.5" />
                    </div>
                  </div>

                  {/* BRANDING */}
                  <div className="pt-4 border-t border-gray-100 dark:border-slate-700 space-y-5">
                    <div className="flex items-center gap-2 mb-1">
                      <Palette className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                      <label className="block text-xs font-semibold text-gray-600 dark:text-slate-400 uppercase tracking-wide">
                        Public Page Custom Branding &amp; Theme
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
                            onClick={() =>
                              setProfile({ ...profile, publicTheme: themeOpt.id as any })
                            }
                            className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                              profile.publicTheme === themeOpt.id
                                ? 'border-purple-600 bg-purple-50 dark:bg-purple-950/60 text-purple-900 dark:text-purple-200 font-semibold shadow-sm'
                                : 'border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="text-xs font-bold">{themeOpt.label}</div>
                            <div className="text-[10px] text-gray-500 dark:text-slate-400 mt-0.5">
                              {themeOpt.desc}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Business Logo Upload */}
                    <div className="space-y-2">
                      <label className="block text-xs font-medium text-gray-600 dark:text-slate-400">
                        Business Logo Image
                      </label>
                      <p className="text-[11px] text-gray-500 dark:text-slate-400">
                        Upload a square logo (PNG, JPG, WebP, or SVG • max 2 MB). Saved to{' '}
                        <code className="font-mono">logo_url</code>.
                      </p>

                      <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-xl bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
                        <div className="w-16 h-16 rounded-xl bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                          {profile.logoUrl.trim() ? (
                            <img
                              src={profile.logoUrl.trim()}
                              alt="Business Logo Preview"
                              className="w-full h-full object-contain p-1"
                            />
                          ) : (
                            <ImageIcon className="w-6 h-6 text-gray-400 dark:text-slate-500" />
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold cursor-pointer transition-colors">
                            {uploadingLogo ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Uploading Logo...</span>
                              </>
                            ) : (
                              <>
                                <Upload className="w-4 h-4" />
                                <span>{profile.logoUrl ? 'Replace Logo' : 'Upload Logo'}</span>
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/svg+xml"
                              disabled={uploadingLogo}
                              onChange={(e) => handleImageFileChange(e, 'logo')}
                              className="hidden"
                            />
                          </label>

                          {profile.logoUrl.trim() && (
                            <button
                              type="button"
                              onClick={() => handleClearImage('logo')}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Header Cover Image Upload */}
                    <div className="space-y-2">
                      <label className="block text-xs font-medium text-gray-600 dark:text-slate-400">
                        Header Cover Image
                      </label>
                      <p className="text-[11px] text-gray-500 dark:text-slate-400">
                        Upload a wide banner for your public booking page (PNG, JPG, or WebP • max 2
                        MB). Saved to <code className="font-mono">header_image_url</code>.
                      </p>

                      <div className="space-y-3 p-3.5 rounded-xl bg-gray-50 dark:bg-slate-900 border border-gray-200 dark:border-slate-700">
                        <div className="w-full h-36 rounded-lg bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 overflow-hidden flex items-center justify-center">
                          {profile.headerImageUrl.trim() ? (
                            <img
                              src={profile.headerImageUrl.trim()}
                              alt="Header Cover Preview"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="flex items-center gap-2 text-xs text-gray-400 dark:text-slate-500">
                              <ImageIcon className="w-5 h-5" />
                              <span>No header cover image uploaded yet</span>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5">
                          <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold cursor-pointer transition-colors">
                            {uploadingHeader ? (
                              <>
                                <Loader2 className="w-4 h-4 animate-spin" />
                                <span>Uploading Banner...</span>
                              </>
                            ) : (
                              <>
                                <Upload className="w-4 h-4" />
                                <span>
                                  {profile.headerImageUrl
                                    ? 'Replace Header Image'
                                    : 'Upload Header Image'}
                                </span>
                              </>
                            )}
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp"
                              disabled={uploadingHeader}
                              onChange={(e) => handleImageFileChange(e, 'header')}
                              className="hidden"
                            />
                          </label>

                          {profile.headerImageUrl.trim() && (
                            <button
                              type="button"
                              onClick={() => handleClearImage('header')}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 text-xs font-semibold transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      </div>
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
                        <span className="text-gray-600 dark:text-slate-400 font-mono text-sm">
                          {profile.primaryColor}
                        </span>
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
                        const dayConfig = profile.businessHours[day] || {
                          open: '09:00',
                          close: '17:00',
                          closed: false,
                        };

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
                  disabled={savingProfile || uploadingLogo || uploadingHeader}
                  className="w-full sm:w-auto px-6 py-3 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-lg transition-colors shadow-md flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingProfile ? 'Saving Changes...' : 'Save Profile Changes'}</span>
                </button>
              </form>
            )}

            {/* SECTION 4: Change Password */}
            {activeSection === 'security' && (
              <form
                onSubmit={handlePasswordUpdate}
                className="bg-white dark:bg-slate-800 p-6 sm:p-8 rounded-xl shadow-md border border-gray-100 dark:border-slate-700 space-y-6"
              >
                <div className="flex items-center gap-2 pb-3 border-b border-gray-100 dark:border-slate-700">
                  <KeyRound className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                  <h2 className="text-lg font-bold text-gray-800 dark:text-slate-100">
                    Security &amp; Password
                  </h2>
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
                      onChange={(e) =>
                        setPasswords({ ...passwords, confirmPassword: e.target.value })
                      }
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
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProfilePage;