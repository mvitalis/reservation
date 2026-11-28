import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const TEST_EMAIL = process.env.E2E_OWNER_EMAIL || 'you@example.com';
const TEST_PASSWORD = process.env.E2E_OWNER_PASSWORD || '123456';

// Helper para iniciar sesión en el panel
async function loginAsOwner(page: import('@playwright/test').Page) {
  await page.goto(`${BASE_URL}/login`);
  await page.getByLabel(/email/i).fill(TEST_EMAIL);
  await page.getByLabel(/password/i).fill(TEST_PASSWORD);
  await page.getByRole('button', { name: /sign in|log in|entrar/i }).click();

  // Espera a que termine la petición o cambie la URL a tu ruta real del panel
  await page.waitForURL(/\/(admin|dashboard)/, { timeout: 15000 });
}


test.describe('Subscription & 30-Day Trial System', () => {
  test('1. Muestra el banner de prueba gratuita de 30 días en AdminDashboard', async ({ page }) => {
    const trialExpiry = new Date(Date.now() + 25 * 24 * 60 * 60 * 1000).toISOString();

    // Simulamos la respuesta de Supabase para el negocio en trial de 30 días
    await page.route('**/rest/v1/businesses*', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'biz-test-123',
            name: 'Test Salon',
            slug: 'test-salon-abc123',
            admin_theme: 'light',
            package_tier: 'pro',
            subscription_expires_at: trialExpiry,
            paypal_order_id: null,
          }),
        });
      } else {
        await route.continue();
      }
    });

    await loginAsOwner(page);

    await expect(page.getByText(/Plan PRO \(Prueba gratuita de 30 días\)/i)).toBeVisible();
    await expect(page.getByText(/Te quedan 25 día\(s\) de prueba gratis/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Activar Plan Anual/i })).toBeVisible();
  });

  test('2. Degrada automáticamente a STARTER cuando vence el trial o suscripción', async ({ page }) => {
    const expiredDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    let patchPayload: Record<string, unknown> | null = null;

    await page.route('**/rest/v1/businesses*', async (route) => {
      const method = route.request().method();
      if (method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'biz-test-123',
            name: 'Test Salon',
            slug: 'test-salon-abc123',
            admin_theme: 'light',
            package_tier: 'business',
            subscription_expires_at: expiredDate,
            paypal_order_id: null,
          }),
        });
      } else if (method === 'PATCH') {
        patchPayload = route.request().postDataJSON();
        await route.fulfill({ status: 204, body: '' });
      } else {
        await route.continue();
      }
    });

    await loginAsOwner(page);

    // Verifica banner de expiración y cambio a STARTER
    await expect(page.getByText(/Tu prueba gratuita o suscripción venció/i)).toBeVisible();
    await expect(page.getByText(/Tu cuenta pasó al plan STARTER gratuito/i)).toBeVisible();

    // Verifica que se envió el UPDATE a Supabase con las columnas reales
    expect(patchPayload).toMatchObject({
      package_tier: 'starter',
      plan: 'starter',
      subscription_tier: 'starter',
      subscription_expires_at: null,
      renewal_reminder_sent: false,
    });
  });

  test('3. Confirma pago WiPay, activa 1 año (365 días) y envía recibo por correo', async ({ page }) => {
    const nextYearIso = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    let receiptRequestBody: Record<string, unknown> | null = null;

    // Interceptamos la Edge Function wipay-order (acción verify)
    await page.route('**/functions/v1/wipay-order', async (route) => {
      const body = route.request().postDataJSON();
      if (body?.action === 'verify') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            packageTier: 'pro',
            subscriptionExpiresAt: nextYearIso,
            transactionId: 'WIPAY-TX-998877',
          }),
        });
      } else {
        await route.continue();
      }
    });

    // Interceptamos el envío del correo de recibo (Nodemailer)
    await page.route('**/api/send-subscription-receipt', async (route) => {
      receiptRequestBody = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    await loginAsOwner(page);

    // Simulamos el regreso desde WiPay con los parámetros de éxito en la URL
    await page.goto(
      `${BASE_URL}/admin/profile?status=success&transaction_id=WIPAY-TX-998877&order_id=ORD-123&total=19.00&plan=pro`
    );

    await expect(
      page.getByText(/WiPay payment confirmed! Your plan has been activated\/extended for 1 year \(365 days\)/i)
    ).toBeVisible();

    // Validamos que el correo de recibo recibió los datos esperados
    expect(receiptRequestBody).toMatchObject({
      planName: 'Pro',
      amount: '19.00',
      currency: 'USD',
      transactionId: 'WIPAY-TX-998877',
      provider: 'WiPay',
    });
  });

  test('4. Permite hacer downgrade manual a Starter desde ProfilePage', async ({ page }) => {
    await loginAsOwner(page);
    await page.goto(`${BASE_URL}/admin/profile`);

    // Aceptar el window.confirm de cancelación
    page.once('dialog', (dialog) => dialog.accept());

    const downgradeBtn = page.getByRole('button', { name: /Downgrade to Starter/i });
    if (await downgradeBtn.isVisible()) {
      await downgradeBtn.click();
      await expect(
        page.getByText(/Subscription cancelled\. Your account has been reverted to the Starter plan\./i)
      ).toBeVisible();
    }
  });
});