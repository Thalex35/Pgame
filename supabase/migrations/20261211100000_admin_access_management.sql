begin;

create or replace function public.submit_admin_access_request(requested_email text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_email text;
  existing_status text;
begin
  normalized_email := lower(trim(coalesce(requested_email,'')));
  if normalized_email = '' or position('@' in normalized_email) = 0 then
    raise exception 'A valid email address is required';
  end if;

  select status into existing_status
  from public.access_requests
  where lower(email) = normalized_email;

  if existing_status = 'approved' then
    return 'approved';
  end if;

  update public.access_requests
  set status='pending', created_at=now()
  where lower(email)=normalized_email;

  if not found then
    insert into public.access_requests(email,status)
    values(normalized_email,'pending');
  end if;

  return 'pending';
end;
$$;

create or replace function public.get_admin_accounts()
returns table(user_id uuid,email text,role text,approved boolean,created_at timestamptz)
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_owner() then
    raise exception 'Only the owner can manage administrators';
  end if;
  return query
    select au.user_id,u.email,au.role,au.approved,au.created_at
    from public.admin_users au
    left join auth.users u on u.id=au.user_id
    order by au.role desc, u.email;
end;
$$;

create or replace function public.set_admin_account_status(target_user_id uuid, should_be_approved boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner() then
    raise exception 'Only the owner can manage administrators';
  end if;
  if target_user_id=auth.uid() then
    raise exception 'The current owner cannot suspend or reactivate their own account';
  end if;
  update public.admin_users
  set approved=should_be_approved
  where user_id=target_user_id and role='admin';
  if not found then
    raise exception 'Administrator account not found';
  end if;
end;
$$;

create or replace function public.delete_admin_account(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if not public.is_owner() then
    raise exception 'Only the owner can manage administrators';
  end if;
  if target_user_id=auth.uid() then
    raise exception 'The current owner cannot delete their own account';
  end if;
  if exists(select 1 from public.admin_users where user_id=target_user_id and role='owner') then
    raise exception 'The owner account cannot be deleted';
  end if;
  delete from auth.users where id=target_user_id;
  if not found then
    raise exception 'Administrator account not found';
  end if;
end;
$$;

grant execute on function public.submit_admin_access_request(text) to anon, authenticated;
grant execute on function public.get_admin_accounts() to authenticated;
grant execute on function public.set_admin_account_status(uuid,boolean) to authenticated;
grant execute on function public.delete_admin_account(uuid) to authenticated;

commit;
