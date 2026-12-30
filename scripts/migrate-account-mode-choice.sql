-- StarYak Chat: Auswahl "Privat", "Gaming" oder "Beides" bei der Registrierung
alter table public.profiles drop constraint if exists profiles_account_mode_check;
alter table public.profiles add constraint profiles_account_mode_check
  check (account_mode is null or account_mode in ('personal', 'gaming_hub', 'combo'));

do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.set_account_mode(text)'::regprocedure);
  if position('personal' in v_def) = 0 then
    v_new := replace(v_def, '(''combo'', ''gaming_hub'')', '(''personal'', ''combo'', ''gaming_hub'')');
    if v_new = v_def then raise exception 'set_account_mode sieht anders aus als erwartet'; end if;
    execute v_new;
  end if;

  v_def := pg_get_functiondef('public.sy_support_apply(uuid, text, text, jsonb)'::regprocedure);
  if position('''personal''' in v_def) = 0 then
    v_new := replace(v_def, 'v_mode in (''combo'', ''gaming_hub'')', 'v_mode in (''personal'', ''combo'', ''gaming_hub'')');
    if v_new = v_def then raise exception 'sy_support_apply sieht anders aus als erwartet'; end if;
    execute v_new;
  end if;

  v_def := pg_get_functiondef('public.handle_new_user()'::regprocedure);
  if position('account_mode' in v_def) = 0 then
    v_new := replace(v_def, 'insert into public.profiles (id, display_name, phone, username)',
      'insert into public.profiles (id, display_name, phone, username, account_mode)');
    v_new := replace(v_new, 'values (new.id, v_display, new.phone, v_username)',
      'values (new.id, v_display, new.phone, v_username, case when new.raw_user_meta_data ->> ''account_mode'' in (''personal'', ''gaming_hub'', ''combo'') then new.raw_user_meta_data ->> ''account_mode'' end)');
    if position('account_mode end' in v_new) = 0 and position('''account_mode'' end)' in v_new) = 0 then
      raise exception 'handle_new_user sieht anders aus als erwartet';
    end if;
    execute v_new;
  end if;
end $$;
