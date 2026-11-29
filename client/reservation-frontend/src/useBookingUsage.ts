// useBookingUsage.ts
import { useState, useEffect, useCallback } from 'react';
import { supabase } from './supabaseClient';
import { PLANS, type PlanId } from './plans';

export interface UsageData {
  tier: PlanId;
  monthlyLimit: number;
  currentCount: number;
  isLimitReached: boolean;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

const PLAN_MONTHLY_LIMITS: Record<PlanId, number> = {
  starter: 30,
  pro: 300,
  business: Infinity,
};

function normalizePlan(rawTier?: string | null): PlanId {
  const val = (rawTier || '').toLowerCase();
  if (val === 'pro' || val === 'business' || val === 'starter') {
    return val;
  }
  return 'starter';
}

const DEFAULT_USAGE: UsageData = {
  tier: 'starter',
  monthlyLimit: PLAN_MONTHLY_LIMITS.starter,
  currentCount: 0,
  isLimitReached: false,
  loading: false,
  error: null,
  refetch: async () => {},
};

export const useBookingUsage = (businessId: string): UsageData => {
  const [usage, setUsage] = useState<UsageData>({
    ...DEFAULT_USAGE,
    loading: Boolean(businessId),
  });

  const fetchUsage = useCallback(async () => {
    if (!businessId) {
      setUsage({ ...DEFAULT_USAGE, loading: false });
      return;
    }

    setUsage((prev) => ({
      ...prev,
      loading: true,
      error: null,
    }));

    try {
      // 1. Leer el plan actual del negocio (priorizando package_tier / subscription_tier)
      const { data: business, error: bError } = await supabase
        .from('businesses')
        .select('package_tier, subscription_tier')
        .eq('id', businessId)
        .maybeSingle();

      if (bError) throw bError;

      const rawTier = business?.package_tier || business?.subscription_tier || 'starter';
      const tier = normalizePlan(rawTier);
      const limit = PLAN_MONTHLY_LIMITS[tier] ?? PLANS[tier]?.limits.maxServices ?? 30;

      // 2. Rango del mes actual
      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).toISOString();
      const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).toISOString();

      // 3. Contar citas del mes actual
      const { count, error: cError } = await supabase
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('business_id', businessId)
        .gte('created_at', startOfMonth)
        .lte('created_at', endOfMonth);

      if (cError) throw cError;

      const currentCount = count || 0;

      setUsage((prev) => ({
        ...prev,
        tier,
        monthlyLimit: limit,
        currentCount,
        isLimitReached: Number.isFinite(limit) ? currentCount >= limit : false,
        loading: false,
        error: null,
      }));
    } catch (err: any) {
      setUsage((prev) => ({
        ...prev,
        loading: false,
        error: err?.message || 'Failed to load subscription usage.',
      }));
    }
  }, [businessId]);

  useEffect(() => {
    let isCancelled = false;

    const run = async () => {
      if (!businessId) {
        setUsage({ ...DEFAULT_USAGE, loading: false, refetch: fetchUsage });
        return;
      }
      await fetchUsage();
      if (isCancelled) return;
    };

    run();

    return () => {
      isCancelled = true;
    };
  }, [businessId, fetchUsage]);

  return {
    ...usage,
    refetch: fetchUsage,
  };
};