import React, { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, Eye, EyeOff } from 'lucide-react';
import { supabase } from './supabaseClient';
import { PLANS, type PlanId as PackageTier } from './plans';

const ENABLE_SPOTIFY_LOGIN = false;
const ENABLE_FACEBOOK_LOGIN = false;
const ENABLE_LINKEDIN_LOGIN = false;

type SocialProvider = 'google' | 'spotify' | 'linkedin' | 'microsoft' | 'facebook';

export function buildSlugWithRandom(businessName?: string | null, nameChars = 16): string {
  const cleaned = (businessName ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const basePart = (cleaned || 'biz').slice(0, nameChars).replace(/-+$/g, '') || 'biz';
  const randomPart = Math.random().toString(36).substring(2, 8);

  return `${basePart}-${randomPart}`;
}

export const ClientLogin: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [isSignUp, setIsSignUp] = useState(false);
  const [selectedPackage, setSelectedPackage] = useState<PackageTier>('pro');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [businessName, setBusinessName] = useState('');

  // Forgot password state
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetStatus, setResetStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    const hadDark = root.classList.contains('dark');
    root.classList.remove('dark');

    return () => {
      if (hadDark) root.classList.add('dark');
    };
  }, []);

  useEffect(() => {
    const oauthError = searchParams.get('error');
    const oauthErrorCode = searchParams.get('error_code');
    const oauthErrorDesc = searchParams.get('error_description');

    if (oauthError || oauthErrorCode || oauthErrorDesc) {
      try {
        sessionStorage.setItem(
          'oauth_last_error',
          JSON.stringify({
            timestamp: new Date().toISOString(),
            fullUrl: window.location.href,
            error: oauthError,
            error_code: oauthErrorCode,
            error_description: oauthErrorDesc,
          })
        );
      } catch {
        // Ignorar errores de almacenamiento en modo restringido
      }

      if (oauthError === 'access_denied') {
        setErrorMsg('Sign-in was cancelled. You can try again whenever you are ready.');
      } else {
        setErrorMsg(
          decodeURIComponent((oauthErrorDesc || oauthError || '').replace(/\+/g, ' '))
        );
      }

      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('error');
      nextParams.delete('error_code');
      nextParams.delete('error_description');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const modeParam = searchParams.get('mode');
    const emailParam = searchParams.get('email');
    const planParam = searchParams.get('plan');

    if (modeParam === 'signup' || modeParam === 'register' || emailParam || planParam) {
      setIsSignUp(true);
      setShowForgotPassword(false);
    }

    if (emailParam) {
      setEmail(emailParam.trim());
    }

    if (planParam && Object.prototype.hasOwnProperty.call(PLANS, planParam)) {
      setSelectedPackage(planParam as PackageTier);
    }
  }, [searchParams]);

  useEffect(() => {
    let isMounted = true;

    const redirectAuthenticatedUser = async (userId: string) => {
      try {
        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('role')
          .eq('id', userId)
          .maybeSingle();

        if (profileError && profileError.code !== 'PGRST116') {
          console.error('Error fetching profile role:', profileError);
        }

        if (!isMounted) return;

        if (profile?.role === 'super_admin') {
          navigate('/super-admin', { replace: true });
        } else {
          navigate('/admin', { replace: true });
        }
      } catch {
        if (isMounted) {
          navigate('/admin', { replace: true });
        }
      }
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        redirectAuthenticatedUser(session.user.id);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && session?.user) {
        redirectAuthenticatedUser(session.user.id);
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [navigate]);

  const activePkg = PLANS[selectedPackage] || PLANS['pro'];
  const packageList = Object.values(PLANS);

  const generatedSlug = useMemo(() => buildSlugWithRandom(businessName), [businessName]);

  const getOriginUrl = () => {
    const envUrl = import.meta.env.VITE_BASE_URL;
    if (envUrl && /^https?:\/\//i.test(envUrl)) {
      return envUrl.replace(/\/+$/, '');
    }
    return window.location.origin.replace(/\/+$/, '');
  };

  const handleToggleForgotPassword = () => {
    setResetStatus(null);
    if (!showForgotPassword && email.trim()) {
      setResetEmail(email.trim());
    }
    setShowForgotPassword((prev) => !prev);
  };

  const handlePasswordResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetLoading(true);
    setResetStatus(null);

    try {
      const originUrl = getOriginUrl();
      const response = await fetch('/api/auth/request-password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: resetEmail.trim(),
          redirectTo: `${originUrl}/reset-password`,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Could not send reset email. Please try again later.');
      }

      setResetStatus({
        type: 'success',
        text: data.message || 'If an account exists for that email, a password reset link has been sent. Please check your inbox and spam folder.',
      });
    } catch (err: any) {
      setResetStatus({
        type: 'error',
        text: err?.message || 'Could not send reset email. Please try again later.',
      });
    } finally {
      setResetLoading(false);
    }
  };

  const registerUserViaApi = async () => {
    const { maxServices, allowCustomSlug, allowSmsReminders, allowMultipleLocations } = activePkg.limits;
    const originUrl = getOriginUrl();

    const response = await fetch('/api/mailer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        password,
        redirectTo: `${originUrl}/admin`,
        userMetadata: {
          full_name: fullName,
          package_tier: selectedPackage,
          business_name: businessName,
          slug: allowCustomSlug ? generatedSlug : null,
          max_services: maxServices,
          allow_custom_slug: allowCustomSlug,
          allow_sms_reminders: allowSmsReminders,
          allow_multiple_locations: allowMultipleLocations,
        },
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || 'Could not complete account registration.');
    }

    return result;
  };

  const handleSignInOrFreeSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      if (isSignUp) {
        await registerUserViaApi();

        setSuccessMsg(
          `Account created! We sent a verification email to ${email}. Please check your inbox (or spam folder) and click the link to activate your account.`
        );
        setIsSignUp(false);
        setPassword('');
        setShowPassword(false);
      } else {
        const { data: authData, error: signInError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (signInError) throw signInError;

        if (authData.user) {
          const { data: profile, error: profileError } = await supabase
            .from('profiles')
            .select('role')
            .eq('id', authData.user.id)
            .maybeSingle();

          if (profileError && profileError.code !== 'PGRST116') {
            console.error('Error fetching profile role:', profileError);
          }

          if (profile?.role === 'super_admin') {
            navigate('/super-admin', { replace: true });
          } else {
            navigate('/admin', { replace: true });
          }
        }
      }
    } catch (err: any) {
      if (err.message?.toLowerCase().includes('email not confirmed')) {
        setErrorMsg('Your email address has not been confirmed yet. Please check your inbox and click the verification link.');
      } else {
        setErrorMsg(err.message || 'An unexpected error occurred.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSocialLogin = async (provider: SocialProvider) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const originUrl = getOriginUrl();

    const providerMap: Record<
      SocialProvider,
      {
        supabaseProvider: 'google' | 'spotify' | 'linkedin_oidc' | 'azure' | 'facebook';
        label: string;
        scopes?: string;
      }
    > = {
      google: { supabaseProvider: 'google', label: 'Google' },
      spotify: { supabaseProvider: 'spotify', label: 'Spotify', scopes: 'user-read-email' },
      linkedin: { supabaseProvider: 'linkedin_oidc', label: 'LinkedIn' },
      microsoft: { supabaseProvider: 'azure', label: 'Microsoft', scopes: 'email profile openid' },
      facebook: { supabaseProvider: 'facebook', label: 'Facebook', scopes: 'email,public_profile' },
    };

    const config = providerMap[provider];

    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: config.supabaseProvider,
        options: {
          redirectTo: `${originUrl}/admin`,
          ...(config.scopes ? { scopes: config.scopes } : {}),
        },
      });
      if (error) throw error;
    } catch (err: any) {
      setErrorMsg(err.message || `Error connecting with ${config.label}.`);
    }
  };

  return (
    <div className="light-theme w-full min-h-screen overflow-x-hidden bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 text-slate-900">
      <div className="sm:mx-auto sm:w-full sm:max-w-3xl">
        <div className="flex items-center justify-between mb-6">
          <a
            href="https://appointmentprott.netlify.app/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-600 hover:text-purple-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Main Site</span>
          </a>

          <Link to="/" className="inline-flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-lg bg-purple-600 text-white flex items-center justify-center shadow-xs">
              <CalendarCheck className="w-5 h-5" />
            </span>
            <span className="text-lg font-extrabold tracking-tight text-slate-900">
              Appointment Pro
            </span>
          </Link>
        </div>

        <h2 className="text-center text-3xl font-extrabold text-slate-900">
          {isSignUp ? 'Create your Appointment Pro account' : 'Sign in to Appointment Pro'}
        </h2>
        <p className="mt-2 text-center text-sm text-slate-600">
          {isSignUp ? 'Already have an account? ' : "Don't have an account yet? "}
          <button
            type="button"
            onClick={() => {
              setIsSignUp(!isSignUp);
              setShowForgotPassword(false);
              setShowPassword(false);
              setErrorMsg(null);
              setSuccessMsg(null);
            }}
            className="font-medium text-purple-600 hover:text-purple-500 underline focus:outline-none cursor-pointer"
          >
            {isSignUp ? 'Sign In' : 'Sign Up'}
          </button>
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-3xl">
        <div className="bg-white py-8 px-6 shadow sm:rounded-lg sm:px-10 border border-slate-200">
          {successMsg && (
            <div className="mb-6 p-4 bg-green-50 border-l-4 border-green-500 text-green-800 text-sm rounded font-medium">
              {successMsg}
            </div>
          )}

          {errorMsg && (
            <div className="mb-6 p-4 bg-red-50 border-l-4 border-red-500 text-red-700 text-sm rounded">
              {errorMsg}
            </div>
          )}

          <div className="space-y-3 mb-6">
            <button
              type="button"
              onClick={() => handleSocialLogin('google')}
              className="w-full flex items-center justify-center gap-3 py-2.5 px-4 border border-slate-300 rounded-md bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer shadow-sm"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
              </svg>
              Continue with Google
            </button>

            {ENABLE_SPOTIFY_LOGIN && (
              <button
                type="button"
                onClick={() => handleSocialLogin('spotify')}
                className="w-full flex items-center justify-center gap-3 py-2.5 px-4 border border-transparent rounded-md bg-[#1DB954] text-white text-sm font-medium hover:bg-[#1aa34a] transition-colors cursor-pointer shadow-sm"
              >
                <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
                </svg>
                Continue with Spotify
              </button>
            )}

            {ENABLE_LINKEDIN_LOGIN && (
              <button
                type="button"
                onClick={() => handleSocialLogin('linkedin')}
                className="w-full flex items-center justify-center gap-3 py-2.5 px-4 border border-transparent rounded-md bg-[#0A66C2] text-white text-sm font-medium hover:bg-[#004182] transition-colors cursor-pointer shadow-sm"
              >
                <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                  <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
                </svg>
                Continue with LinkedIn
              </button>
            )}
            {ENABLE_FACEBOOK_LOGIN && (
              <button
                type="button"
                onClick={() => handleSocialLogin('facebook')}
                className="w-full flex items-center justify-center gap-3 py-2.5 px-4 border border-transparent rounded-md bg-[#1877F2] text-white text-sm font-medium hover:bg-[#166fe5] transition-colors cursor-pointer shadow-sm"
              >
                <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                </svg>
                Continue with Facebook
              </button>
            )}
          </div>

          <div className="flex items-center my-6">
            <div className="flex-grow border-t border-slate-200"></div>
            <span className="flex-shrink mx-3 text-xs text-slate-400 uppercase font-semibold">Or with email</span>
            <div className="flex-grow border-t border-slate-200"></div>
          </div>

          <form onSubmit={handleSignInOrFreeSignUp} className="space-y-6">
            {isSignUp && (
              <>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-3">
                    Select Your Plan
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {packageList.map((pkg) => {
                      const isSelected = selectedPackage === pkg.id;
                      return (
                        <div
                          key={pkg.id}
                          onClick={() => setSelectedPackage(pkg.id as PackageTier)}
                          className={`cursor-pointer border-2 rounded-xl p-4 transition-all duration-150 relative ${
                            isSelected
                              ? 'border-purple-600 bg-purple-50/50 shadow-sm'
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <div className="flex justify-between items-center">
                            <h3 className="font-bold text-slate-900">{pkg.name}</h3>
                            <span className="text-sm font-semibold text-purple-600">
                              {pkg.price}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-1">{pkg.description}</p>
                          <ul className="mt-3 space-y-1">
                            {pkg.features.map((feat, idx) => (
                              <li
                                key={idx}
                                className="text-xs text-slate-600 flex items-center gap-1"
                              >
                                <span className="text-purple-600 font-bold">•</span> {feat}
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-slate-700">Full Name</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="mt-1 block w-full rounded-md border border-slate-300 bg-white text-slate-900 px-3 py-2 shadow-sm focus:border-purple-500 focus:outline-none focus:ring-purple-500 sm:text-sm placeholder-slate-400"
                      placeholder="Jane Doe"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-slate-700">Business Name</label>
                    <input
                      type="text"
                      required
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className="mt-1 block w-full rounded-md border border-slate-300 bg-white text-slate-900 px-3 py-2 shadow-sm focus:border-purple-500 focus:outline-none focus:ring-purple-500 sm:text-sm placeholder-slate-400"
                      placeholder="ByteFix Repairs"
                    />
                  </div>
                </div>

                {businessName && (
                  <div className="bg-slate-100 p-3 rounded-md text-xs text-slate-600 border border-slate-200">
                    <span className="font-semibold text-slate-700">Booking URL preview: </span>
                    {activePkg.limits.allowCustomSlug ? (
                      <span className="font-mono text-purple-700">
                        yourdomain.com/book/{generatedSlug || 'your-business'}
                      </span>
                    ) : (
                      <span className="font-mono text-slate-500 italic">
                        yourdomain.com/book/user-id (Custom URL requires Pro or Business)
                      </span>
                    )}
                  </div>
                )}
              </>
            )}

            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700">Email Address</label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 block w-full rounded-md border border-slate-300 !bg-white text-slate-900 px-3 py-2 shadow-sm focus:border-purple-500 focus:outline-none focus:ring-purple-500 sm:text-sm"
                placeholder="you@example.com"
                style={{
                  WebkitBoxShadow: '0 0 0 30px white inset',
                  WebkitTextFillColor: '#0f172a',
                  color: '#0f172a'
                }}
              />
              <style>{`
                #email::placeholder {
                  color: #94a3b8 !important;
                  -webkit-text-fill-color: #94a3b8 !important;
                  opacity: 1;
                }
              `}</style>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="password" className="block text-sm font-medium text-slate-700">Password</label>
                {!isSignUp && (
                  <button
                    type="button"
                    onClick={handleToggleForgotPassword}
                    className="text-xs font-semibold text-purple-600 hover:text-purple-500 underline focus:outline-none cursor-pointer"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative mt-1">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete={isSignUp ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="block w-full rounded-md border border-slate-300 !bg-white text-slate-900 pl-3 pr-10 py-2 shadow-sm focus:border-purple-500 focus:outline-none focus:ring-purple-500 sm:text-sm"
                  placeholder="••••••••"
                  style={{
                    WebkitBoxShadow: '0 0 0 30px white inset',
                    WebkitTextFillColor: '#0f172a',
                    color: '#0f172a'
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-500 hover:text-purple-600 focus:outline-none cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              <style>{`
                #password::placeholder {
                  color: #94a3b8 !important;
                  -webkit-text-fill-color: #94a3b8 !important;
                  opacity: 1;
                }
              `}</style>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={loading || (isSignUp && (!email || !password || !fullName || !businessName))}
                className="w-full flex justify-center py-2.5 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-purple-600 hover:bg-purple-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-purple-500 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {loading
                  ? 'Processing...'
                  : !isSignUp
                  ? 'Sign In'
                  : `Create ${activePkg.name} Account`}
              </button>
            </div>
          </form>

          {!isSignUp && showForgotPassword && (
            <div className="mt-6 pt-6 border-t border-slate-200">
              <form onSubmit={handlePasswordResetRequest} className="space-y-3 bg-slate-50 p-4 rounded-lg border border-slate-200">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">Forgot your password?</h3>
                  <button
                    type="button"
                    onClick={() => setShowForgotPassword(false)}
                    className="text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <p className="text-xs text-slate-600">
                  Enter the email address for your account and we will send a link to reset your password.
                </p>

                {resetStatus && (
                  <div
                    className={`p-3 rounded text-xs font-medium border ${
                      resetStatus.type === 'success'
                        ? 'bg-green-50 border-green-200 text-green-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    {resetStatus.text}
                  </div>
                )}

                <div>
                  <label htmlFor="reset-email" className="block text-xs font-medium text-slate-700 mb-1">
                    Account Email
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="block w-full rounded-md border border-slate-300 bg-white text-slate-900 px-3 py-2 text-sm focus:border-purple-500 focus:outline-none focus:ring-purple-500"
                  />
                </div>

                <button
                  type="submit"
                  disabled={resetLoading}
                  className="w-full flex justify-center py-2 px-4 rounded-md text-xs font-semibold text-white bg-purple-600 hover:bg-purple-700 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {resetLoading ? 'Sending Reset Link...' : 'Send Reset Link'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ClientLogin;