-- Disable append-only ledger triggers only while clearing the sample organization.
create or replace function private.delete_sample_org_rows(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_table text;
  v_tables text[] := array[
    'document_shares', 'document_versions',
    'milestone_evidence', 'milestone_submissions', 'milestone_splits',
    'dispute_messages', 'disputes', 'lien_waivers', 'change_orders',
    'milestones', 'project_members', 'escrow_projects', 'contractors',
    'workflow_steps', 'ai_runs', 'communications', 'human_review_queue', 'workflow_runs',
    'document_chunks', 'prescreens', 'showings', 'contact_consents', 'asset_warranties',
    'automation_settings', 'screening_criteria',
    'review_disputes', 'review_responses', 'reviews', 'application_documents', 'bank_accounts',
    'work_order_events', 'work_orders',
    'payment_attempts', 'payments', 'rent_charges',
    'leases', 'applications', 'crm_activities', 'crm_leads',
    'notifications', 'messages', 'documents',
    'vendors', 'units', 'tenants', 'properties'
  ];
begin
  -- The escrow ledger is append-only even for service_role; disable its triggers only for this cleanup.
  if to_regclass('public.escrow_ledger') is not null then
    begin
      execute 'alter table public.escrow_ledger disable trigger escrow_ledger_no_update';
      execute 'alter table public.escrow_ledger disable trigger escrow_ledger_no_truncate';
      execute 'delete from public.escrow_ledger where org_id = $1' using p_org;
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_update';
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_truncate';
    exception when others then
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_update';
      execute 'alter table public.escrow_ledger enable trigger escrow_ledger_no_truncate';
      raise;
    end;
  end if;

  foreach v_table in array v_tables loop
    if to_regclass('public.' || v_table) is not null then
      execute format('delete from public.%I where org_id = $1', v_table) using p_org;
    end if;
  end loop;

  if to_regclass('public.renter_profiles') is not null then
    delete from public.renter_profiles
     where is_sample
        or user_id in (select u.id from auth.users u join private.demo_personas d on lower(d.email) = lower(u.email));
  end if;

  delete from public.bookmarks b
   where b.property_id in (select p.id from public.properties p where p.org_id = p_org)
      or b.user_id in (select u.id from auth.users u join private.demo_personas d on lower(d.email) = lower(u.email));

  delete from public.memberships m where m.org_id = p_org;

  -- Hosted Storage forbids direct DELETEs on storage.objects. Sample files fall back to
  -- /samples/sample-document.pdf; a later cron/storage pass can remove orphans via the Storage API.
  null;
end;
$$;
