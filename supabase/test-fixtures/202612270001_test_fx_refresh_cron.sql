-- Test-project only: daily Frankfurter EUR/HUF reference-rate refresh.
-- Apply only to vitamin-order-manager-test (ocfktmzyriqbgckhnnji); never production.

create extension if not exists pg_cron with schema pg_catalog;

do $$
declare existing_job bigint;
begin
  select jobid into existing_job
  from cron.job
  where jobname = 'vom-test-shop-exchange-rate'
  limit 1;

  if existing_job is not null then
    perform cron.unschedule(existing_job);
  end if;
end;
$$;

select cron.schedule(
  'vom-test-shop-exchange-rate',
  '15 5 * * *',
  $job$
    select net.http_post(
      url := 'https://ocfktmzyriqbgckhnnji.supabase.co/functions/v1/update-shop-exchange-rate-test',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', 'sb_publishable_7hcsXD7WJU2ayhWlfPZF6g_4pqP2NEi'
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 20000
    );
  $job$
);
