import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const updateServiceSchema = z.object({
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

function extractIdFromUrl(urlString) {
  const { pathname } = new URL(urlString);
  const segments = pathname.split('/').filter(Boolean);
  return segments.at(-1) || '';
}

function getSupabaseClient() {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return null;
  }

  return createClient(supabaseUrl, supabaseKey);
}

export default async function handler(req) {
  const id = extractIdFromUrl(req.url).trim();
  if (!id) {
    return jsonResponse({ success: false, error: 'Service ID is required' }, 400);
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return jsonResponse(
      { success: false, error: 'Missing Supabase environment variables' },
      500
    );
  }

  if (req.method === 'PUT') {
    let body;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400);
    }

    const parsed = updateServiceSchema.safeParse(body);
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

    const { name, description, durationMinutes, price } = parsed.data;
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
        .update({
          name,
          description: description ?? null,
          duration_minutes: parsedDuration,
          price: parsedPrice,
        })
        .eq('id', id)
        .select()
        .single();

      if (error) {
        return jsonResponse({ success: false, error: error.message }, 500);
      }

      return jsonResponse({ success: true, data }, 200);
    } catch (err) {
      console.error('Update service error:', err);
      return jsonResponse({ success: false, error: err?.message || 'Server error' }, 500);
    }
  }

  if (req.method === 'DELETE') {
    try {
      const { error } = await supabase.from('services').delete().eq('id', id);

      if (error) {
        return jsonResponse({ success: false, error: error.message }, 500);
      }

      return jsonResponse({ success: true, message: 'Service deleted successfully' }, 200);
    } catch (err) {
      console.error('Delete service error:', err);
      return jsonResponse({ success: false, error: err?.message || 'Server error' }, 500);
    }
  }

  return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
}