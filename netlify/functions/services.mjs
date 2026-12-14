import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const schema = z.object({
  businessId: z.string().trim().min(1, 'businessId is required'),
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

  const parsed = schema.safeParse(queryParams);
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
  const { businessId } = parsed.data;

  try {
    const { data, error } = await supabase
      .from('services')
      .select('*')
      .eq('business_id', businessId)
      .order('name', { ascending: true });

    if (error) {
      return jsonResponse({ success: false, error: error.message }, 500);
    }

    return jsonResponse({ success: true, data: data || [] }, 200);
  } catch (err) {
    console.error('Error fetching services:', err);
    return jsonResponse({ success: false, error: 'Server error' }, 500);
  }
}