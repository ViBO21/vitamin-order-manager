-- Test-project only: allow the test Edge Functions to read VAPID values
-- from Supabase Vault without exposing the private key to client roles.
-- Apply only to vitamin-order-manager-test (ocfktmzyriqbgckhnnji).

create or replace function public.get_vom_test_vapid_config()
returns jsonb
language sql
stable
security definer
set search_path = vault, pg_temp
as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb)
  from vault.decrypted_secrets
  where name in (
    'vom_test_vapid_public_key',
    'vom_test_vapid_private_key',
    'vom_test_vapid_subject'
  );
$$;

revoke all on function public.get_vom_test_vapid_config() from public, anon, authenticated;
grant execute on function public.get_vom_test_vapid_config() to service_role;
