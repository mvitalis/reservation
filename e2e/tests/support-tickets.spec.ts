import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:5173';
const TEST_EMAIL = process.env.E2E_OWNER_EMAIL || 'markvitalis@hotmail.com';
const TEST_PASSWORD = process.env.E2E_OWNER_PASSWORD || '1234567';

async function loginAsOwner(page: import('@playwright/test').Page) {
  await page.goto(`${BASE_URL}/login`);
  await page.getByLabel(/email/i).fill(TEST_EMAIL);
  await page.getByLabel(/password/i).fill(TEST_PASSWORD);

  const authPromise = page.waitForResponse(
    (res) => res.url().includes('/auth/v1/token') && res.request().method() === 'POST',
    { timeout: 15000 }
  );

  await page.getByRole('button', { name: /sign in|log in|entrar/i }).click();
  const authRes = await authPromise;

  if (!authRes.ok()) {
    throw new Error(`Login falló (${authRes.status()}): ${await authRes.text()}`);
  }

  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15000 });
}

test.describe('Sistema de Soporte Técnico (Tickets + Adjuntos + Notificación)', () => {
  test('1. Crea un ticket de soporte con imagen adjunta y dispara notificación por correo', async ({ page }) => {
    let createdTicketPayload: Record<string, unknown> | null = null;
    let emailNotificationPayload: Record<string, unknown> | null = null;
    let imageUploaded = false;

    // 1. Intercepta subida de imagen a Supabase Storage
    await page.route('**/storage/v1/object/**', async (route) => {
      if (route.request().method() === 'POST' || route.request().method() === 'PUT') {
        imageUploaded = true;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            Key: 'support-attachments/test-screenshot.png',
            Id: 'obj-123',
          }),
        });
      } else {
        await route.continue();
      }
    });

    // 2. Intercepta inserción del ticket en Supabase (ajusta el nombre de tabla si es distinto)
    await page.route('**/rest/v1/support_tickets*', async (route) => {
      const method = route.request().method();
      if (method === 'POST') {
        const body = route.request().postDataJSON();
        createdTicketPayload = Array.isArray(body) ? body[0] : body;
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: 'ticket-e2e-001',
              status: 'open',
              ...createdTicketPayload,
            },
          ]),
        });
      } else if (method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
      } else {
        await route.continue();
      }
    });

    // 3. Intercepta envío de correo con Nodemailer
    await page.route('**/api/*support*', async (route) => {
      emailNotificationPayload = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    await loginAsOwner(page);

    // Ajusta '/support' o '/admin/support' según tu ruta exacta
    await page.goto(`${BASE_URL}/support`);

    // Completa el formulario del ticket
    const subjectInput = page
      .getByLabel(/subject|asunto|title|título/i)
      .or(page.getByPlaceholder(/subject|asunto/i));
    await subjectInput.first().fill('Error al sincronizar calendario de citas');

    const messageInput = page
      .getByLabel(/description|message|descripción|mensaje/i)
      .or(page.locator('textarea'));
    await messageInput.first().fill('Al confirmar una cita, el enlace de calendario muestra hora UTC.');

    // Si hay selector de prioridad o categoría
    const prioritySelect = page.getByLabel(/priority|prioridad/i);
    if (await prioritySelect.isVisible().catch(() => false)) {
      await prioritySelect.selectOption({ label: /high|alta/i }).catch(() => {});
    }

    // Adjunta una imagen PNG simulada en memoria si existe input[type="file"]
    const fileInput = page.locator('input[type="file"]');
    if ((await fileInput.count()) > 0) {
      await fileInput.first().setInputFiles({
        name: 'error-calendario.png',
        mimeType: 'image/png',
        buffer: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
          'base64'
        ),
      });
    }

    // Enviar ticket
    const submitBtn = page.getByRole('button', {
      name: /submit|send ticket|create ticket|enviar/i,
    });
    await submitBtn.first().click();

    // Verifica mensaje de éxito en pantalla
    await expect(
      page.getByText(/ticket submitted|ticket created|enviado|recibido/i)
    ).toBeVisible();

    // Comprueba que el ticket se envió a Supabase
    expect(createdTicketPayload).toBeTruthy();
    if ((await fileInput.count()) > 0) {
      expect(imageUploaded).toBe(true);
    }
    expect(emailNotificationPayload).toBeTruthy();
  });

  test('2. Permite listar y actualizar estado de tickets en el panel', async ({ page }) => {
    let patchedTicketPayload: Record<string, unknown> | null = null;

    await page.route('**/rest/v1/support_tickets*', async (route) => {
      const method = route.request().method();
      if (method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            {
              id: 'ticket-e2e-001',
              subject: 'Error al sincronizar calendario de citas',
              description: 'Detalle del problema reportado.',
              status: 'open',
              priority: 'high',
              customer_email: TEST_EMAIL,
              created_at: new Date().toISOString(),
            },
          ]),
        });
      } else if (method === 'PATCH') {
        patchedTicketPayload = route.request().postDataJSON();
        await route.fulfill({ status: 204, body: '' });
      } else {
        await route.continue();
      }
    });

    await loginAsOwner(page);
    await page.goto(`${BASE_URL}/support`);

    await expect(page.getByText('Error al sincronizar calendario de citas')).toBeVisible();

    // Si hay un select o botón para marcar como resuelto ("resolved" / "closed")
    const statusSelect = page.locator('select').filter({ hasText: /open|resolved|closed/i }).first();
    if (await statusSelect.isVisible().catch(() => false)) {
      await statusSelect.selectOption('resolved');
      expect(patchedTicketPayload).toMatchObject({ status: 'resolved' });
    }
  });
});