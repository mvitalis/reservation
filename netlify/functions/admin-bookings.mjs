import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const updateStatusSchema = z.object({
  status: z.enum(['confirmed', 'completed', 'cancelled', 'no-show']),
});

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function extractIdFromUrl(urlString) {
  const { pathname } = new URL(urlString);
  const segments = pathname.split('/').filter(Boolean);
  return segments.at(-1) || '';
}

export default async function handler(req) {
  if (req.method !== 'PATCH') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
  }

  const id = extractIdFromUrl(req.url).trim();
  if (!id) {
    return jsonResponse({ success: false, error: 'Booking ID is required' }, 400);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const parsed = updateStatusSchema.safeParse(body);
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
  const { status } = parsed.data;

  try {
    const { data, error } = await supabase
      .from('bookings')
      .update({ status })
      .eq('id', id)
      .select()
      .single();

    if (error) {
      return jsonResponse({ success: false, error: error.message }, 500);
    }

    return jsonResponse({ success: true, data }, 200);
  } catch (err) {
    console.error('Update status error:', err);
    return jsonResponse({ success: false, error: err?.message || 'Server error' }, 500);
  }
}