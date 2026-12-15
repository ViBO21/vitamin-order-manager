# Universal Business App Platform — Architecture Foundation

Status: discovery complete; implementation not started.
Date: 2026-12-15

## Product direction

Build a multi-tenant, white-label SaaS platform. One shared application and database serve multiple organizations. Each organization gets isolated data, its own users and roles, configurable branding, and a selectable set of business modules.

The Vitamin Order Manager remains operational and is not modified as part of this foundation work.

## Existing Vitamin Order Manager audit

- GitHub repository: `ViBO21/vitamin-order-manager`, default branch `main`.
- Current frontend is a single `index.html` application using the Supabase JavaScript client from a CDN. `package.json` currently contains Playwright as its only development dependency; this is not currently a Next.js application.
- Production Supabase project: `sygxbenfjjpwubilncat`, healthy, region `eu-west-1`.
- Production contains the active `vom_*` vitamin-specific tables and data. These are in use and must not be repurposed or destructively migrated.
- Production also contains a generic schema foundation: `organizations`, `memberships`, `customers`, `products`, `orders`, `order_items`, `reminders`, and `push_subscriptions`. These generic tables currently report zero rows.
- Generic tenant tables already have RLS enabled and policies scoped through `private.my_org_ids()`.
- Existing `create_workspace(text)` creates an organization and owner membership, but returns the first existing organization when the user already has a membership. This is not sufficient for a user who can belong to multiple organizations.
- Existing generic roles are `owner`, `admin`, and `member`. Platform-level administration, subscription entitlements, module configuration, branding, and custom-domain routing are not yet established.
- The existing test Supabase project is populated with test records; it is not an empty platform-development database and should not be repurposed without a deliberate reset/backup decision.
- Repository visibility currently reports as public. The frontend contains a Supabase URL and publishable/anon client key, but the inspected source did not contain service-role or other server-secret variable names. Keep all privileged secrets out of frontend code; confirm repository visibility is intentional before placing further proprietary platform code there.

## Architecture decisions

### 1. Separate product and infrastructure

Create a separate, private GitHub repository and a new Supabase project for the platform. Keep the existing Vitamin Order Manager repository and production Supabase project unchanged.

The current repository is being used only to hold this architecture note on the `platform-architecture` branch while the separate private repository is provisioned.

### 2. Multi-tenant data model

Use one shared database for the initial SaaS release. Every tenant-owned business record must carry a non-null `organization_id`. Enforce isolation in PostgreSQL RLS, not only in frontend filters.

Core control-plane entities:
- `organizations`: tenant identity, lifecycle state, locale, timezone.
- `memberships`: user-to-organization membership and organization role.
- `platform_admins`: privileged platform operators, checked server-side.
- `plans`, `subscriptions`, `subscription_events`: commercial plan and billing state.
- `modules`, `organization_modules`: available modules and per-tenant entitlements.
- `organization_branding`: logo, colors, product name and support details.
- `custom_domains`: verified domain-to-tenant mapping; defer activation until domain verification exists.
- `audit_events`: security-relevant administrative and tenant actions.

Business modules should use shared tenant-aware primitives where sensible:
- CRM: customers, contacts, notes, tasks.
- Products and inventory.
- Orders and order items.
- Services and appointments.
- Reminders and notifications.
- Sales pipeline and commissions.
- Reporting.

Do not force all business types into one generic mega-table. Keep module-owned tables typed and relational, with shared tenant and audit conventions.

### 3. Roles and access

Initial roles:
- Platform Admin: platform-wide support and subscription administration; privileged actions server-side only.
- Organization Owner: organization settings, billing, modules, members.
- Organization Admin: operational administration without platform privileges.
- Member: access limited by assigned capabilities.

Membership and module permissions must be checked on the server/database. Never trust a client-supplied organization ID or role.

### 4. White-label configuration

Each organization can configure:
- Display name, logo, favicon and brand colors.
- Enabled navigation items and modules.
- Business-specific labels, statuses and custom fields.
- Locale, currency and timezone.

Use a platform-owned default domain with tenant slugs for the first release. Add customer custom domains only after domain ownership verification and routing safeguards are implemented.

### 5. Technical stack proposal

- Frontend: TypeScript + React, with a maintainable component and route structure. Select the framework during the first implementation spike; prefer a server-capable framework if server-rendered public pages and server-side billing/webhooks are in scope.
- Backend/data: Supabase Postgres, Auth, RLS and Edge Functions.
- Validation: schema validation at API boundaries and database constraints for invariants.
- Tests: unit tests, integration tests, and mandatory two-tenant RLS isolation tests.
- Deployment: separate preview/staging and production environments; secrets managed in hosting/Supabase settings, never committed.

### 6. Migration approach for Vitamin Manager

Do not migrate or alter live Vitamin Order Manager data during platform foundation work.

First build the generic platform and a vitamin module in the new platform database. Then create a deliberate import/migration utility that maps vitamin-specific concepts (including settlement type, product cost snapshots, reorder cycles, completed-order profit rules, and reminders) into the new tenant-scoped schema. Test with synthetic or copied test data before any production import.

## Delivery sequence

1. Provision a private platform repository and a new empty Supabase project.
2. Scaffold the app, environments, CI, migrations and typed database client.
3. Implement organizations, memberships, invitations and tenant RLS.
4. Add security tests proving tenant A cannot read or write tenant B data.
5. Implement platform admin and organization administration.
6. Implement branding and module entitlements.
7. Port the Vitamin Order Manager as the first vertical module.
8. Add subscription lifecycle and billing provider integration.
9. Pilot with one non-vitamin business before broad release.

## Non-negotiable safety gates

- No schema or data changes to Vitamin Order Manager production during platform setup.
- No use of the populated VOM test project as a clean platform database.
- No platform super-admin capability in browser code.
- No tenant table without RLS and cross-tenant tests.
- No billing activation without verified webhook signatures and idempotent event processing.
- No customer custom domain before domain ownership verification.
