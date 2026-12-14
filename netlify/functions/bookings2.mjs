import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const adminBookingsSchema = z.object({
  businessId: z.string().trim().min(1, 'businessId is required'),
  date: z.string().trim().optional(),
  status: z.string().trim().optional(),
});

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default async function handler(req) {
  if (req.method !== 'GET') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
  }

  const url = new URL(req.url);
  const queryParams = Object.fromEntries(url.searchParams.entries());

  const parsed = adminBookingsSchema.safeParse(queryParams);
  if (!parsed.success) {
    return jsonResponse(
      {
        success: false,
        error: 'Validation failed',
        errors: parsed.error.issues.map((e) => ({
          path: e.path.join('.'),
          msg: e.message,
        })),
      },
      400
    );
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return jsonResponse(
      { success: false, error: 'Missing Supabase environment variables' },
      500
    );
  }

  const supabase = createClient(supabaseUrl, supabaseKey);
  const { businessId, date, status } = parsed.data;

  try {
    let query = supabase
      .from('bookings')
      .select('*, services(name, duration_minutes, price)')
      .eq('business_id', businessId)
      .order('booking_start', { ascending: true });

    if (status && status !== 'all') {
      query = query.eq('status', status);
    }

    if (date) {
      const startOfDay = new Date(date);
      if (Number.isNaN(startOfDay.getTime())) {
        return jsonResponse({ success: false, error: 'Invalid date parameter' }, 400);
      }
      startOfDay.setHours(0, 0, 0, 0);

      const endOfDay = new Date(date);
      endOfDay.setHours(23, 59, 59, 999);

      query = query
        .gte('booking_start', startOfDay.toISOString())
        .lte('booking_start', endOfDay.toISOString());
    }

    const { data, error } = await query;

    if (error) {
      return jsonResponse({ success: false, error: error.message }, 500);
    }

    return jsonResponse({ success: true, data: data || [] }, 200);
  } catch (err) {
    console.error('Fetch bookings error:', err);
    return jsonResponse({ success: false, error: err?.message || 'Server error' }, 500);
  }
}
