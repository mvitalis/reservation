import { test, expect } from '@playwright/test';

const TEST_EMAIL = process.env.E2E_USER_EMAIL || 'test-owner@example.com';
const TEST_PASSWORD = process.env.E2E_USER_PASSWORD || 'TestPassword123!';

test.describe('Nuevo Sistema de Suscripción, Trial de 90 Días y WiPay', () => {
  test('muestra los planes con prueba gratuita de 3 meses en el registro', async ({ page }) => {
    await page.goto('/login');

    await page.getByRole('button', { name: 'Sign Up' }).click();

    await expect(page.getByText('Select Your Plan')).toBeVisible();
    await expect(page.getByText('Starter')).toBeVisible();
    await expect(page.getByText('Pro')).toBeVisible();
    await expect(page.getByText('Business')).toBeVisible();

    // Verifica que el trial de 3 meses (90 días) esté reflejado en los planes de pago
    await expect(page.getByText(/3-Month Free Trial/i).first()).toBeVisible();
    await expect(page.getByText(/3-month free trial/i).first()).toBeVisible();
  });

  test('mantiene la sesión activa al recargar y solo cierra al pulsar Sign Out', async ({ page }) => {
    await page.goto('/login');

    await page.locator('#email').fill(TEST_EMAIL);
    await page.locator('#password').fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.waitForURL('**/admin**');
    await expect(page.getByText('Appointments List')).toBeVisible();

    // Recarga la página y verifica que no redirige a /login por inactividad o recarga
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page).toHaveURL(/\/admin/);
    await expect(page.getByText('Appointments List')).toBeVisible();

    // Cierre explícito de sesión
    await page.getByRole('button', { name: 'Sign Out' }).click();
    await page.waitForURL('**/login**');
    await expect(page.getByRole('heading', { name: /Sign in to your account/i })).toBeVisible();
  });

  test('muestra la sección de suscripción de 3 meses y prepara el checkout con WiPay en Profile', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.locator('#email').fill(TEST_EMAIL);
    await page.locator('#password').fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.waitForURL('**/admin**');

    await page.goto('/admin/profile');
    await expect(page.getByText(/Subscription Plan \(3-Month Free Trial • 1 Year\)/i)).toBeVisible();

    // Selecciona el plan Business y verifica el botón de pago con WiPay
    await page.getByText('Business').first().click();
    await expect(page.getByRole('button', { name: /Pay with WiPay/i })).toBeVisible();

    // Intercepta la Edge Function wipay-order para no hacer cargos reales en pruebas
    await page.route('**/functions/v1/wipay-order', async (route) => {
      const requestBody = route.request().postDataJSON?.() || {};
      if (requestBody.action === 'create') {
        const fakeReturnUrl = `${new URL(page.url()).origin}/admin/profile?plan=business&status=success&transaction_id=TXN-TEST-90D&order_id=ORD-TEST-001&total=9.00&hash=mockhash`;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ url: fakeReturnUrl }),
        });
      } else if (requestBody.action === 'verify') {
        const oneYearIso = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            packageTier: 'business',
            transactionId: 'TXN-TEST-90D',
            subscriptionExpiresAt: oneYearIso,
          }),
        });
      } else {
        await route.continue();
      }
    });

    await page.route('**/api/mailer', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    await page.getByRole('button', { name: /Pay with WiPay/i }).click();

    await expect(
      page.getByText(/WiPay payment confirmed! Your plan has been activated\/extended for 1 year/i)
    ).toBeVisible();
    await expect(page.getByText(/Active:\s*BUSINESS/i)).toBeVisible();
  });

  test('permite completar SetupBusiness con trial de 90 días para planes de pago', async ({ page }) => {
    await page.goto('/login');
    await page.locator('#email').fill(TEST_EMAIL);
    await page.locator('#password').fill(TEST_PASSWORD);
    await page.getByRole('button', { name: 'Sign In' }).click();
    await page.waitForURL('**/admin**');

    await page.goto('/setup-business');
    await expect(page.getByRole('heading', { name: 'Set Up Your Business' })).toBeVisible();
    await expect(page.getByText(/3-month free trial/i)).toBeVisible();

    await page.getByPlaceholder(/Apex Barber Shop/i).fill('MV Tech Squad Test');
    await page.getByPlaceholder(/Service Name/i).fill('IT Consultation');
    await page.getByPlaceholder(/Price/i).fill('25');

    await page.getByRole('button', { name: /Complete Setup & Launch Dashboard/i }).click();
    await page.waitForURL('**/admin**');
    await expect(page.getByText('Appointments List')).toBeVisible();
  });
});