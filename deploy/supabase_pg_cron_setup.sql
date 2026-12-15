--     * 10:58 PM VET = 02:58 UTC  -> Wake-up /health (despierta Render Free)
--     * 11:00 PM VET = 03:00 UTC  -> POST /v1/cron/simular-operacion-11pm (movimientos ERP diarios)
-- ============================================================================
-- Cines Unidos Operaciones · Configuración de pg_cron + pg_net en Supabase
-- Ejecutar en: Supabase Dashboard -> SQL Editor
--
-- Zona horaria:
--   pg_cron opera en UTC. Venezuela (VET) es UTC-4 fijo todo el año:
--     * 12:58 AM VET = 04:58 UTC  -> Wake-up /health (despierta Render Free)
--     * 01:00 AM VET = 05:00 UTC  -> POST /v1/cron/bcv-sync (actualiza y verifica BCV)
--     * 01:15 AM VET = 05:15 UTC  -> Auditor SQL: verifica tasa del día y reintenta si faltó
--     * 05:58 AM VET = 09:58 UTC  -> Wake-up /health (despierta Render Free)
--     * 06:00 AM VET = 10:00 UTC  -> POST /v1/cron/reporte-ejecutivo-6am (PDF + Correo)
--     * 10:58 PM VET = 02:58 UTC  -> Wake-up /health (despierta Render Free)
--     * 11:00 PM VET = 03:00 UTC  -> POST /v1/cron/simular-operacion-11pm (movimientos ERP diarios)
-- ============================================================================

-- 1. Habilitar extensiones requeridas en Supabase
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS supabase_vault;

-- 2. Guardar secretos cifrados en Supabase Vault
--    IMPORTANTE: Reemplaza la URL real de Render y el mismo CRON_SECRET configurado en Render.
--    Si ya existen los secretos, elimínalos antes o actualízalos con vault.update_secret.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'cines_backend_url') THEN
    PERFORM vault.create_secret(
      'https://cines-unidos-api.onrender.com',
      'cines_backend_url',
      'URL base pública del backend FastAPI de Cines Unidos (sin barra final)'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'cines_cron_secret') THEN
    PERFORM vault.create_secret(
      'REEMPLAZAR_CON_EL_MISMO_CRON_SECRET_DE_RENDER',
      'cines_cron_secret',
      'Token compartido X-Cron-Secret para autenticar tareas programadas'
    );
  END IF;
END $$;

-- 3. Función helper para despertar el contenedor Docker (GET /health)
CREATE OR REPLACE FUNCTION public.wakeup_backend_cines()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_url text;
  v_req_id bigint;
BEGIN
  SELECT decrypted_secret INTO v_url
  FROM vault.decrypted_secrets
  WHERE name = 'cines_backend_url'
  LIMIT 1;

  IF v_url IS NULL THEN
    RAISE EXCEPTION 'Falta secreto cines_backend_url en Supabase Vault';
  END IF;

  SELECT net.http_get(
    url := rtrim(v_url, '/') || '/health',
    timeout_milliseconds := 60000
  ) INTO v_req_id;

  RETURN v_req_id;
END;
$$;

-- 4. Función helper para disparar endpoints POST /v1/cron/* con X-Cron-Secret
CREATE OR REPLACE FUNCTION public.disparar_cron_cines(
  p_endpoint text,
  p_timeout_ms integer DEFAULT 60000
)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_url text;
  v_secret text;
  v_req_id bigint;
BEGIN
  SELECT decrypted_secret INTO v_url
  FROM vault.decrypted_secrets
  WHERE name = 'cines_backend_url'
  LIMIT 1;

  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'cines_cron_secret'
  LIMIT 1;

  IF v_url IS NULL OR v_secret IS NULL THEN
    RAISE EXCEPTION 'Faltan secretos cines_backend_url o cines_cron_secret en Supabase Vault';
  END IF;

  SELECT net.http_post(
    url := rtrim(v_url, '/') || p_endpoint,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'X-Cron-Secret', v_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := p_timeout_ms
  ) INTO v_req_id;

  RETURN v_req_id;
END;
$$;

-- 5. Función auditora (01:15 AM VET): verifica que la tasa BCV de hoy quedó registrada;
--    si no existe o no quedó verificada, registra reintento y vuelve a invocar /v1/cron/bcv-sync.
CREATE OR REPLACE FUNCTION public.verificar_bcv_1am()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_hoy_ve date := (now() AT TIME ZONE 'America/Caracas')::date;
  v_verificado boolean := false;
  v_tasa_hoy boolean := false;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM public.cron_ejecuciones_log
    WHERE job_name = 'bcv_1am'
      AND fecha_operativa = v_hoy_ve
      AND verificado = true
  ) INTO v_verificado;

  SELECT EXISTS (
    SELECT 1
    FROM public.tasa_cambio_bcv
    WHERE tasa_usd > 0
      AND (
        (actualizado_en AT TIME ZONE 'America/Caracas')::date = v_hoy_ve
        OR fecha >= v_hoy_ve
      )
  ) INTO v_tasa_hoy;

  IF v_verificado AND v_tasa_hoy THEN
    INSERT INTO public.cron_ejecuciones_log (
      job_name, fecha_operativa, estado, verificado, origen, detalle_json, iniciado_en, finalizado_en
    ) VALUES (
      'bcv_1am_verificador',
      v_hoy_ve,
      'exitoso',
      true,
      'supabase_pg_cron_auditor',
      jsonb_build_object('resultado', 'tasa_bcv_verificada_en_bd', 'fecha_ve', v_hoy_ve)::text,
      now(),
      now()
    );
    RETURN 'OK: Tasa BCV verificada para ' || v_hoy_ve::text;
  END IF;

  -- Si no se verificó a la 1:00 AM, registra alerta de reintento y dispara nuevamente el sync
  INSERT INTO public.cron_ejecuciones_log (
    job_name, fecha_operativa, estado, verificado, origen, detalle_json, iniciado_en, finalizado_en
  ) VALUES (
    'bcv_1am_verificador',
    v_hoy_ve,
    'reintento',
    false,
    'supabase_pg_cron_auditor',
    jsonb_build_object('motivo', 'sync_1am_no_verificado_se_reintenta', 'fecha_ve', v_hoy_ve)::text,
    now(),
    now()
  );

  PERFORM public.disparar_cron_cines('/v1/cron/bcv-sync?reintentos=3', 60000);
  RETURN 'REINTENTO: Se disparó nuevamente /v1/cron/bcv-sync para ' || v_hoy_ve::text;
END;
$$;

-- 6. Eliminar versiones previas de estos jobs (idempotente) y registrar los 5 schedules
DO $$
DECLARE
  v_job text;
BEGIN
  FOREACH v_job IN ARRAY ARRAY[
    'cines_wakeup_1258am_ve',
    'cines_bcv_sync_0100am_ve',
    'cines_bcv_verify_0115am_ve',
    'cines_wakeup_0558am_ve',
    'cines_reporte_pdf_0600am_ve',
    'cines_wakeup_1058pm_ve',
    'cines_simulacion_erp_1100pm_ve'
  ] LOOP
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = v_job) THEN
      PERFORM cron.unschedule(v_job);
    END IF;
  END LOOP;
END $$;

-- 12:58 AM VET (04:58 UTC): Despierta Render Free
SELECT cron.schedule(
  'cines_wakeup_1258am_ve',
  '58 4 * * *',
  $$ SELECT public.wakeup_backend_cines(); $$
);

-- 01:00 AM VET (05:00 UTC): Sincroniza y verifica tasa BCV oficial
SELECT cron.schedule(
  'cines_bcv_sync_0100am_ve',
  '0 5 * * *',
  $$ SELECT public.disparar_cron_cines('/v1/cron/bcv-sync', 60000); $$
);

-- 01:15 AM VET (05:15 UTC): Verifica en PostgreSQL que efectivamente se actualizó y reintenta si faltó
SELECT cron.schedule(
  'cines_bcv_verify_0115am_ve',
  '15 5 * * *',
  $$ SELECT public.verificar_bcv_1am(); $$
);

-- 05:58 AM VET (09:58 UTC): Despierta Render Free antes del reporte ejecutivo
SELECT cron.schedule(
  'cines_wakeup_0558am_ve',
  '58 9 * * *',
  $$ SELECT public.wakeup_backend_cines(); $$
);

-- 06:00 AM VET (10:00 UTC): Genera PDF ejecutivo ReportLab y envía correo diario
SELECT cron.schedule(
  'cines_reporte_pdf_0600am_ve',
  '0 10 * * *',
  $$ SELECT public.disparar_cron_cines('/v1/cron/reporte-ejecutivo-6am', 60000); $$
);

-- 10:58 PM VET (02:58 UTC): Despierta Render Free antes de la jornada operativa nocturna
SELECT cron.schedule(
  'cines_wakeup_1058pm_ve',
  '58 2 * * *',
  $$ SELECT public.wakeup_backend_cines(); $$
);

-- 11:00 PM VET (03:00 UTC): Genera movimientos ERP aleatorios de varias sucursales para el cierre del día
SELECT cron.schedule(
  'cines_simulacion_erp_1100pm_ve',
  '0 3 * * *',
  $$ SELECT public.disparar_cron_cines('/v1/cron/simular-operacion-11pm', 60000); $$
);

-- Verificar jobs creados:
SELECT jobid, jobname, schedule, active FROM cron.job WHERE jobname LIKE 'cines_%' ORDER BY jobid;
