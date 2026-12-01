-- auth.identities.email is generated on hosted Supabase; do not insert it.
create or replace function private.ensure_demo_auth_user(p_email text, p_username text, p_persona text, p_password text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_has_password boolean;
  v_hash text;
  v_meta jsonb;
begin
  v_meta := jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'demo', true, 'demo_persona', p_persona);

  select u.id into v_id from auth.users u where lower(u.email) = lower(p_email) limit 1;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and column_name = 'encrypted_password'
  ) into v_has_password;

  if v_id is not null then
    if v_has_password then
      if p_password is not null and char_length(p_password) >= 16 then
        v_hash := extensions.crypt(p_password, extensions.gen_salt('bf'));
        update auth.users
           set encrypted_password = v_hash,
               email_confirmed_at = coalesce(email_confirmed_at, now()),
               raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || v_meta,
               raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('username', p_username),
               updated_at = now(),
               banned_until = null,
               deleted_at = null
         where id = v_id;
      else
        update auth.users
           set email_confirmed_at = coalesce(email_confirmed_at, now()),
               raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || v_meta,
               raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('username', p_username),
               updated_at = now(),
               banned_until = null,
               deleted_at = null
         where id = v_id;
      end if;
    else
      update auth.users
         set email_confirmed_at = coalesce(email_confirmed_at, now()),
             raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('username', p_username)
       where id = v_id;
      begin
        update auth.users
           set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || v_meta
         where id = v_id;
      exception when undefined_column then
        null;
      end;
    end if;
  elsif v_has_password then
    if p_password is null or char_length(p_password) < 16 then
      raise exception 'A demo password of at least 16 characters is required to create demo users';
    end if;
    v_id := gen_random_uuid();
    v_hash := extensions.crypt(p_password, extensions.gen_salt('bf'));
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, recovery_token, email_change, email_change_token_new,
      email_change_token_current, phone_change, phone_change_token, reauthentication_token,
      is_sso_user, is_anonymous
    ) values (
      '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', lower(p_email), v_hash,
      now(), v_meta, jsonb_build_object('username', p_username),
      now(), now(),
      '', '', '', '',
      '', '', '', '',
      false, false
    );
    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (
      gen_random_uuid(), v_id,
      jsonb_build_object('sub', v_id::text, 'email', lower(p_email)),
      'email', v_id::text,
      now(), now(), now()
    )
    on conflict do nothing;
  else
    insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
    values (lower(p_email), now(), jsonb_build_object('username', p_username))
    returning id into v_id;
    begin
      update auth.users set raw_app_meta_data = v_meta where id = v_id;
    exception when undefined_column then
      null;
    end;
  end if;

  update public.profiles
     set username = p_username, email = lower(p_email), updated_at = now()
   where id = v_id;

  return v_id;
end;
$$;

--------------------------------------------------------------------------------
-- Vault-held demo password
--------------------------------------------------------------------------------
