# Plans and renewal changes

Super admins manage plans at `/super-admin/plans`. **Add plan** opens an editor for the name, six- or twelve-month period, price, storage, cameras per event, AR allowance and branding features. Each card has Edit and Delete controls. Off-sale plans can be shown with the older-plans toggle. At least one plan must stay available.

Editing a plan preserves an immutable copy of its old terms for existing subscribers. Their current price, storage, camera allowance, features and end date remain unchanged. Deleting a plan removes it from sale; it does not delete subscribers or their purchased benefits. Deleted plans and immutable paid versions cannot be edited through the plan editor.

Studios with an active subscription can schedule or cancel their next plan on **Plan & billing**. Super admins can schedule it from the studio's plan actions too. Scheduling does not create a payment, write a billing ledger entry, extend the term or change current entitlements. The payment API rejects immediate upgrades and early renewals.

The selected plan is offered when the current term ends. The existing payment system requires the studio to complete renewal, or an admin to record an externally received renewal payment. Scheduling is not an automatic debit or a free activation. The billing page explains this. Prices and discounts are confirmed at renewal. If the selected plan has been deleted, the studio is prompted to choose an available plan.

Checkout fixes the selected plan's price and benefits in an immutable version. A later admin edit or deletion cannot rewrite a payment already in progress. Payment retries remain idempotent. Renewal replaces the old paid version and clears the scheduled choice.

## Deployment and checks

Apply `20261216000900_versioned_plan_catalog.sql` before starting the new application. Local mode applies it automatically on restart. It seeds existing plans without replacing price overrides, adds renewal selections, and protects paid versions against modification. The application must access these tables through its existing trusted database role; browser clients cannot edit billing fields.

`scripts/tests/check-plan-lifecycle.mjs` uses the actual actions, scheduling helper, checkout logic and billing SQL against disposable PostgreSQL/PGlite. It covers role checks, custom plans, edits/deletion, unchanged paid benefits, no-charge scheduling, cancellation, unavailable plans, immutable checkout and duplicate payment delivery. No live payment provider is used.
