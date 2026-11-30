-- Sample data so the dashboards render before real data exists. Everything is labeled "Sample" and lives in
-- the organization "Timeless Carat Properties (Sample)"; remove it with: select private.purge_sample_data();
-- Demo logins are created without passwords here (they cannot sign in). To enable them, run instead:
--   select private.seed_sample_data('{"landlord": "<pw>", "tenant": "<pw>", "gc": "<pw>", "sub": "<pw>", "inspector": "<pw>"}');
-- with passwords you keep out of git.
select private.seed_sample_data();
