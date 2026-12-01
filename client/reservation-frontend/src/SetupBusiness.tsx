import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from './supabaseClient';
import { PLANS, type PlanId as PackageTier } from './plans';
import { buildSlugWithRandom } from './ClientLogin';

export const SetupBusiness: React.FC = () => {
  const [businessName, setBusinessName] = useState('');
  const [slug, setSlug] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [servicePrice, setServicePrice] = useState('');
  const [selectedTier, setSelectedTier] = useState<PackageTier>('pro');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const navigate = useNavigate();

  useEffect(() => {
    let active = true;

    const loadUserContext = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || !active) return;

      const metaTier = (user.user_metadata?.package_tier ||
        user.user_metadata?.selected_package ||
        'pro') as PackageTier;

      if (metaTier in PLANS) {
        setSelectedTier(metaTier);
      }

      if (typeof user.user_metadata?.business_name === 'string' && user.user_metadata.business_name.trim()) {
        const initialName = user.user_metadata.business_name.trim();
        setBusinessName(initialName);
        setSlug(
          typeof user.user_metadata?.slug === 'string' && user.user_metadata.slug.trim()
            ? user.user_metadata.slug.trim()
            : buildSlugWithRandom(initialName)
        );
      }
    };

    loadUserContext();
    return () => {
      active = false;
    };
  }, []);

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSaving(true);

    try {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        navigate('/login', { replace: true });
        return;
      }

      const planConfig = PLANS[selectedTier] || PLANS.pro;
      const trialDays = planConfig.trialDays ?? 90;
      const subscriptionExpiresAt =
        selectedTier !== 'starter' && trialDays > 0
          ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000).toISOString()
          : null;

      const cleanSlug =
        slug
          .toLowerCase()
          .trim()
          .replace(/[^\w\s-]/g, '')
          .replace(/[\s_-]+/g, '-')
          .replace(/^-+|-+$/g, '') || buildSlugWithRandom(businessName);

      // 1. Verificar si ya existe un negocio para este usuario
      const { data: existingBiz } = await supabase
        .from('businesses')
        .select('id')
        .eq('owner_id', user.id)
        .maybeSingle();

      let targetBusinessId = existingBiz?.id || null;

      if (targetBusinessId) {
        const { error: updateErr } = await supabase
          .from('businesses')
          .update({
            name: businessName.trim(),
            slug: cleanSlug,
          })
          .eq('id', targetBusinessId);

        if (updateErr) throw updateErr;
      } else {
        const { data: insertedBiz, error: insertErr } = await supabase
          .from('businesses')
          .insert([
            {
              owner_id: user.id,
              name: businessName.trim(),
              slug: cleanSlug,
              notification_email: user.email || null,
              package_tier: selectedTier,
              plan: selectedTier,
              subscription_tier: selectedTier,
              subscription_expires_at: subscriptionExpiresAt,
            },
          ])
          .select('id')
          .single();

        if (insertErr) throw insertErr;
        targetBusinessId = insertedBiz?.id || null;
      }

      // 2. Crear el primer servicio asociado al negocio
      if (targetBusinessId && serviceName.trim()) {
        const parsedPrice = parseFloat(servicePrice);
        const { error: serviceErr } = await supabase.from('services').insert([
          {
            business_id: targetBusinessId,
            name: serviceName.trim(),
            price: Number.isFinite(parsedPrice) ? parsedPrice : 0,
            duration_minutes: 30,
          },
        ]);

        if (serviceErr) throw serviceErr;
      }

      navigate('/admin', { replace: true });
    } catch (err: any) {
      console.error('Error setting up business:', err);
      setErrorMsg(err?.message || 'Could not save business setup.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6 text-gray-900">
      <div className="max-w-xl w-full bg-white p-8 rounded-xl shadow-md border border-gray-100">
        <h2 className="text-2xl font-bold text-gray-900 mb-2">Set Up Your Business</h2>
        <p className="text-sm text-gray-600 mb-6">
          Configure your business profile and add your first service to start accepting bookings
          {selectedTier !== 'starter' ? ' (includes your 3-month free trial).' : '.'}
        </p>

        {errorMsg && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSaveBusiness} className="space-y-6">
          <div>
            <label className="block text-xs font-semibold text-gray-700 uppercase mb-1">
              Business Name
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Apex Barber Shop or Luxe Beauty Bar"
              value={businessName}
              onChange={(e) => {
                const val = e.target.value;
                setBusinessName(val);
                setSlug(buildSlugWithRandom(val));
              }}
              className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 uppercase mb-1">
              Public Booking URL Slug
            </label>
            <div className="flex items-center text-sm text-gray-500 bg-gray-50 border border-gray-300 rounded-lg overflow-hidden px-3 py-2">
              <span>{window.location.origin}/book/</span>
              <input
                type="text"
                required
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                className="bg-transparent font-medium text-purple-800 focus:outline-none flex-1 ml-1"
              />
            </div>
          </div>

          <div className="border-t pt-4">
            <h3 className="text-sm font-bold text-gray-800 mb-3">Add Your First Service</h3>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="Service Name (e.g. Haircut)"
                value={serviceName}
                onChange={(e) => setServiceName(e.target.value)}
                className="p-3 border border-gray-300 rounded-lg text-sm"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                required
                placeholder="Price ($)"
                value={servicePrice}
                onChange={(e) => setServicePrice(e.target.value)}
                className="p-3 border border-gray-300 rounded-lg text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3.5 bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white font-semibold rounded-lg shadow-md transition-colors cursor-pointer"
          >
            {saving ? 'Saving Setup...' : 'Complete Setup & Launch Dashboard'}
          </button>
        </form>
      </div>
    </div>
  );
};