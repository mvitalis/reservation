// api/mailer.js
import nodemailer from 'nodemailer';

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

async function handleSubscriptionReceipt(req, res) {
  const {
    toEmail,
    businessName,
    planName,
    amount,
    currency = 'USD',
    transactionId,
    expiresAt,
    provider = 'WiPay',
  } = req.body || {};

  if (!toEmail || !planName) {
    return res.status(400).json({ success: false, error: 'Missing required receipt details.' });
  }

  const transporter = getTransporter();
  const formattedExpiry = expiresAt
    ? new Date(expiresAt).toLocaleDateString('en-US', { dateStyle: 'medium' })
    : '1 year from today';

  await transporter.sendMail({
    from: `"Reservation Manager Pro" <${process.env.GMAIL_USER}>`,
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

  return res.status(200).json({ success: true });
}

async function handleVerification(req, res) {
  const { toEmail, email, verificationUrl, businessName } = req.body || {};
  const targetEmail = toEmail || email;

  if (!targetEmail || !verificationUrl) {
    return res.status(400).json({ success: false, error: 'Missing required verification details.' });
  }

  const transporter = getTransporter();

  await transporter.sendMail({
    from: `"Reservation Manager Pro" <${process.env.GMAIL_USER}>`,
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

  return res.status(200).json({ success: true });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const body = req.body || {};
    const urlPath = (req.url || '').toLowerCase();
    const action = body.action;

    if (action === 'subscription-receipt' || urlPath.includes('send-subscription-receipt') || (body.planName && body.toEmail)) {
      return await handleSubscriptionReceipt(req, res);
    }

    if (action === 'verification' || urlPath.includes('sendVerification') || body.verificationUrl) {
      return await handleVerification(req, res);
    }

    return res.status(400).json({ success: false, error: 'Unsupported mailer request.' });
  } catch (err) {
    console.error('Mailer handler error:', err);
    return res.status(500).json({ success: false, error: err?.message || 'Failed to send email.' });
  }
}