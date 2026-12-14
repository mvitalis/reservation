import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { Resend } from 'resend';

const bookingSchema = z.object({
  businessId: z.string().trim().min(1, 'Business ID is required'),
  serviceId: z.string().trim().min(1, 'Service ID is required'),
  customerName: z.string().trim().min(1, 'Name is required'),
  customerEmail: z.string().trim().email('Valid email is required'),
  customerPhone: z.string().trim().min(1, 'Phone is required'),
  bookingStart: z.string().datetime({ message: 'Valid start time required' }),
});

function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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

  const parsed = bookingSchema.safeParse(body);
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
  const { businessId, serviceId, customerName, customerEmail, customerPhone, bookingStart } =
    parsed.data;

  try {
    const { data: service, error: serviceErr } = await supabase
      .from('services')
      .select('duration_minutes')
      .eq('id', serviceId)
      .single();

    if (serviceErr || !service) {
      return jsonResponse({ success: false, error: 'Service not found' }, 404);
    }

    const start = new Date(bookingStart);
    const end = new Date(start.getTime() + Number(service.duration_minutes) * 60000);

    const { data: booking, error: insertErr } = await supabase
      .from('bookings')
      .insert([
        {
          business_id: businessId,
          service_id: serviceId,
          customer_name: customerName,
          customer_email: customerEmail,
          customer_phone: customerPhone,
          booking_start: start.toISOString(),
          booking_end: end.toISOString(),
        },
      ])
      .select('*, services(name, duration_minutes, price)')
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        return jsonResponse(
          { success: false, error: 'This time slot is already booked.' },
          409
        );
      }
      return jsonResponse({ success: false, error: insertErr.message }, 500);
    }

    const appointmentDate = new Date(booking.booking_start).toLocaleString('en-US', {
      dateStyle: 'full',
      timeStyle: 'short',
    });

    try {
      if (process.env.RESEND_API_KEY) {
        const resend = new Resend(process.env.RESEND_API_KEY);
        const serviceName = booking?.services?.name || 'Appointment';
        const durationMinutes =
          booking?.services?.duration_minutes ?? service.duration_minutes;
        const servicePrice = booking?.services?.price ?? '';

        await resend.emails.send({
          from: 'Reservations <onboarding@resend.dev>',
          to: [customerEmail],
          subject: `Booking Confirmed: ${serviceName}`,
          html: `
            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
              <h2 style="color: #6b21a8;">Appointment Confirmed!</h2>
              <p>Hi <strong>${escapeHtml(customerName)}</strong>,</p>
              <p>Your reservation has been successfully booked.</p>
              <div style="background-color: #f3f4f6; padding: 15px; border-radius: 8px; margin: 20px 0;">
                <p style="margin: 5px 0;"><strong>Service:</strong> ${escapeHtml(serviceName)}</p>
                <p style="margin: 5px 0;"><strong>Date & Time:</strong> ${escapeHtml(appointmentDate)}</p>
                <p style="margin: 5px 0;"><strong>Duration:</strong> ${escapeHtml(String(durationMinutes))} minutes</p>
                ${servicePrice !== '' ? `<p style="margin: 5px 0;"><strong>Total Price:</strong> $${escapeHtml(String(servicePrice))}</p>` : ''}
              </div>
              <p style="color: #6b6b6b; font-size: 14px;">If you need to cancel or reschedule, please contact the business directly.</p>
            </div>
          `,
        });
      }
    } catch (emailErr) {
      console.error('Failed to send confirmation email:', emailErr);
    }

    return jsonResponse({ success: true, data: booking }, 201);
  } catch (err) {
    console.error('Server Booking Error:', err);
    return jsonResponse({ success: false, error: 'Server error processing booking.' }, 500);
  }
}