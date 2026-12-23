-- Two leftover working tables were open to the public key: a one-row backup of a user's document and a temporary list. Server only from now on.
do $$ declare t text; begin
  foreach t in array array['tas_doc_backup_20261216', 'tas_tmp_locom_map'] loop
    if to_regclass(t) is not null then
      execute format('alter table %I enable row level security', t);
      execute format('revoke all on %I from anon, authenticated', t);
    end if;
  end loop;
end $$;
