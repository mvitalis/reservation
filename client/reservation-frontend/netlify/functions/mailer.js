import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabaseAdmin =
  supabaseUrl && supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey)
    : null;

function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getTransporter() {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    throw new Error('Email service is not configured.');
  }
  return nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD,
    },
  });
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function resolveFinalRedirect(req, requestedRedirect) {
  const protocolHeader = req.headers?.get?.('x-forwarded-proto');
  const hostHeader = req.headers?.get?.('x-forwarded-host') || req.headers?.get?.('host');
  const protocol = (protocolHeader || 'https').split(',')[0].trim();
  const host = hostHeader ? hostHeader.split(',')[0].trim() : '';

  const headerOrigin = host ? `${protocol}://${host}`.replace(/\/+$/, '') : undefined;
  const envBase = (process.env.BASE_URL || process.env.VITE_BASE_URL || '').trim().replace(/\/+$/, '');

  const isLocalHost = (url) => !!url && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(url);

  if (requestedRedirect && !isLocalHost(requestedRedirect)) {
    return requestedRedirect;
  }

  if (headerOrigin && !isLocalHost(headerOrigin)) {
    return `${headerOrigin}/admin`;
  }

  if (envBase) {
    return `${envBase}/admin`;
  }

  if (requestedRedirect) {
    return requestedRedirect;
  }

  if (headerOrigin) {
    return `${headerOrigin}/admin`;
  }

  return undefined;
}

async function handleSignupVerification(req, body) {
  const { email, password, userMetadata, redirectTo } = body;

  if (!email || !password) {
    return jsonResponse({ error: 'Email and password are required' }, 400);
  }

  if (!supabaseAdmin) {
    return jsonResponse(
      { error: 'Server configuration error: missing Supabase credentials' },
      500
    );
  }

  const finalRedirectTo = resolveFinalRedirect(req, redirectTo);
  const tier = String(userMetadata?.package_tier || 'starter').toLowerCase();
  const isPaidTrialTier = tier === 'pro' || tier === 'business';
  const trialDays = isPaidTrialTier ? 90 : 0;
  const trialEndsAt = isPaidTrialTier
    ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000).toISOString()
    : null;

  const enrichedMetadata = {
    ...(userMetadata || {}),
    package_tier: tier,
    subscription_status: isPaidTrialTier ? 'trialing' : 'active',
    billing_cycle: isPaidTrialTier ? 'yearly' : 'free',
    trial_days: trialDays,
    trial_ends_at: trialEndsAt,
  };

  const { data, error } = await supabaseAdmin.auth.admin.generateLink({
    type: 'signup',
    email,
    password,
    options: {
      data: enrichedMetadata,
      ...(finalRedirectTo ? { redirectTo: finalRedirectTo } : {}),
    },
  });

  if (error) throw error;

  const confirmationUrl = data?.properties?.action_link;
  if (!confirmationUrl) {
    throw new Error('Could not generate confirmation link.');
  }

  const trialNoticeHtml = isPaidTrialTier
    ? `<p style="color: #581c87; background-color: #faf5ff; padding: 10px 14px; border-radius: 6px; border: 1px solid #e9d5ff; font-size: 13px;">
         Your <strong>${escapeHtml(tier.toUpperCase())}</strong> plan includes a <strong>90-day free trial</strong>. Once you subscribe, billing is for <strong>1 year (365 days)</strong>.
       </p>`
    : '';

  const transporter = getTransporter();
  await transporter.sendMail({
    from: `"Booking Platform" <${process.env.GMAIL_USER}>`,
    to: String(email).trim(),
    subject: 'Confirm your email address to activate your account',
    html: `
      <div style="font-family: sans-serif; max-width: 500px; margin: auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h2 style="color: #7e22ce;">Hi ${escapeHtml(enrichedMetadata?.full_name || 'there')}!</h2>
        <p style="color: #334155;">Thank you for registering your business. Click the button below to verify your email address and activate your dashboard:</p>
        ${trialNoticeHtml}
        <a href="${escapeHtml(confirmationUrl)}" style="display: inline-block; background-color: #7e22ce; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; margin: 16px 0;">
          Confirm Email Address
        </a>
        <p style="font-size: 12px; color: #64748b;">If you did not create this account, you can safely ignore this email.</p>
      </div>
    `,
  });

  return jsonResponse({ success: true, trialEndsAt, trialDays }, 200);
}

async function handleDirectVerificationLink(body) {
  const { toEmail, email, verificationUrl, businessName } = body;
  const targetEmail = toEmail || email;

  if (!targetEmail || !verificationUrl) {
    return jsonResponse(
      { success: false, error: 'Missing required verification details.' },
      400
    );
  }

  const transporter = getTransporter();
  await transporter.sendMail({
    from: `"Appointment Manager Pro" <${process.env.GMAIL_USER}>`,
    to: String(targetEmail).trim(),
    subject: 'Verify your account',
    html: `
      <div style="font-family: Arial, sans-serif; padding: 20px; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h2 style="color: #7e22ce; margin-top: 0;">Verify your email address</h2>
        <p>Hi${businessName ? ` <strong>${escapeHtml(businessName)}</strong>` : ''},</p>
        <p>Click the link below to verify your account:</p>
        <p><a href="${escapeHtml(verificationUrl)}" style="color: #7e22ce; font-weight: bold;">Verify Account</a></p>
      </div>
    `,
  });

  return jsonResponse({ success: true }, 200);
}

async function handleSubscriptionReceipt(body) {
  const {
    toEmail,
    businessName,
    planName,
    amount,
    currency = 'USD',
    transactionId,
    expiresAt,
    provider = 'WiPay',
  } = body;

  if (!toEmail || !planName) {
    return jsonResponse(
      { success: false, error: 'Missing required receipt details.' },
      400
    );
  }

  const transporter = getTransporter();
  const formattedExpiry = expiresAt
    ? new Date(expiresAt).toLocaleDateString('en-US', { dateStyle: 'medium' })
    : '1 year from today';

  await transporter.sendMail({
    from: `"Appointment Manager Pro" <${process.env.GMAIL_USER}>`,
    to: String(toEmail).trim(),
    subject: `Subscription Confirmed: ${planName} (1 Year)`,
    html: `
      <div style="font-family: Arial, sans-serif; padding: 20px; color: #1e293b; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px;">
        <h2 style="color: #7e22ce; margin-top: 0;">Payment Successful — Welcome to ${escapeHtml(planName)}!</h2>
        <p>Hi${businessName ? ` <strong>${escapeHtml(businessName)}</strong>` : ''},</p>
        <p>Thank you for your payment. Your subscription is now active for <strong>1 year (365 days)</strong>.</p>

        <div style="background-color: #f8fafc; padding: 15px; border-radius: 8px; border: 1px solid #e2e8f0; margin: 20px 0;">
          <p style="margin: 5px 0;"><strong>Plan:</strong> ${escapeHtml(planName)}</p>
          ${amount ? `<p style="margin: 5px 0;"><strong>Amount Paid:</strong> $${escapeHtml(String(amount))} ${escapeHtml(currency)}</p>` : ''}
          <p style="margin: 5px 0;"><strong>Billing Cycle:</strong> Annual (365 days)</p>
          <p style="margin: 5px 0;"><strong>Valid Until:</strong> ${escapeHtml(formattedExpiry)}</p>
          <p style="margin: 5px 0;"><strong>Payment Method:</strong> ${escapeHtml(provider)}</p>
          ${transactionId ? `<p style="margin: 5px 0;"><strong>Transaction ID:</strong> ${escapeHtml(String(transactionId))}</p>` : ''}
        </div>

        <p style="font-size: 12px; color: #64748b;">Keep this email as confirmation of your annual subscription.</p>
      </div>
    `,
  });

  return jsonResponse({ success: true }, 200);
}

export default async function handler(req) {
  if (req.method !== 'POST') {
    return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
  }

  try {
    let body = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }

    const action = body?.action;

    if (action === 'subscription-receipt' || (body?.planName && body?.toEmail)) {
      return await handleSubscriptionReceipt(body);
    }

    if (body?.verificationUrl) {
      return await handleDirectVerificationLink(body);
    }

    if (action === 'verification' || (body?.email && body?.password)) {
      return await handleSignupVerification(req, body);
    }

    return jsonResponse({ success: false, error: 'Unsupported mailer request.' }, 400);
  } catch (err) {
    console.error('Mailer handler error:', err);
    return jsonResponse(
      { success: false, error: err?.message || 'Failed to send email.' },
      500
    );
  }
}