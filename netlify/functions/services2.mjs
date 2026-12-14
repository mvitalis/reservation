import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const createServiceSchema = z.object({
  businessId: z.string().trim().min(1, 'businessId is required'),
  name: z.string().trim().min(1, 'name is required'),
  description: z.string().optional(),
  durationMinutes: z.union([z.number(), z.string()]),
  price: z.union([z.number(), z.string()]),
});

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default async function handler(req) {
  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const parsed = createServiceSchema.safeParse(body);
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
  const { businessId, name, description, durationMinutes, price } = parsed.data;

  const parsedDuration = parseInt(String(durationMinutes), 10);
  const parsedPrice = parseFloat(String(price));

  if (!Number.isFinite(parsedDuration) || !Number.isFinite(parsedPrice)) {
    return jsonResponse(
      { success: false, error: 'durationMinutes and price must be valid numbers' },
      400
    );
  }

  try {
    const { data, error } = await supabase
      .from('services')
      .insert([
        {
          business_id: businessId,
          name,
          description: description ?? null,
          duration_minutes: parsedDuration,
          price: parsedPrice,
        },
      ])
      .select()
      .single();

    if (error) {
      return jsonResponse({ success: false, error: error.message }, 500);
    }

    return jsonResponse({ success: true, data }, 201);
  } catch (err) {
    console.error('Create service error:', err);
    return jsonResponse({ success: false, error: err?.message || 'Server error' }, 500);
  }
}