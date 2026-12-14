import { createClient } from '@supabase/supabase-js';
import nodemailer from 'nodemailer';

export const config = {
  schedule: '0 8 * * *',
};

function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function resolveRecipientEmail(supabase, biz) {
  if (biz.notification_email) return biz.notification_email;
  if (biz.owner_email) return biz.owner_email;

  if (biz.owner_id) {
    const { data, error } = await supabase.auth.admin.getUserById(biz.owner_id);
    if (!error && data?.user?.email) {
      return data.user.email;
    }
  }
  return null;
}

export default async function netlifyCheckSubscriptionsHandler(req) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Missing Supabase URL or SUPABASE_SERVICE_ROLE_KEY in environment.');
    return new Response(
      JSON.stringify({ error: 'Missing Supabase credentials in environment.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const now = new Date();
  const inSevenDays = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  try {
    // 1. Downgrade expired subscriptions to the free 'starter' plan
    const { data: expiredBusinesses, error: expiredErr } = await supabase
      .from('businesses')
      .select('id, name, owner_id')
      .neq('package_tier', 'starter')
      .not('subscription_expires_at', 'is', null)
      .lte('subscription_expires_at', now.toISOString());

    if (expiredErr) throw expiredErr;

    if (expiredBusinesses && expiredBusinesses.length > 0) {
      const expiredIds = expiredBusinesses.map((b) => b.id);
      const { error: downgradeErr } = await supabase
        .from('businesses')
        .update({
          package_tier: 'starter',
          plan: 'starter',
          subscription_tier: 'starter',
          subscription_expires_at: null,
          renewal_reminder_sent: false,
        })
        .in('id', expiredIds);

      if (downgradeErr) throw downgradeErr;
    }

    // 2. Send a reminder email 7 days before expiration
    const { data: expiringSoon, error: expiringErr } = await supabase
      .from('businesses')
      .select('id, name, owner_id, notification_email, package_tier, subscription_expires_at')
      .neq('package_tier', 'starter')
      .eq('renewal_reminder_sent', false)
      .gt('subscription_expires_at', now.toISOString())
      .lte('subscription_expires_at', inSevenDays.toISOString());

    if (expiringErr) throw expiringErr;

    let remindedCount = 0;

    if (expiringSoon && expiringSoon.length > 0) {
      if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
        throw new Error('Gmail credentials are not configured.');
      }

      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: process.env.GMAIL_USER,
          pass: process.env.GMAIL_APP_PASSWORD,
        },
      });

      for (const biz of expiringSoon) {
        const recipientEmail = await resolveRecipientEmail(supabase, biz);
        if (!recipientEmail) {
          console.warn(`No email found for business ${biz.id} (${biz.name})`);
          continue;
        }

        const tierUpper = String(biz.package_tier || 'pro').toUpperCase();
        const expireDateStr = new Date(biz.subscription_expires_at).toLocaleDateString('en-US', {
          dateStyle: 'medium',
        });

        await transporter.sendMail({
          from: `"Appointment Manager Pro" <${process.env.GMAIL_USER}>`,
          to: recipientEmail,
          subject: `Your ${tierUpper} plan expires in 7 days`,
          html: `
            <div style="font-family: Arial, sans-serif; padding: 20px; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 8px;">
              <h2 style="color: #7e22ce; margin-top: 0;">Hi ${escapeHtml(biz.name || 'there')},</h2>
              <p>This is a reminder that your current <strong>${escapeHtml(tierUpper)}</strong> subscription or trial will expire on <strong>${escapeHtml(expireDateStr)}</strong>.</p>
              <p>To keep your plan benefits active without interruption, log in to your account settings and renew for 1 year (365 days).</p>
              <p style="font-size: 13px; color: #64748b;">If you choose not to renew, your account will automatically switch to the free Starter plan when the period ends.</p>
            </div>
          `,
        });

        const { error: reminderUpdateErr } = await supabase
          .from('businesses')
          .update({ renewal_reminder_sent: true })
          .eq('id', biz.id);

        if (reminderUpdateErr) throw reminderUpdateErr;
        remindedCount += 1;
      }
    }
    console.log('checkSubscriptions result:', {
      downgraded: expiredBusinesses?.length || 0,
      reminded: remindedCount,
    });
    return new Response(
      JSON.stringify({
        success: true,
        downgraded: expiredBusinesses?.length || 0,
        reminded: remindedCount,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('Subscription cron error:', error);
    
    return new Response(
      JSON.stringify({ error: error.message || 'Subscription cron failed.' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}