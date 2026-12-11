-- Atomic order save functions used by the current Vitamin Order Manager frontend.
-- Safe to apply after supabase-setup.sql on a fresh project.
-- Existing production functions are replaced with the exact current definitions.

CREATE OR REPLACE FUNCTION public.create_vom_order_bundle_v2(p_order jsonb, p_items jsonb, p_reminders jsonb DEFAULT '[]'::jsonb, p_linked_reminder_ids uuid[] DEFAULT '{}'::uuid[], p_custom_reminder jsonb DEFAULT NULL::jsonb, p_new_customer jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_order_id uuid;
  v_customer_id uuid;
  v_product_id uuid;
  item jsonb;
  np jsonb;
begin
  if p_order is null or jsonb_typeof(p_order) <> 'object' then
    raise exception 'Invalid order payload';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'At least one order item is required';
  end if;
  if p_reminders is null or jsonb_typeof(p_reminders) <> 'array' then
    raise exception 'Invalid reminder payload';
  end if;

  if p_new_customer is not null then
    if nullif(trim(p_new_customer->>'name'),'') is null then
      raise exception 'New customer name is required';
    end if;
    insert into public.vom_customers(name,email,phone,note)
    values (
      trim(p_new_customer->>'name'),
      nullif(p_new_customer->>'email',''),
      nullif(p_new_customer->>'phone',''),
      nullif(p_new_customer->>'note','')
    )
    returning id into v_customer_id;
  else
    v_customer_id := nullif(p_order->>'customer_id','')::uuid;
  end if;
  if v_customer_id is null then raise exception 'Customer is required'; end if;

  insert into public.vom_orders(customer_id, order_date, total, status, notes, completed_at)
  values (
    v_customer_id,
    coalesce((p_order->>'order_date')::date, current_date),
    coalesce((p_order->>'total')::numeric, 0),
    coalesce(nullif(p_order->>'status',''), 'Új'),
    p_order->>'notes',
    nullif(p_order->>'completed_at','')::date
  )
  returning id into v_order_id;

  for item in select value from jsonb_array_elements(p_items)
  loop
    v_product_id := nullif(item->>'product_id','')::uuid;
    np := item->'new_product';
    if np is not null and jsonb_typeof(np)='object' then
      if nullif(trim(np->>'name'),'') is null then raise exception 'New product name is required'; end if;
      insert into public.vom_products(name,sku,price,cost_price,settlement_type,duration_days)
      values (
        trim(np->>'name'),
        nullif(np->>'sku',''),
        nullif(np->>'price','')::numeric,
        nullif(np->>'cost_price','')::numeric,
        coalesce(nullif(np->>'settlement_type',''),'purchase'),
        nullif(np->>'duration_days','')::integer
      )
      returning id into v_product_id;
    end if;

    insert into public.vom_order_items(
      order_id, product_id, product_name, quantity, unit_price, cost_unit_price, settlement_type
    )
    values (
      v_order_id,
      v_product_id,
      item->>'product_name',
      coalesce((item->>'quantity')::numeric,1),
      coalesce((item->>'unit_price')::numeric,0),
      nullif(item->>'cost_unit_price','')::numeric,
      nullif(item->>'settlement_type','')
    );
  end loop;

  if coalesce(array_length(p_linked_reminder_ids,1),0) > 0 then
    update public.vom_reminders
    set reorder_status='recorded', followup_order_id=v_order_id
    where id = any(p_linked_reminder_ids)
      and reminder_type='reorder'
      and completed=false
      and followup_order_id is null
      and reorder_status='pending';
  end if;

  insert into public.vom_reminders(
    order_id, customer_id, product_name, quantity, duration_days, due_date,
    reminder_type, note, completed, reorder_status, followup_order_id
  )
  select
    v_order_id,
    v_customer_id,
    r->>'product_name',
    nullif(r->>'quantity','')::integer,
    nullif(r->>'duration_days','')::integer,
    (r->>'due_date')::date,
    coalesce(nullif(r->>'reminder_type',''),'reorder'),
    r->>'note',
    coalesce((r->>'completed')::boolean,true),
    coalesce(nullif(r->>'reorder_status',''),'pending'),
    null
  from jsonb_array_elements(p_reminders) as reminders(r);

  if p_custom_reminder is not null then
    insert into public.vom_reminders(
      order_id, customer_id, product_name, due_date, due_time, note,
      completed, reminder_type, push_sent_at
    )
    values (
      v_order_id,
      v_customer_id,
      p_custom_reminder->>'product_name',
      (p_custom_reminder->>'due_date')::date,
      nullif(p_custom_reminder->>'due_time','')::time,
      p_custom_reminder->>'note',
      false,
      'custom',
      null
    );
  end if;

  return jsonb_build_object('order_id',v_order_id,'customer_id',v_customer_id);
end;
$function$;
REVOKE ALL ON FUNCTION public.create_vom_order_bundle_v2(jsonb,jsonb,jsonb,uuid[],jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_vom_order_bundle_v2(jsonb,jsonb,jsonb,uuid[],jsonb,jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_vom_order_bundle(p_order_id uuid, p_order jsonb, p_items jsonb, p_reorder_reminders jsonb DEFAULT '[]'::jsonb, p_delete_reminder_ids uuid[] DEFAULT '{}'::uuid[], p_linked_lifecycle jsonb DEFAULT '{}'::jsonb, p_custom_reminder jsonb DEFAULT NULL::jsonb, p_deactivate_custom_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r jsonb;
  item jsonb;
  np jsonb;
  v_product_id uuid;
begin
  if p_order_id is null or p_order is null or jsonb_typeof(p_order) <> 'object' then
    raise exception 'Invalid order update payload';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'At least one order item is required';
  end if;
  if p_reorder_reminders is null or jsonb_typeof(p_reorder_reminders) <> 'array' then
    raise exception 'Invalid reorder reminder payload';
  end if;

  update public.vom_orders
  set customer_id=(p_order->>'customer_id')::uuid,
      order_date=(p_order->>'order_date')::date,
      total=coalesce((p_order->>'total')::numeric,0),
      status=coalesce(nullif(p_order->>'status',''),'Új'),
      notes=p_order->>'notes',
      completed_at=nullif(p_order->>'completed_at','')::date
  where id=p_order_id;
  if not found then raise exception 'Order not found'; end if;

  delete from public.vom_order_items where order_id=p_order_id;
  for item in select value from jsonb_array_elements(p_items)
  loop
    v_product_id := nullif(item->>'product_id','')::uuid;
    np := item->'new_product';
    if np is not null and jsonb_typeof(np)='object' then
      if nullif(trim(np->>'name'),'') is null then raise exception 'New product name is required'; end if;
      insert into public.vom_products(name,sku,price,cost_price,settlement_type,duration_days)
      values (
        trim(np->>'name'),nullif(np->>'sku',''),
        nullif(np->>'price','')::numeric,nullif(np->>'cost_price','')::numeric,
        coalesce(nullif(np->>'settlement_type',''),'purchase'),
        nullif(np->>'duration_days','')::integer
      ) returning id into v_product_id;
    end if;
    insert into public.vom_order_items(
      order_id,product_id,product_name,quantity,unit_price,cost_unit_price,settlement_type
    ) values (
      p_order_id,v_product_id,item->>'product_name',
      coalesce((item->>'quantity')::numeric,1),
      coalesce((item->>'unit_price')::numeric,0),
      nullif(item->>'cost_unit_price','')::numeric,
      nullif(item->>'settlement_type','')
    );
  end loop;

  update public.vom_reminders
  set reorder_status=coalesce(nullif(p_linked_lifecycle->>'reorder_status',''),reorder_status),
      completed=coalesce((p_linked_lifecycle->>'completed')::boolean,completed),
      followup_order_id=case when p_linked_lifecycle ? 'followup_order_id'
        then nullif(p_linked_lifecycle->>'followup_order_id','')::uuid else followup_order_id end
  where followup_order_id=p_order_id and reminder_type='reorder';

  for r in select value from jsonb_array_elements(p_reorder_reminders)
  loop
    if nullif(r->>'id','') is not null then
      update public.vom_reminders
      set order_id=p_order_id,customer_id=(r->>'customer_id')::uuid,
          product_name=r->>'product_name',quantity=nullif(r->>'quantity','')::integer,
          duration_days=nullif(r->>'duration_days','')::integer,due_date=(r->>'due_date')::date,
          reminder_type='reorder',note=r->>'note',
          completed=coalesce((r->>'completed')::boolean,true),push_sent_at=null,
          reorder_status=coalesce(nullif(r->>'reorder_status',''),'pending'),followup_order_id=null
      where id=(r->>'id')::uuid and order_id=p_order_id and reminder_type='reorder';
      if not found then raise exception 'Reorder reminder not found for this order'; end if;
    else
      insert into public.vom_reminders(
        order_id,customer_id,product_name,quantity,duration_days,due_date,
        reminder_type,note,completed,push_sent_at,reorder_status,followup_order_id
      ) values (
        p_order_id,(r->>'customer_id')::uuid,r->>'product_name',
        nullif(r->>'quantity','')::integer,nullif(r->>'duration_days','')::integer,
        (r->>'due_date')::date,'reorder',r->>'note',
        coalesce((r->>'completed')::boolean,true),null,
        coalesce(nullif(r->>'reorder_status',''),'pending'),null
      );
    end if;
  end loop;

  if coalesce(array_length(p_delete_reminder_ids,1),0)>0 then
    delete from public.vom_reminders
    where id=any(p_delete_reminder_ids) and order_id=p_order_id and reminder_type='reorder';
  end if;

  if p_custom_reminder is not null then
    if nullif(p_custom_reminder->>'id','') is not null then
      update public.vom_reminders
      set customer_id=(p_custom_reminder->>'customer_id')::uuid,
          product_name=p_custom_reminder->>'product_name',
          due_date=(p_custom_reminder->>'due_date')::date,
          due_time=nullif(p_custom_reminder->>'due_time','')::time,
          note=p_custom_reminder->>'note',completed=false,
          reminder_type='custom',push_sent_at=null
      where id=(p_custom_reminder->>'id')::uuid and order_id=p_order_id and reminder_type='custom';
      if not found then raise exception 'Custom reminder not found for this order'; end if;
    else
      insert into public.vom_reminders(
        order_id,customer_id,product_name,due_date,due_time,note,completed,reminder_type,push_sent_at
      ) values (
        p_order_id,(p_custom_reminder->>'customer_id')::uuid,
        p_custom_reminder->>'product_name',(p_custom_reminder->>'due_date')::date,
        nullif(p_custom_reminder->>'due_time','')::time,p_custom_reminder->>'note',
        false,'custom',null
      );
    end if;
  elsif p_deactivate_custom_id is not null then
    update public.vom_reminders set completed=true
    where id=p_deactivate_custom_id and order_id=p_order_id and reminder_type='custom';
  end if;

  return p_order_id;
end;
$function$;
REVOKE ALL ON FUNCTION public.update_vom_order_bundle(uuid,jsonb,jsonb,jsonb,uuid[],jsonb,jsonb,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_vom_order_bundle(uuid,jsonb,jsonb,jsonb,uuid[],jsonb,jsonb,uuid) TO authenticated, service_role;
