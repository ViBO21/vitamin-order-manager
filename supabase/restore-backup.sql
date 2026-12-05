-- Atomic restore for Vitamin Order Manager JSON backups.
-- Run once in the Supabase SQL Editor. Uses SECURITY INVOKER so table RLS remains active.

create or replace function public.vom_restore_backup(p_backup jsonb, p_mode text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_table text;
  v_tables text[] := array[
    'vom_customers',
    'vom_products',
    'vom_orders',
    'vom_order_items',
    'vom_reminders'
  ];
  v_delete_order text[] := array[
    'vom_order_items',
    'vom_reminders',
    'vom_orders',
    'vom_customers',
    'vom_products'
  ];
  v_count integer := 0;
  v_rows integer;
  v_updates text;
begin
  if v_uid is null then
    raise exception 'Bejelentkezés szükséges a visszaállításhoz.';
  end if;

  if jsonb_typeof(p_backup) <> 'object'
     or p_backup->>'format' <> 'Vitamin Order Manager backup'
     or p_backup->>'version' <> '1'
     or jsonb_typeof(p_backup->'tables') <> 'object' then
    raise exception 'Érvénytelen vagy nem támogatott mentésfájl.';
  end if;

  if p_mode not in ('replace', 'merge') then
    raise exception 'Ismeretlen visszaállítási mód.';
  end if;

  for v_table in select jsonb_object_keys(p_backup->'tables')
  loop
    if not (v_table = any(v_tables)) then
      raise exception 'A mentés ismeretlen adattáblát tartalmaz: %', v_table;
    end if;
    if jsonb_typeof(p_backup->'tables'->v_table) <> 'array' then
      raise exception 'A(z) % adattábla adatai nem tömb formátumúak.', v_table;
    end if;
    if exists (
      select 1
      from jsonb_array_elements(p_backup->'tables'->v_table) as item(value)
      where jsonb_typeof(item.value) <> 'object'
         or item.value->>'id' is null
    ) then
      raise exception 'A(z) % adattábla legalább egy rekordja hibás vagy ID nélküli.', v_table;
    end if;
  end loop;

  if p_mode = 'replace' then
    foreach v_table in array v_tables
    loop
      if not (p_backup->'tables' ? v_table) then
        raise exception 'Teljes cseréhez mind az öt adattáblának szerepelnie kell a mentésben.';
      end if;
    end loop;

    foreach v_table in array v_delete_order
    loop
      execute format('delete from public.%I', v_table);
    end loop;
  end if;

  foreach v_table in array v_tables
  loop
    if p_backup->'tables' ? v_table then
      select string_agg(format('%1$I = excluded.%1$I', a.attname), ', ' order by a.attnum)
      into v_updates
      from pg_attribute a
      where a.attrelid = format('public.%I', v_table)::regclass
        and a.attnum > 0
        and not a.attisdropped
        and a.attname <> 'id'
        and a.attgenerated = '';

      if p_mode = 'merge' and v_updates is not null then
        execute format(
          'insert into public.%1$I select * from jsonb_populate_recordset(null::public.%1$I, $1) on conflict (id) do update set %2$s',
          v_table, v_updates
        ) using p_backup->'tables'->v_table;
      else
        execute format(
          'insert into public.%1$I select * from jsonb_populate_recordset(null::public.%1$I, $1) on conflict (id) do nothing',
          v_table
        ) using p_backup->'tables'->v_table;
      end if;

      v_rows := jsonb_array_length(p_backup->'tables'->v_table);
      v_count := v_count + v_rows;
    end if;
  end loop;

  return jsonb_build_object(
    'success', true,
    'mode', p_mode,
    'processed_records', v_count
  );
end;
$$;

revoke all on function public.vom_restore_backup(jsonb, text) from public, anon;
grant execute on function public.vom_restore_backup(jsonb, text) to authenticated;
