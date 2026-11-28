import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const TEST_EMAIL = process.env.E2E_OWNER_EMAIL || 'owner@example.com';

test.describe('Flujo de Olvido de Contraseña (Password Reset)', () => {
  test('1. Solicita enlace de recuperación y muestra confirmación', async ({ page }) => {
    let recoverPayload: Record<string, unknown> | null = null;

    // Intercepta el endpoint estándar de recuperación de Supabase Auth
    await page.route('**/auth/v1/recover*', async (route) => {
      recoverPayload = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({}),
      });
    });

    // Por si usas un endpoint custom en /api/ para enviar el correo con Nodemailer
    await page.route('**/api/*reset*', async (route) => {
      recoverPayload = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    await page.goto(`${BASE_URL}/login`);

    // Haz clic en el enlace/botón de "Forgot Password" / "Olvidé mi contraseña"
    const forgotTrigger = page.getByRole('button', { name: /forgot password|olvid/i }).or(
      page.getByRole('link', { name: /forgot password|olvid/i })
    );
    await forgotTrigger.first().click();

    // Llena el correo y envía
    const emailInput = page.getByLabel(/email/i).or(page.getByPlaceholder(/email/i));
    await emailInput.first().fill(TEST_EMAIL);

    const sendBtn = page.getByRole('button', {
      name: /send reset|reset password|enviar|recuperar/i,
    });
    await sendBtn.first().click();

    // Verifica confirmación en pantalla
    await expect(
      page.getByText(/check your email|reset link sent|enlace enviado|revisa tu correo/i)
    ).toBeVisible();

    expect(recoverPayload).toMatchObject({
      email: TEST_EMAIL,
    });
  });

  test('2. Valida contraseñas que no coinciden y actualiza nueva contraseña', async ({ page }) => {
    let updatedPasswordPayload: Record<string, unknown> | null = null;

    // Simula sesión activa de recuperación para que la vista permita cambiar contraseña
    await page.route('**/auth/v1/user*', async (route) => {
      const method = route.request().method();
      if (method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'user-reset-123',
            email: TEST_EMAIL,
            role: 'authenticated',
          }),
        });
      } else if (method === 'PUT') {
        updatedPasswordPayload = route.request().postDataJSON();
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'user-reset-123',
            email: TEST_EMAIL,
          }),
        });
      } else {
        await route.continue();
      }
    });

    // Ajusta '/reset-password' si tu ruta se llama '/update-password'
    await page.goto(`${BASE_URL}/reset-password`);

    const inputs = page.locator('input[type="password"]');
    await expect(inputs.first()).toBeVisible();

    // Caso A: Contraseñas distintas deben mostrar error
    await inputs.nth(0).fill('NewPassword123!');
    await inputs.nth(1).fill('DifferentPassword123!');

    const updateBtn = page.getByRole('button', {
      name: /update password|reset password|guardar|actualizar/i,
    });
    await updateBtn.first().click();

    await expect(page.getByText(/do not match|no coinciden/i)).toBeVisible();

    // Caso B: Contraseñas iguales deben actualizarse con éxito
    await inputs.nth(0).fill('NewPassword123!');
    await inputs.nth(1).fill('NewPassword123!');
    await updateBtn.first().click();

    await expect(
      page.getByText(/password updated|contraseña actualizada|success/i)
    ).toBeVisible();

    expect(updatedPasswordPayload).toMatchObject({
      password: 'NewPassword123!',
    });
  });
});