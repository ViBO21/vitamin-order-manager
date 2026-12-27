-- Test-project only: allow isolated Web Push functions to manage test subscriptions.
-- Apply only to vitamin-order-manager-test (ocfktmzyriqbgckhnnji).

grant select, insert, update, delete on public.vom_push_subscriptions to service_role;
