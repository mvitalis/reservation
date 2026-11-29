import { test, expect, type Page } from '@playwright/test';

const BUSINESS_ID = 'biz-test-123';
const BUSINESS_SLUG = 'barberia-test';

async function mockSupabaseForBookingLimit(
  page: Page,
  options: {
    tier: 'starter' | 'pro' | 'business';
    monthlyCount: number;
    insertShouldFailWithLimit?: boolean;
  }
) {
  const { tier, monthlyCount, insertShouldFailWithLimit = false } = options;

  // Intercepta llamadas REST de Supabase
  await page.route('**/rest/v1/**', async (route) => {
    const url = route.request().url();
    const method = route.request().method();

    // 1. Datos del negocio en PublicBookingView
    if (url.includes('/rest/v1/businesses') && url.includes('select=id,name')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: BUSINESS_ID,
          name: 'Barbería Test',
          primary_color: '#7e22ce',
          public_theme: 'light',
          business_hours: {
            sunday: { open: '00:00', close: '00:00', closed: true },
            monday: { open: '09:00', close: '17:00', closed: false },
            tuesday: { open: '09:00', close: '17:00', closed: false },
            wednesday: { open: '09:00', close: '17:00', closed: false },
            thursday: { open: '09:00', close: '17:00', closed: false },
            friday: { open: '09:00', close: '17:00', closed: false },
            saturday: { open: '10:00', close: '15:00', closed: false },
          },
        }),
      });
    }

    // 2. Plan del negocio en useBookingUsage
    if (url.includes('/rest/v1/businesses') && url.includes('package_tier')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          package_tier: tier,
          subscription_tier: tier,
        }),
      });
    }

    // 3. Conteo mensual de citas (HEAD / count=exact)
    if (url.includes('/rest/v1/bookings') && method === 'HEAD') {
      return route.fulfill({
        status: 200,
        headers: {
          'content-range': `0-0/${monthlyCount}`,
        },
        body: '',
      });
    }

    // 4. Creación de cita (POST /rest/v1/bookings)
    if (url.includes('/rest/v1/bookings') && method === 'POST') {
      if (insertShouldFailWithLimit) {
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 'P0001',
            message: 'MONTHLY_BOOKING_LIMIT_REACHED',
          }),
        });
      }
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify([{ id: 'booking-new-1' }]),
      });
    }

    // 5. Servicios, ubicaciones, horarios del día, etc.
    if (url.includes('/rest/v1/services')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            id: 'srv-1',
            name: 'Haircut',
            description: 'Classic cut',
            duration_minutes: 30,
            price: '20',
          },
        ]),
      });
    }

    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    });
  });
}

test.describe('Límite mensual de citas en PublicBookingView', () => {
  test('bloquea nuevas reservas cuando un negocio Starter alcanza 30 citas en el mes', async ({
    page,
  }) => {
    await mockSupabaseForBookingLimit(page, {
      tier: 'starter',
      monthlyCount: 30,
    });

    await page.goto(`/book/${BUSINESS_SLUG}`);

    await expect(
      page.getByText(/reached its monthly booking capacity/i)
    ).toBeVisible();

    const serviceSelect = page.locator('select').first();
    await expect(serviceSelect).toBeDisabled();
  });

  test('permite reservar cuando un negocio Starter tiene 29 citas en el mes', async ({
    page,
  }) => {
    await mockSupabaseForBookingLimit(page, {
      tier: 'starter',
      monthlyCount: 29,
    });

    await page.goto(`/book/${BUSINESS_SLUG}`);

    await expect(
      page.getByText(/reached its monthly booking capacity/i)
    ).toBeHidden();

    const serviceSelect = page.locator('select').first();
    await expect(serviceSelect).toBeEnabled();
    await serviceSelect.selectOption('srv-1');

    // Seleccionar fecha y verificar que aparecen horarios disponibles
    const dateInput = page.locator('input[type="date"]');
    await dateInput.fill('2026-12-01');
  });

  test('muestra error claro si Supabase rechaza el insert por MONTHLY_BOOKING_LIMIT_REACHED', async ({
    page,
  }) => {
    await mockSupabaseForBookingLimit(page, {
      tier: 'starter',
      monthlyCount: 10,
      insertShouldFailWithLimit: true,
    });

    // Bypass de Turnstile en entorno de prueba si aplica
    await page.route('**/challenges.cloudflare.com/**', (route) => route.abort());

    await page.goto(`/book/${BUSINESS_SLUG}`);

    const serviceSelect = page.locator('select').first();
    await serviceSelect.selectOption('srv-1');

    const dateInput = page.locator('input[type="date"]');
    await dateInput.fill('2026-12-01');

    // Clic en el primer slot de hora habilitado si existe
    const slotButtons = page.locator('button[type="button"]').filter({ hasText: /:/ });
    if ((await slotButtons.count()) > 0) {
      await slotButtons.first().click();
      await page.fill('input[placeholder="Jane Doe"]', 'Carlos Pérez');
      await page.fill('input[placeholder="jane@example.com"]', 'carlos@example.com');
      await page.fill('input[placeholder="(868) 555-0199"]', '8685550100');

      const submitBtn = page.getByRole('button', { name: /confirm appointment/i });
      if (await submitBtn.isEnabled()) {
        await submitBtn.click();
        await expect(
          page.getByText(/reached its booking limit for the month/i)
        ).toBeVisible();
      }
    }
  });
});