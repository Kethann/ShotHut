-- data-safety: catalog rows only (prices, logins, features of plans for sale; frozen paid copies untouched) and
-- tenants.custom_domain cleared because own domains were withdrawn for every plan. No accounts, photos or storage change.
-- Plans: team logins per plan; no plan includes an own domain or an own-branded app.
-- Studios that have paid keep their price and storage: paid subscriptions point at frozen plan copies, which are never
-- updated. Those copies may still say "own domain" or "own app", but the app no longer honours that for any plan.

alter table public.plan_settings
  add column if not exists team_logins integer not null default 25 check (team_logins between 1 and 500);

-- The three plans on sale, back to their original prices if an earlier draft of this change lowered them.
-- A price the super admin set by hand is left alone.
update public.plan_settings set price_inr = 24999 where slab_id = 'essential_12m' and not is_frozen and price_inr = 14999;
update public.plan_settings set price_inr = 44999, base_gb = 750 where slab_id = 'professional_12m' and not is_frozen and price_inr = 29999 and base_gb = 700;
update public.plan_settings set price_inr = 89999 where slab_id = 'signature_12m' and not is_frozen and price_inr = 79999;
-- A Starter plan from that draft is taken off sale (kept, so anything that refers to it still resolves).
update public.plan_settings set is_active = false, is_deleted = true where slab_id = 'starter_12m' and not is_frozen;

update public.plan_settings set team_logins = 3, best_for = 'Solo photographers starting with live galleries and AR albums'
 where slab_id = 'essential_12m' and not is_frozen;
update public.plan_settings set team_logins = 8, best_for = 'Busy wedding studios with a small team'
 where slab_id = 'professional_12m' and not is_frozen;
update public.plan_settings set team_logins = 20, best_for = 'Album labs, agencies and multi-team studios'
 where slab_id = 'signature_12m' and not is_frozen;

update public.plan_settings set custom_domain = false, white_label = false where not is_frozen;

-- Own domains are switched off for everyone: studios use the shared address again.
update public.tenants set custom_domain = null where custom_domain is not null;
