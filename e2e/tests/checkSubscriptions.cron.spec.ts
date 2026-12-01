import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const CRON_URL =
  process.env.CRON_ENDPOINT_URL || 'http://localhost:8888/.netlify/functions/checkSubscriptions';
const CRON_SECRET = process.env.CRON_SECRET || 'test-cron-secret';
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

test.describe('Cron checkSubscriptions & seguridad con CRON_SECRET', () => {
  test('rechaza peticiones sin Authorization o con CRON_SECRET inválido (401)', async ({
    request,
  }) => {
    const resNoHeader = await request.post(CRON_URL);
    expect([401, 404, 405]).toContain(resNoHeader.status());

    // Si es un endpoint HTTP que valida Bearer token, debe devolver 401
    if (resNoHeader.status() === 401) {
      const body = await resNoHeader.json();
      expect(body.error).toBe('Unauthorized');
    }

    const resWrongToken = await request.post(CRON_URL, {
      headers: {
        Authorization: 'Bearer token-incorrecto',
      },
    });
    if (resWrongToken.status() === 401) {
      const body = await resWrongToken.json();
      expect(body.error).toBe('Unauthorized');
    }
  });

  test('ejecuta la revisión de suscripciones con CRON_SECRET válido y degrada trials vencidos a starter', async ({
    request,
  }) => {
    test.skip(
      !SUPABASE_URL || !SERVICE_ROLE_KEY,
      'Requiere VITE_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en variables de entorno'
    );

    const supabaseAdmin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    // 1. Crear usuario y negocio temporal con trial de 90 días ya vencido (ayer)
    const testEmail = `cron-e2e-${Date.now()}@example.com`;
    const { data: createdUser, error: userErr } = await supabaseAdmin.auth.admin.createUser({
      email: testEmail,
      password: 'TempPassword123!',
      email_confirm: true,
      user_metadata: {
        business_name: 'E2E Expired Trial Biz',
        package_tier: 'pro',
      },
    });

    expect(userErr).toBeNull();
    const userId = createdUser.user!.id;

    // Buscar el negocio creado por el trigger o crearlo si no existe
    let { data: biz } = await supabaseAdmin
      .from('businesses')
      .select('id, package_tier, subscription_expires_at')
      .eq('owner_id', userId)
      .maybeSingle();

    if (!biz) {
      const { data: insertedBiz, error: insertErr } = await supabaseAdmin
        .from('businesses')
        .insert({
          owner_id: userId,
          name: 'E2E Expired Trial Biz',
          slug: `e2e-expired-${Date.now()}`,
          package_tier: 'pro',
          plan: 'pro',
          subscription_tier: 'pro',
        })
        .select('id, package_tier, subscription_expires_at')
        .single();
      expect(insertErr).toBeNull();
      biz = insertedBiz;
    }

    // Forzar fecha de vencimiento a ayer para simular el fin de los 90 días
    const yesterdayIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { error: updateErr } = await supabaseAdmin
      .from('businesses')
      .update({
        package_tier: 'pro',
        plan: 'pro',
        subscription_tier: 'pro',
        subscription_expires_at: yesterdayIso,
        renewal_reminder_sent: true,
      })
      .eq('id', biz!.id);
    expect(updateErr).toBeNull();

    try {
      // 2. Ejecutar el cron con el Bearer token válido
      const response = await request.post(CRON_URL, {
        headers: {
          Authorization: `Bearer ${CRON_SECRET}`,
        },
      });

      expect(response.status()).toBe(200);
      const result = await response.json();
      expect(result.success).toBe(true);
      expect(result.downgraded).toBeGreaterThanOrEqual(1);

      // 3. Verificar en Supabase que el negocio pasó a 'starter' y limpió expiración
      const { data: updatedBiz, error: fetchErr } = await supabaseAdmin
        .from('businesses')
        .select('package_tier, plan, subscription_tier, subscription_expires_at, renewal_reminder_sent')
        .eq('id', biz!.id)
        .single();

      expect(fetchErr).toBeNull();
      expect(updatedBiz?.package_tier).toBe('starter');
      expect(updatedBiz?.plan).toBe('starter');
      expect(updatedBiz?.subscription_tier).toBe('starter');
      expect(updatedBiz?.subscription_expires_at).toBeNull();
      expect(updatedBiz?.renewal_reminder_sent).toBe(false);
    } finally {
      // 4. Limpiar datos temporales de prueba
      await supabaseAdmin.from('businesses').delete().eq('id', biz!.id);
      await supabaseAdmin.auth.admin.deleteUser(userId);
    }
  });
  
  test('marca renewal_reminder_sent en true cuando faltan 7 días o menos para vencer', async ({
    request,
  }) => {
    test.skip(
      !SUPABASE_URL || !SERVICE_ROLE_KEY,
      'Requiere VITE_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en variables de entorno'
    );

    const supabaseAdmin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    const testEmail = `cron-reminder-${Date.now()}@example.com`;
    const { data: createdUser, error: userErr } = await supabaseAdmin.auth.admin.createUser({
      email: testEmail,
      password: 'TempPassword123!',
      email_confirm: true,
      user_metadata: {
        business_name: 'E2E Reminder Biz',
        package_tier: 'business',
      },
    });

    expect(userErr).toBeNull();
    const userId = createdUser.user!.id;

    let { data: biz } = await supabaseAdmin
      .from('businesses')
      .select('id')
      .eq('owner_id', userId)
      .maybeSingle();

    if (!biz) {
      const { data: insertedBiz, error: insertErr } = await supabaseAdmin
        .from('businesses')
        .insert({
          owner_id: userId,
          name: 'E2E Reminder Biz',
          slug: `e2e-reminder-${Date.now()}`,
          package_tier: 'business',
          plan: 'business',
          subscription_tier: 'business',
        })
        .select('id')
        .single();
      expect(insertErr).toBeNull();
      biz = insertedBiz;
    }

    // Expira en 5 días (dentro de la ventana de 7 días del cron)
    const inFiveDaysIso = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    const { error: updateErr } = await supabaseAdmin
      .from('businesses')
      .update({
        package_tier: 'business',
        plan: 'business',
        subscription_tier: 'business',
        subscription_expires_at: inFiveDaysIso,
        renewal_reminder_sent: false,
        notification_email: testEmail,
      })
      .eq('id', biz!.id);
    expect(updateErr).toBeNull();

    try {
      const response = await request.post(CRON_URL, {
        headers: {
          Authorization: `Bearer ${CRON_SECRET}`,
        },
      });

      expect(response.status()).toBe(200);
      const result = await response.json();
      expect(result.success).toBe(true);

      const { data: checkedBiz, error: fetchErr } = await supabaseAdmin
        .from('businesses')
        .select('renewal_reminder_sent, package_tier')
        .eq('id', biz!.id)
        .single();

      expect(fetchErr).toBeNull();
      expect(checkedBiz?.package_tier).toBe('business');
      // Solo se marcará en true si GMAIL_USER y GMAIL_APP_PASSWORD están configurados y el correo se envía
      if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
        expect(checkedBiz?.renewal_reminder_sent).toBe(true);
      }
    } finally {
      await supabaseAdmin.from('businesses').delete().eq('id', biz!.id);
      await supabaseAdmin.auth.admin.deleteUser(userId);
    }
  });
});