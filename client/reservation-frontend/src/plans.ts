export type PlanId = 'starter' | 'pro' | 'business';

export interface PlanConfig {
  id: PlanId;
  name: string;
  price: string;
  billingPeriod?: 'free' | 'yearly';
  trialDays?: number;
  durationDays?: number;
  description: string;
  features: string[];
  paypalPlanId?: string;
  limits: {
    maxServices: number;
    allowCustomSlug: boolean;
    allowSmsReminders: boolean;
    allowMultipleLocations: boolean;
  };
}

export const PLANS: Record<PlanId, PlanConfig> = {
  starter: {
    id: 'starter',
    name: 'Starter',
    price: 'Free',
    billingPeriod: 'free',
    trialDays: 0,
    durationDays: 0,
    description: 'Essential booking features',
    features: ['Up to 3 Services', 'Booking URL', '30 Bookings / mth'],
    limits: {
      maxServices: 3,
      allowCustomSlug: false,
      allowSmsReminders: false,
      allowMultipleLocations: false,
    },
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    price: '$4.00/yr',
    billingPeriod: 'yearly',
    trialDays: 30,
    durationDays: 365,
    description: '30-day free trial, then $4.00/year for growing businesses',
    features: ['30-Day Free Trial', 'Unlimited Services', '300 Bookings / mth', 'Email Notifications'],
    paypalPlanId: 'P-XXXXXXXXXXXXXXXXXXXX',
    limits: {
      maxServices: 999,
      allowCustomSlug: true,
      allowSmsReminders: true,
      allowMultipleLocations: false,
    },
  },
  business: {
    id: 'business',
    name: 'Business',
    price: '$9.00/yr',
    billingPeriod: 'yearly',
    trialDays: 30,
    durationDays: 365,
    description: '30-day free trial, then $9.00/year for multi-location teams',
    features: ['30-Day Free Trial', 'Everything in Pro', 'Multiple Locations', 'Priority Support'],
    paypalPlanId: 'P-YYYYYYYYYYYYYYYYYYYY',
    limits: {
      maxServices: 999,
      allowCustomSlug: true,
      allowSmsReminders: true,
      allowMultipleLocations: true,
    },
  },
};