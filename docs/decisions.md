# Decisions Log — Accounting Ecosystem

**Sumber:** `architecture.md` §10 Open Questions

## Locked 2026-04-23 — architecture defaults accepted

User approved all defaults from architecture.md §10.

| # | Question | Decision |
|---|----------|----------|
| Q1 | PK identifier | **ULID** (sortable, lebih pendek dari UUID v4) |
| Q2 | Tenancy migration library | **Roll-own ringkas** (skip `stancl/tenancy`, PostgreSQL DB-per-tenant lebih sederhana custom). *Superseded 2026-11-19: default kini shared database (pooled) — lihat "shared database multi-tenant".* |
| Q3 | Eventing model v1 | **In-process (Laravel Events)**. Outbox pattern ditunda ke v2 saat webhook jadi first-class |
| Q4 | Filament panel layout | **Satu panel per app** (`/admin-accounting`, `/admin-payroll`, dll) — isolasi clean per spec 2.2 |
| Q5 | `ecosystem_control` DB engine | **PostgreSQL** (konsisten dengan tenant DBs) |
| Q6 | Monorepo tool | **Composer path repositories** (cukup untuk scale v1, no nx/monorepo-builder) |
| Q7 | Code style + static analysis | **Laravel Pint default + PHPStan level 7** |
| Q8 | Test framework | **Pest** |

## Locked 2026-04-23 — naming revision (monorepo structure)

User revisi struktur monorepo agar lebih ringkas:

- `packages/ecosystem-*` → `modules/*` (drop `packages/` wrapper + `ecosystem-` prefix)
- Composer vendor: `akunta/core`, `akunta/rbac`, `akunta/audit`, `akunta/ui`, `akunta/api-client`
- PSR-4 namespace: `Akunta\Core\`, `Akunta\Rbac\`, `Akunta\Audit\`, `Akunta\Ui\`, `Akunta\ApiClient\`
- ServiceProvider class: `CoreServiceProvider`, `RbacServiceProvider`, dll (no `Ecosystem` prefix)
- Publish tag renamed: `ecosystem-rbac-config` → `akunta-rbac-config`

**Why:** simpler, shorter paths, less repetition.

**How to apply:** Semua referensi ke package name di docs + code pakai bentuk baru. Saat scaffold Laravel apps nanti, `composer require akunta/core` (bukan `akunta/ecosystem-core`).

## How to Use

- Baru lihat saat perlu cek rationale / lock status keputusan teknis.
- Kalau ada keputusan baru yang locked, append ke bawah dengan tanggal.

## Locked 2026-04-23 — step 2 done (modules/core built)

`modules/core` implementation landed:

- `HookManager` — filter chain (addFilter/apply with priority), fire event dispatcher, has/listeners/reset helpers
- `Actions/BaseAction` — authorize / fireBefore / fireAfter / fireFailed / applyFilter / runInTransaction / audit helpers
- `Contracts/AuditLogger` — interface (decouples core ↔ audit module)
- `Exceptions/HookAbortException` — before_* listener veto mechanism
- `Hooks` — v1 minimum constants (spec §6.1)
- `Facades\Hooks` + `CoreServiceProvider` (hooks singleton binding)
- Pest tests: `HookManagerTest` (10 cases), `BaseActionTest` (9 cases)
- `phpunit.xml.dist` per-module + root-level

## Locked 2026-04-23 — step 3 done (modules/audit built)

`modules/audit` implementation landed:

- Migration `audit_log` table — ULID PK, JSON metadata, 3 indexes (action+time, resource lookup, actor), `timestampTz` created_at. Prod-only DB hardening (REVOKE UPDATE/DELETE) documented in migration comment.
- `Models/AuditLog` Eloquent — HasUlids, metadata→array cast, `CREATED_AT` only. Blocks `updating`/`deleting` Eloquent events → throws `ImmutableAuditException`.
- `AuditLogger` concrete impl — implements `Akunta\Core\Contracts\AuditLogger`. Fallback actor ke `auth()->id()`. Captures request IP + user_agent (truncated 512 chars).
- `Exceptions/ImmutableAuditException`
- `AuditServiceProvider` — bind contract → impl, load migrations unconditionally (previously gated by `runningInConsole`, removed).
- Contract updated (core): added `?string $actorUserId = null` to `AuditLogger::record()`.
- `BaseAction::audit()` forwards new actor param.
- Pest tests: `AuditLoggerTest` (8 cases), `ImmutabilityTest` (5 cases).
- Same fix ke `RbacServiceProvider`: migrations load unconditionally.

## Locked 2026-04-23 — step 4 done (modules/rbac built)

`modules/rbac` implementation landed:

- 8 migrations: `tenants`, `entities` (self-ref parent), `apps`, `users`, `permissions` (app-scoped unique code), `roles` (tenant-scoped, self-ref parent, is_preset), `role_permissions` (pivot), `user_app_assignments` (core tuple + valid_from/until + revoked_at).
- Models (7): `Tenant`, `Entity`, `App`, `User`, `Permission`, `Role`, `UserAppAssignment`.
  - `User` extends `Foundation\Auth\User` (Authenticatable + Notifiable). Password column `password_hash` (overridden via `getAuthPassword`). `hasPermission(code, entityId?)` resolver.
  - `UserAppAssignment::isActive()` — checks `revoked_at` null + `valid_from <= now < valid_until`.
- Services: `PermissionRegistry` (idempotent register/registerMany/forApp/all — throws if app missing), `AssignmentService` (assign/revoke fires `USER_ROLE_ASSIGNED`/`USER_ROLE_REVOKED`, idempotent revoke).
- Pest tests: `PermissionRegistryTest` (5), `AssignmentServiceTest` (5), `UserPermissionTest` (9). Total 19.
- SQLite TestCase with `foreign_key_constraints: true` (catches broken FKs).

**Deferred to later steps:**
- `api_tokens` table (build with step 9 auto-journal API)
- Policy per-resource classes (app-level, not rbac)
- Role inheritance logic (schema ready, resolution deferred)

## Locked 2026-04-23 — step 5 done (apps/accounting scaffolded)

`apps/accounting` scaffolded and smoke-tested:

- **Stack bumped:** PHP 8.5.5 locally (Homebrew reinstall dropped icu4c 74 linkage; 8.5 satisfies `^8.3` caret in every module). Composer 2.9.7. Spec minimum `^8.3` unchanged.
- **Laravel 11 skeleton** via `composer create-project laravel/laravel apps/accounting "^11.0"`.
- **Composer wiring:** path repos to `../../modules/{core,rbac,audit,ui,api-client}` with `symlink: true`. Require akunta modules at `@dev` (path repos publish `dev-main`). Vendor symlinks verified under `vendor/akunta/*`.
- **Filament v3 panel:** `AccountingPanelProvider` at `id('accounting')` + `path('admin-accounting')` per decision Q4. Registered via `bootstrap/providers.php`. Root `/` still ships Laravel welcome (200).
- **Auth model swapped:** `config/auth.php` → `Akunta\Rbac\Models\User::class` (rbac owns users table). Laravel 11 default `0001_01_01_000000_create_users_table` (bundled users + sessions + password_reset_tokens) deleted; replaced with `0001_01_01_000003_create_sessions_and_password_resets_tables.php` — sessions.user_id as `string(26)` to match ULID, no FK. `App\Models\User` + `UserFactory` removed. `DatabaseSeeder` emptied.
- **Config:** `config/database.php` adds `ecosystem_control` (PG, env CONTROL_DB_*) + `tenant` template (database=null, swapped at runtime) connections. `config/tenancy.php` holds resolver options (header `X-Tenant-Slug`, subdomain parser with `localhost` default, reserved words, JWT claim `tenant_id`, db prefix `tenant_`, exempt paths).
- **TenantResolver middleware:** `app/Http/Middleware/TenantResolver.php` resolves slug via (1) `X-Tenant-Slug` header, (2) subdomain suffix match, (3) JWT attribute. Loads `Tenant` via `Tenant::on('ecosystem_control')`, swaps default DB connection to `tenant` with `Config::set` + `DB::purge`, binds Tenant singleton + `tenant` alias. Exempt list: `/`, `/up`, `/oauth/*`, `/api/v1/tenants/*`, `/livewire/*`, `/_ignition/*`.
  - **Registered globally via `$middleware->append(...)`** in `bootstrap/app.php`. Note: `prependToGroup('web', ...)` does NOT work — Filament panel routes are labeled `⇂ web` in `route:list` but Filament builds its middleware stack from the panel `middleware()` array directly, not via the 'web' alias, so group registrations skip panel routes.
- **Env:** `.env.example` rewritten — `APP_MODE=self_hosted`, `USE_MAIN_TIER=false`, `APP_LOCALE=id`, `APP_TIMEZONE=Asia/Jakarta`, PG control/tenant DBs, Redis session/cache/queue per spec 4.7.B-C.
- **Migrations clean:** `migrate:fresh` runs 12 migrations (3 Laravel defaults — cache, jobs, sessions/resets; 1 audit; 8 rbac).
- **Smoke test (sqlite dev .env):** `/up` 200, `/` 200, `/admin-accounting` no-slug → 400 (middleware throws), fake-slug → 500 (control DB PG not running locally — expected).

**Deferred to later steps:**
- Tenant provisioning flow (create tenant_<ulid> DB + run migrations) → step 12.
- Actual PG local infra wiring + integration test with real tenant → when infra standup done.
- Auto-journal API + scoped tokens → step 9.
- Domain resources (COA, Journal, Period) → steps 6–8.

## Locked 2026-04-23 — step 6 done (accounts + periods + COA seed)

Decision: Double-Entry domain (accounts, periods, journals, tax_codes, attachments, templates) lives inside `apps/accounting/database/migrations/` + `apps/accounting/app/Models/`. **Not** extracted to a `modules/accounting-core` package at v1. Rationale: Payroll/Cash-Mgmt access the Second-Tier hub via the Auto-Journal REST API (arch §3.1), not direct model imports — so shared package buys nothing. Can extract later if a future app needs direct model access.

Landed:

- Migration `accounts` — ULID PK, `entity_id` FK to `entities` (rbac) cascadeOnDelete, `code` + `name`, `parent_account_id` self-ref nullOnDelete, `type` (asset/liability/equity/revenue/expense/cogs/other), `normal_balance` (debit/credit), `is_postable` + `is_active` bool. UQ(entity_id, code) + index (entity_id, type) + (entity_id, parent_account_id).
- Migration `periods` — ULID PK, `entity_id` FK cascadeOnDelete, `name`, `start_date`/`end_date`, `status` (open/closing/closed, default open), `closed_at` + `closed_by` FK to users nullOnDelete. UQ(entity_id, start_date) + index (entity_id, status).
- Models `App\Models\Account` + `App\Models\Period` — HasUlids trait, fillable, casts, relations (entity, parent/children for Account; entity, closedBy for Period). Period exposes `STATUS_*` constants + `isOpen()`/`isClosed()` helpers.
- Seeder `CoaTemplateSeeder::run(string $entityId)` — Indonesian 4-digit COA per spec §8.4. Template constant holds 46 rows covering 1xxx–7xxx with parent hierarchy. Parent rows non-postable aggregators (1000, 1100, 1200, 2000, 2100, 2200, 3000, 4000, 5000, 6000, 7000), leaves postable. Seeder refuses to run without an entity id (warning, no action) — it's for tenant-setup flow, not `db:seed`.
- Smoke verified: 14 migrations run clean on sqlite; seeder against scratch entity produces 46 accounts (35 postable + 11 parents), `1101 Kas`.parent = `1100`, `1000 Aktiva`.children = `1100, 1200`.

**Deferred to later steps:**
- Journal + JournalEntries + balance CHECK constraint → step 7.
- Journal templates, tax_codes, attachments → step 7 onwards.
- Tenant-setup wizard that calls `CoaTemplateSeeder` per spec §7 setup flow → step 12.

## Locked 2026-04-23 — step 7 done (Journal domain + actions + tests)

Landed:

- Migration `journals` — ULID PK, entity/period FK cascadeOnDelete, `type` (general/adjustment/closing/reversing/opening), `number`, `date`, `reference`, `memo`, `source_app` (default 'accounting') + `source_id`, `idempotency_key` UQ, `status` (draft/posted/reversed, default draft), `posted_at` + `posted_by` FK nullOnDelete, `reversed_by_journal_id` self-ref, `created_by`. UQ(entity_id, period_id, number) + UQ(idempotency_key) + indexes (entity,period,date), (entity,status), (source_app,source_id).
- Migration `journal_entries` — ULID PK, `journal_id` FK cascadeOnDelete, `line_no` int, `account_id` FK, `debit`/`credit` decimal(20,2) default 0, `memo`, `metadata` JSON. UQ(journal_id, line_no). **Per-line DB CHECK constraint** `debit >= 0 AND credit >= 0 AND NOT (debit > 0 AND credit > 0)` applied on pgsql/mysql/mariadb; skipped on sqlite (SQLite forbids post-create ADD CONSTRAINT). Full balance check (SUM(D)=SUM(C)) enforced at Action layer, not DB trigger — cross-driver trigger is too brittle for v1, Action-level transaction wrap is sufficient per contract #4.
- Models `Journal` (STATUS_* + TYPE_* constants, `$attributes` default status=draft/type=general/source_app=accounting, casts, relations entity/period/entries/postedBy/createdBy/reversedBy, `totalDebit()`/`totalCredit()`/`isBalanced()` using `bccomp` for decimal safety) + `JournalEntry` (`$timestamps=false`, decimal:2 casts, metadata array cast, relations journal/account).
- `App\Exceptions\JournalException` — static factories `unbalanced`, `periodNotOpen`, `accountNotPostable`, `notDraft`, `notPosted`, `noEntries`, `entityMismatch`. Single exception type per domain so callers can catch narrow.
- `PostJournalAction` — `execute(Journal, ?User)`: Gate::authorize('journal.post', $journal) → validate (status must be draft, period must be open, all accounts is_postable AND same entity_id, balance) → dispatch `journal.before_post` (listener may throw `HookAbortException` to veto) → DB::transaction { forceFill status/posted_at/posted_by + AuditLogger::record } → dispatch `journal.after_post` → return refreshed. Balance check uses `bccomp` via `Journal::isBalanced()`.
- `ReverseJournalAction` — `execute(Journal, ?User, ?string $reason)`: authorize 'journal.reverse' → require status=posted → before_reverse → transaction { create reversing Journal with number `<orig>-R`, type=reversing, status=posted, source_id=orig.id; copy entries with debit/credit swapped; mark original status=reversed, reversed_by_journal_id=reversal.id; audit } → after_reverse (fires with 3 payload args: original, reversal, user).
- Gates registered in `AppServiceProvider::boot()` — `Gate::define('journal.post', ...)` + `'journal.reverse'`, both delegating to `$user?->hasPermission($ability, $entity_id)`. Closures typed `?User` for null safety.
- **Pest 3** installed in `apps/accounting` (`pestphp/pest:^3.0 + pest-plugin-laravel:^3.0 -W` — Pest 2 incompatible with Laravel 11's PHPUnit 11). `tests/Pest.php` binds `RefreshDatabase`, `phpunit.xml` enables sqlite `:memory:` for `testing` env.
- Pest tests `tests/Feature/Journal/` — 12 cases, 32 assertions, all green:
  - PostJournalActionTest (8): posts balanced journal + audit; fires before + after; `HookAbortException` vetos; rejects unbalanced / closed period / non-postable / already-posted / cross-entity account.
  - ReverseJournalActionTest (4): mirror debit/credit swap + original marked reversed + link set; fires before + after hooks; writes audit; rejects non-posted source.
- **E2E smoke** via `artisan tinker`: fresh migrate → seed COA (46 accts) → create period + user → post Rp 250.000 cash sale journal (D:1101, C:4101) → verify status=posted + audit entry; reverse → mirror journal number `SMOKE-001-R`, type=reversing, totals 250000/250000 balanced; original status=reversed + reversed_by link.

**Learnings saved (caveats for later):**

1. **HookManager must resolve dispatcher lazily for Event::fake to intercept.** Originally `HookManager::fire()` used the Dispatcher injected at construct time (singleton). `Event::fake()` swaps the 'events' container binding but HookManager's reference is stale → `Event::assertDispatched` fails because the fake never sees the dispatch. Fixed in `modules/core/src/HookManager.php` — `fire()` now resolves `app('events')` on every call, with fallback to the injected `$events` when running outside Laravel. Keeps HookManager testable without custom test helpers.
2. **Laravel Gate denies guests on closures without nullable user type hint.** `Gate::define('journal.post', fn () => true)` returns false when called for a guest (null user) because Laravel's ability resolver skips closures it can't prove accept null. Use `fn (?\Illuminate\Contracts\Auth\Authenticatable $user = null) => true` in tests, or authenticate a user first. Test suite uses the former (Gate bypass for Action-layer coverage; RBAC permission resolution tested separately at rbac module).
3. **Laravel 11 `Model::create([...])` does NOT populate DB column defaults onto the model instance.** Set `protected $attributes = [...]` on models so application code can rely on `$j->status` being `'draft'` right after `Journal::create()` without needing `fresh()`. Applied to `Journal` (status/type/source_app) + `Period` (status).
4. **PHP 8.5 deprecates `PDO::MYSQL_ATTR_SSL_CA` constant.** Laravel 11's shipped `vendor/laravel/framework/config/database.php` still uses the old constant → Pest 3 / PHPUnit 11 counts every test as `DEPR` (informational, not failure — `32 assertions` pass, exit 0). Workarounds applied: `displayDetailsOnTestsThatTriggerDeprecations="false"` + error_reporting ini in `phpunit.xml`, rewrote app's `config/database.php` mysql/mariadb SSL CA option to use the `Pdo\Mysql::ATTR_SSL_CA` constant when defined. Root cause is in vendor/ — fully suppressable only by pinning PHP 8.3/8.4 in CI, or waiting for Laravel 11.x to patch config.

**Deferred to later steps:**
- Journal #number auto-generation per entity+period (currently caller supplies) → add to Action or model boot when building Filament resource.
- Journal templates, tax_codes, attachments tables → step 8+.
- Period close action (`period.before_close` / `after_close` hooks) → step 8.
- Filament resources for COA / Journal / Period / EntitySwitcher → step 8.
- Auto-journal `/api/v1/journals` endpoint + `idempotency_key` dedup path → step 9.

## Locked 2026-04-23 — step 8 done (Filament resources)

Landed:

- **User model subclass** `App\Models\User` extends `Akunta\Rbac\Models\User`, implements `Filament\Models\Contracts\HasTenants`. `config/auth.php` points to it. `getTenants()` returns Entities user is assigned to (via `user_app_assignments`), plus all entities in the tenant when the user holds any tenant-wide (entity_id=null) assignment. `canAccessTenant()` verifies assignment covers target entity. rbac module stays Filament-free.
- **Panel tenancy**: `AccountingPanelProvider::panel()` adds `->tenant(\Akunta\Rbac\Models\Entity::class)` + `->tenantMenuItems([])`. Filament routes become `/admin-accounting/{tenant}/{resource}` with built-in entity switcher. Resources opt in via `protected static ?string $tenantOwnershipRelationshipName = 'entity'` (matches the `entity()` belongsTo on Account/Period/Journal).
- **AccountResource** — Forms: code + name + type/normal_balance selects (spec §8.4 Indonesian labels), parent_account_id select filtered to `is_postable=false` aggregators (self excluded), is_postable + is_active toggles with defaults. Table: code-sorted, badges for type + normal_balance, boolean icons for flags, ternary filters. Navigation group "Chart of Accounts", label "Akun".
- **PeriodResource** — Forms: name, start_date, end_date (`afterOrEqual('start_date')`). Table: status badge (success/warning/gray), closed_at dateTime. Custom "Close Period" action (confirmable, visible only on open periods) flips status to closed + stamps closed_at/closed_by = auth()->id(). Edit action hidden on closed periods.
- **JournalResource** — Forms: header section (Period select filtered to open periods, Type select w/ Indonesian labels, Date + Number + Reference + Memo) + Entries repeater (relationship-bound, Account select filtered to `is_postable AND is_active` ordered by code, debit/credit numeric, memo, line_no auto-assigned via `mutateRelationshipDataBeforeCreateUsing` counter). Table: number + date + type badge + memo (40 chars, tooltip), `entries_sum_debit` as IDR money, status badge, posted_at toggled. **Header actions: Post** (confirmable, visible on draft → calls `PostJournalAction`, catches Throwable → red notification w/ exception message; green notification on success), **Reverse** (confirmable + reason textarea, visible on posted → calls `ReverseJournalAction`). Edit hidden once not draft.
- **TenantResolver dev exemption**: `config/tenancy.php::exempt_paths` adds `/admin-accounting` + `/admin-accounting/*` explicitly. **Dev-only** — tenant DB provisioning is deferred to step 12; until then Filament's Entity (Filament-tenant) runs on the default sqlite/PG DB. Re-enable the guard once SaaS tenant DB provisioning lands.
- **Seeded dev fixture** via tinker: `Tenant(dev)` + `Entity(PT Skeleton)` + 46-row COA + `User(admin@test/secret)` + `Role(dev-admin)` with `journal.post` + `journal.reverse` + `journal.view` permissions + UserAppAssignment. Ready for login-smoke.
- **Route + panel smoke** (`artisan serve`): `/admin-accounting` → 302 (login redirect), `/admin-accounting/login` → 200 (renders). Routes show `/admin-accounting/{tenant}/accounts|periods|journals` + create/edit subpaths. No errors in log.
- **Journal tests still green** after `App\Models\User` swap: 12 tests, 32 assertions (DEPR noise only from PHP 8.5's `PDO::MYSQL_ATTR_SSL_CA` deprecation in Laravel vendor config — exit 0).

**Deferred to later steps:**
- Auto-numbering (`JournalResource` form has `helperText('Manual v1')`) → add to `PostJournalAction` or Journal boot hook in step 9 alongside auto-journal API.
- Journal view page (`Pages\ViewJournal`) + entries read-only display → step 9.
- EntitySwitcher component in `modules/ui` (Filament's built-in tenant switcher covers v1 — custom component if cross-app switching needed).
- Tax code filament resource + tax_codes migration → step 10 onwards.
- Attachments UI + polymorphic storage → step 11.
- Relation managers (journal.entries as managed relation, entity.accounts drill-down) → defer until users request.

## Locked 2026-04-24 — step 9 done (Auto-Journal API)

Landed:

- **Migration `api_tokens`** (`apps/accounting/database/migrations/2026_04_24_100010_create_api_tokens_table.php`) — ULID PK, `name`, `token_hash` UQ (sha256, 64 char), `user_id` FK → users nullOnDelete (nullable per arch §4.1, but v1 controller requires it — see decision note below), `app_id` FK → apps nullOnDelete, `permissions` JSON, `expires_at`, `last_used_at`, `revoked_at`. Indexes: `token_hash`, `(user_id, revoked_at)`, `(app_id, revoked_at)`.
- **Model `App\Models\ApiToken`** — `HasUlids`, `$hidden = ['token_hash']`. Static `issue(array): [self, string $plain]` generates token + persists hashed. `generatePlain()` returns `akt_<32 char Str::random>`. `hashPlain()` uses `hash('sha256')`. `findByPlain()`, `isActive()` (null revoked_at + future/no expiry), `hasPermission(code)`, `hasAllPermissions(array)`, `touchLastUsed()`. Relations `user()` + `app()` (binds to `Akunta\Rbac\Models\App`).
- **Middleware `App\Http\Middleware\ApiTokenAuth`** — parses `Authorization: Bearer <token>`, hashes + lookups via `ApiToken::findByPlain()`. 401 on missing (`token_missing`) / unknown hash (`token_invalid`) / revoked (`token_revoked`) / expired (`token_expired`). On success: touch `last_used_at`, bind token to request attribute `api_token`, and `Auth::setUser($token->user)` so `Gate::authorize` in `PostJournalAction` picks up the RBAC user.
- **Middleware `App\Http\Middleware\RequireTokenPermissions`** — variadic: `require.token.perms:journal.create,journal.post`. Reads token from request attribute, returns 403 `insufficient_permissions` if `hasAllPermissions()` fails.
- **Controller `App\Http\Controllers\Api\V1\JournalController@store`** — validates body (`entity_id`, `date` `Y-m-d`, `reference?`, `currency?`, `template_code?` accepted+ignored v1, `lines[]` min:2 w/ `account_code|debit|credit|memo?`, `metadata.source_app` required, `metadata.source_id?`, `metadata.memo?`, `idempotency_key?`). Flow: (1) 403 `token_missing_app_scope` if `token.app_id` null; 403 `source_app_mismatch` if `token.app.code !== metadata.source_app`; (2) 409 `duplicate_idempotency_key` if `journals.idempotency_key` already exists (returns `existing_journal_id`); (3) 422 `entity_not_found` if entity missing; (4) 422 `no_open_period_for_date` if no open Period covers the date; (5) 422 `account_code_not_found` if any line's code missing in entity's COA (returns missing `codes[]`); (6) DB tx: `Journal::create` + `JournalEntry::create` per line with auto `line_no = i+1`, journal `number = 'AJ-'<last 10 ulid chars>`, `created_by = token.user_id`; (7) `PostJournalAction::execute($journal, $token->user)` — catches `AuthorizationException` → 403, `JournalException` → 422 `journal_invalid` with `message`. Response 201: `{journal_id, status, audit_id}` (audit_id pulled from latest `audit_log` row w/ `action='journal.post'` + `resource_id=$journal->id`).
- **Route** `routes/api.php` — `Route::prefix('v1')->middleware(['api.token', 'throttle:60,1'])->group(function () { Route::post('journals', [...])->middleware('require.token.perms:journal.create,journal.post'); });`. Registered via `->withRouting(api: __DIR__.'/../routes/api.php', apiPrefix: 'api')` in `bootstrap/app.php`. Middleware aliases `api.token` + `require.token.perms` added alongside existing `tenant` alias.
- **Tenant exemption** — `config/tenancy.php::exempt_paths` adds `/api/v1/journals` + `/api/v1/journals/*`. Dev exemption only (same reason as admin-accounting: tenant DB provisioning deferred to step 12). Remove once provisioning resolves tenant from `token.app_id` or header.
- **Pest tests** `tests/Feature/Api/JournalApiTest.php` — 13 cases, 34 assertions, exit 0 (DEPR noise = vendor `PDO::MYSQL_ATTR_SSL_CA` deprecation, benign per step 7 note 4). Coverage: happy path 201 + audit row + `last_used_at` touched; missing header 401; unknown hash 401; revoked 401; expired 401; insufficient perms 403; source_app mismatch 403; no app scope 403; unbalanced 422; idempotency dedup 409 (second call returns 409 w/ first journal's id); account code not found 422; no open period for date 422; entity not found 422. Full `pest` suite 27 tests / 68 assertions, all green.

**Design decisions resolved this step (confirmed by user "defaults"):**

- (a) Token plaintext format = `akt_<32 char Str::random>`. Prefix `akt_` for visual ID, rest is random.
- (b) Idempotency storage reuses existing `journals.idempotency_key` UQ column from step 7 — no separate `idempotency_records` table.
- (c) v1 accepts `template_code` in payload but ignores it. Deferred `journal_templates` table + template resolution to step 10+.
- (d) API tokens must be scoped to an app. `token.app_id` null → 403 `token_missing_app_scope`. Request `metadata.source_app` must match `token.app.code` or 403.
- (e) Rate limit 60 req/min per route via Laravel `throttle:60,1`. Per-token fine-grain limiter deferred.

**Learnings saved (caveats for later):**

1. **`PostJournalAction::authorize('journal.post', $journal)` uses Laravel Gate, which reads from the current auth guard user.** Machine-style API tokens (arch §4.1 says `user_id` is nullable) therefore still need a user context to satisfy Gate. v1 controller passes `$token->user` into `PostJournalAction::execute()` AND `ApiTokenAuth` middleware calls `Auth::setUser($token->user)` when present. Null `token.user_id` will bypass `Auth::setUser`, and Gate will deny — effectively v1 requires `api_tokens.user_id` to be set. Future alternative: introduce a synthetic "system user" per app during provisioning, or add a Gate-bypass flag carried by authenticated API requests. Do not add the bypass until it's actually needed.
2. **Laravel 11 `withRouting(api: ...)` needs explicit `apiPrefix: 'api'` even though `api` is the default.** Without it, routes/api.php is loaded but the `/api` prefix is dropped. Confirmed by reading framework source — the default `apiPrefix` is only applied when `api` arg resolves via discovery, not when passed explicitly.
3. **Journal number auto-generation still ad-hoc** — v1 uses `AJ-<last 10 ulid chars>` per auto-journal call. UQ enforced via `journals.unique(entity_id, period_id, number)`. Collision odds negligible at UKM scale but not zero; when we add per-entity-period sequential numbering (step 10+), move generation into `Journal::boot()` or a dedicated `NumberAllocator` service so both manual + API paths share logic.
4. **Tenant resolver is bypassed for `/api/v1/journals*`.** The API therefore operates on the default DB connection in dev. When SaaS provisioning lands (step 12), replace the exempt path with tenant resolution driven by `token.app_id` or `X-Tenant-Slug` header on API calls.

**Deferred to later steps:**

- Token issuance UI / Filament resource (admin creates + revokes tokens) → step 10+.
- `template_code` + `journal_templates` table + template resolution (currently ignored) → step 10+.
- Tenant DB provisioning driven by token → step 12.
- Inbound webhooks, retries, HMAC — parking lot per spec §14.4.
- Per-token rate limit (v1 is per-route global 60/min) → add when we observe abuse.

## Locked 2026-04-24 — step 10a done (modules/api-client built)

Scope split of step 10: user picked `10a` (client standalone) before scaffolding `apps/payroll` (10b) + Payroll domain consumer (10c). api-client is self-contained + Http::fake-tested; payroll build can follow without blocking.

Landed:

- **`Akunta\ApiClient\AutoJournalClient`** — typed HTTP client for `POST /api/v1/journals`. Constructor injects `Illuminate\Http\Client\Factory`, base URL, token, `timeoutSeconds` (default 10), `retries` (default 2), `retryBaseDelayMs` (default 200). `postJournal(array $payload): JournalResponse` sends JSON + `Authorization: Bearer <token>`, retries **only on `ConnectionException`** (network-layer), never on 4xx/5xx body responses (same payload → same result for 4xx; 5xx caller can wrap + retry explicitly if desired — avoids double-posting journal via idempotency_key reuse window). ConnectionException after retries → `ServerException` with status=0.
- **Typed exceptions** (`src/Exceptions/`): `ApiException` base (holds `status` + `payload` readonly), specialized `AuthException` (401/403), `DuplicateIdempotencyException` (409, extra `existingJournalId` readonly), `ValidationException` (422), `ServerException` (5xx + network).
- **`Akunta\ApiClient\Responses\JournalResponse`** — final DTO: `journalId`, `status`, `auditId?` (readonly). `fromArray` factory tolerates missing audit_id (nullable).
- **Config file** `config/akunta-api-client.php` — `auto_journal.{base_url, token, timeout_seconds, retries, retry_base_delay_ms}`, all env-backed (`ACCOUNTING_API_{BASE_URL,TOKEN,TIMEOUT,RETRIES,RETRY_DELAY_MS}`).
- **`ApiClientServiceProvider`** — mergeConfigFrom registers defaults. Singleton binds `AutoJournalClient::class` reading `akunta-api-client.auto_journal`. `publishes(...)` under tag `akunta-api-client-config` when running in console. Auto-discovered via composer.json `extra.laravel.providers`.
- **Composer** — bumped `require-dev`: `orchestra/testbench ^9.5` + `pestphp/pest ^3.0` (Pest 2 incompatible with PHPUnit 11 bundled with Laravel 11/PHP 8.5 — same upgrade path as apps/accounting step 7). Added `repositories: [{path: ../core, symlink: true}]` so module installs standalone (pulls `akunta/core` from sibling path); `minimum-stability: dev` + `prefer-stable: true` per path-repo norm. Allow plugin `pestphp/pest-plugin`. Removed duplicate `config` key left over from scaffold.
- **Pest tests** `tests/AutoJournalClientTest.php` — 9 cases, 26 assertions, exit 0 (DEPR noise = vendor `PDO::MYSQL_ATTR_SSL_CA` from orchestra/testbench config, same as apps/accounting). Coverage: 201 happy path returns `JournalResponse` + Bearer header + idempotency_key sent; 409 throws `DuplicateIdempotencyException` exposing `existingJournalId`; 422 throws `ValidationException`; 401 + 403 throw `AuthException`; 500 throws `ServerException`; `ConnectionException` retries then `ServerException`; unexpected 418 throws bare `ApiException` (not any subclass); container binding honours `akunta-api-client.auto_journal.*` config at runtime.

**Design notes locked this step:**

- **Retry scope intentionally narrow** — only `ConnectionException` triggers retry. 5xx body responses count as "server answered with failure" not "call did not reach server", so retrying without server-side idempotency guarantees risks double-posting via race with idempotency_key uniqueness. Caller decides via higher-level retry if they want 5xx retry. Revisit if accounting-side adds transient 5xx recovery path.
- **No explicit `Idempotency-Key` HTTP header** — arch §3.2 contract carries idempotency inside the JSON body (`idempotency_key`). API server (step 9) reads from body. Client does NOT add a separate header; avoids divergence. If later we want HTTP-level dedup (e.g. via reverse proxy), add it then.
- **Hook bridge deferred** — original composer.json description mentions "hook bridge" (fire `journal.remote_before_post` etc). Skipped in 10a because only caller (apps/payroll, step 10c) can decide hook semantics; introducing them here invents listeners no one subscribes. Wire hooks when 10c lands and we see an actual second subscriber beyond Payroll.

**Deferred:**

- CLI helper `akunta:api-client:test-fire` for manual smoke from console → add when we need real-env debugging.
- Webhook outbound client (separate class from `AutoJournalClient`) → wait until webhooks become first-class per spec §14.4 parking lot.
- Token rotation / rolling secret support → later, once token issuance UI lands (step 10+).

## Locked 2026-04-24 — step 10b done (apps/payroll scaffolded)

Mirror of step 5 (accounting scaffold) but with panel id `payroll` + path `/admin-payroll` + Emerald primary color + `ACCOUNTING_API_*` env block pre-wired for 10c.

Landed:

- **Laravel 11 skeleton** via `composer create-project laravel/laravel apps/payroll "^11.0"`.
- **Composer wiring:** added `repositories` path repos to `../../modules/{core,rbac,audit,ui,api-client}` with `symlink: true`. Required akunta modules at `@dev` + `filament/filament ^3.0` + dev swap to `pestphp/pest ^3.0` + `pestphp/pest-plugin-laravel ^3.0` (Pest 2 incompatible with PHP 8.5 per step 7 note 4). `minimum-stability: dev`, `prefer-stable: true`. `preferred-install: dist` kept. Vendor symlinks verified under `vendor/akunta/*` (all 5 modules).
- **Filament v3 panel:** `composer require filament/filament ^3.0` + `artisan filament:install --panels`. Renamed auto-generated `AdminPanelProvider` → `PayrollPanelProvider` (same structure as accounting's panel): `id('payroll')`, `path('admin-payroll')`, `->tenant(\Akunta\Rbac\Models\Entity::class)`, `->tenantMenuItems([])`, color `Color::Emerald` (accounting uses Amber — visual distinction). Registered via `bootstrap/providers.php`. **Route verification:** `route:list` shows 4 panel routes: `admin-payroll`, `admin-payroll/login`, `admin-payroll/logout`, `admin-payroll/{tenant}`.
- **Auth model swapped:** `App\Models\User` subclass of `Akunta\Rbac\Models\User` implementing `Filament\Models\Contracts\HasTenants` — identical to accounting's `User` model (`getTenants()` returns user's assigned Entities + all tenant entities when any tenant-wide assignment exists; `canAccessTenant()` checks assignment exists + null-or-match on entity_id). `config/auth.php` already points to `App\Models\User::class` by default — no edit needed. Deleted default `0001_01_01_000000_create_users_table.php` + `App\Models\User` (scaffold one) + `database/factories/UserFactory.php`. Replaced with `0001_01_01_000003_create_sessions_and_password_resets_tables.php` (sessions with `user_id` string(26) for ULID compat + password_reset_tokens, no FK). Reset `DatabaseSeeder::run()` to empty.
- **Database config:** `config/database.php` adds `ecosystem_control` (PG, env-backed) + `tenant` (template, `database => null`) connections. Patched `mysql` + `mariadb` `options` blocks to use `Pdo\Mysql::ATTR_SSL_CA` constant when available, fall back to legacy int constant 1014, avoiding PHP 8.5 deprecation per step 7 note 4.
- **Tenancy config:** `config/tenancy.php` identical shape to accounting's; `exempt_paths` includes `/`, `/up`, `/oauth/*`, `/livewire/*`, `/_ignition/*`, `/admin-payroll`, `/admin-payroll/*`. **No `/api/v1/*` exempt** — payroll doesn't host API endpoints v1 (it consumes accounting's). TenantResolver middleware copied verbatim from accounting (header + subdomain + JWT claim resolution, `DB::purge` + `setDefaultConnection` swap). Registered globally via `bootstrap/app.php` `$middleware->append(...)` + alias `tenant`.
- **Env:** `.env.example` rewritten — `APP_NAME="Akunta Payroll"`, `APP_URL=http://localhost:8001` (separate port from accounting's 8000), `APP_MODE=self_hosted`, `USE_MAIN_TIER=false`, `APP_LOCALE=id`, `APP_TIMEZONE=Asia/Jakarta`, PG control/tenant DBs, Redis session/cache/queue, plus **`ACCOUNTING_API_*` block** (BASE_URL, TOKEN, TIMEOUT, RETRIES, RETRY_DELAY_MS) — matches `modules/api-client/config/akunta-api-client.php` keys, ready for 10c to consume. `CACHE_PREFIX=akunta_payroll` (separate namespace from accounting's `akunta`).
- **Migrations clean** (sqlite disk): 12 migrations run — 3 Laravel defaults (cache, jobs, sessions+resets) + 1 audit (audit_log) + 8 rbac (tenants, entities, apps, users, permissions, roles, role_permissions, user_app_assignments). Same set as accounting post-step-5.
- **No payroll-domain tables yet** — PayrollRun + Employee + PayrollLine wait for 10c. Scaffold is intentionally lean.

**Learnings (caveats saved for later):**

1. **`Write` may race with `artisan filament:install` output if the install regenerates the provider file between my rename and my write.** The fix is to `Write` once, then `composer dump-autoload -o` before any `route:list`/`tinker` check so the classmap picks up the renamed class. First `route:list` after the rename returned 10 routes (no panel routes) because `bootstrap/providers.php` referenced `PayrollPanelProvider` but the file still held `class AdminPanelProvider` — autoloader couldn't resolve the configured provider, PanelProvider never registered, `Filament::getPanels()` returned zero. Re-`Write` + `composer dump-autoload -o` fixed it. Always verify `head -25 <provider>.php` shows the expected class name after rename operations.
2. **Laravel 11's scaffold ships `config/database.php` with raw `PDO::MYSQL_ATTR_SSL_CA` constant** — triggers PHP 8.5 deprecation at every command invocation. Patched mysql+mariadb blocks in this app (same as accounting step 5). Vendor-side `vendor/laravel/framework/config/database.php` still uses the old constant — unfixable from app, contributes the remaining DEPR lines; benign.
3. **Separate `CACHE_PREFIX` per app is mandatory when apps share a Redis instance.** Accounting uses `akunta`, payroll uses `akunta_payroll`. Otherwise tenant-scoped cache keys (`tenant:<id>:key`) collide across apps. Dev-time this is invisible; prod-time would cause session hijacking / cross-app data leaks. Encode the prefix choice explicitly in every app's `.env.example`.

**Deferred to 10c:**

- `PayrollRun` migration + model + factory (date range, status draft/approved/paid, total amount).
- Lightweight `Employee` list (id, name, monthly wage).
- `PayPayrollAction` — mirrors `PostJournalAction` pattern: authorize → fireBefore → transaction (mark paid) → POST to accounting via `AutoJournalClient` with `metadata.source_app='payroll'`, idempotency_key `payroll-run-<id>-pay` → fireAfter. Catch `DuplicateIdempotencyException` → reconcile existing journal id into `payroll_runs.journal_id`.
- Filament `PayrollRunResource` with Approve + Pay header actions.
- Pest Feature tests using `Http::fake` for the accounting API call (+ assertSent for payload shape). Full E2E between apps deferred until step 12 tenant provisioning + running real servers.

## Locked 2026-04-24 — step 10c done (Payroll domain + auto-journal consumer)

Landed:

- **Migrations** (2 files under `apps/payroll/database/migrations/`):
  - `employees` — ULID PK, `entity_id` FK → entities cascadeOnDelete, `name`, `email?`, `monthly_wage` decimal(20,2) default 0, `is_active` default true. Index `(entity_id, is_active)`.
  - `payroll_runs` — ULID PK, `entity_id` FK cascadeOnDelete, `period_label` (e.g. `2026-04`) + `run_date`, `status` (draft/approved/paid, default draft), `total_wages` decimal(20,2) default 0, `journal_id` ULID nullable (the Journal id returned by Accounting after `POST /api/v1/journals`), `approved_at/by`, `paid_at/by`, `created_by` FKs → users nullOnDelete. UQ `(entity_id, period_label)` + index `(entity_id, status)`.
- **Models:**
  - `App\Models\Employee` — HasUlids, decimal:2 + boolean casts, `$attributes` defaults (is_active=true, monthly_wage=0), `entity()` belongsTo. Rides on rbac `entities` table.
  - `App\Models\PayrollRun` — HasUlids, `STATUS_*` constants, decimal:2 + date + datetime casts, `$attributes` defaults (status=draft, total_wages=0), relations `entity/approvedBy/paidBy/createdBy`, helpers `isDraft/isApproved/isPaid`, `idempotencyKeyForPay()` returns `payroll-run-<id>-pay` (stable, so retries + reconcile always hit the same key).
- **Exception** `App\Exceptions\PayrollException` — single class, static factories `notDraft / notApproved / zeroTotal / accountingApiFailed`. Matches domain-exception pattern from `JournalException`.
- **Action** `ApprovePayrollAction` — authorize `payroll.approve` → validate (status must be draft + total > 0) → fireBefore `payroll.before_approve` → DB tx (flip status+approved_at+approved_by + audit row) → fireAfter `payroll.after_approve`. Audit metadata = `{period_label, total_wages}`.
- **Action** `PayPayrollAction` (this is the heart of 10c, implements arch §5.3 sequence) — constructor-injected `AutoJournalClient`.
  - authorize `payroll.pay` → validate (status must be approved + total > 0) → fireBefore `payroll.before_pay`.
  - Builds journal payload from run: `entity_id`, `date` (run_date), `reference=PAYROLL-<period>`, `idempotency_key=run.idempotencyKeyForPay()`, `metadata={source_app:'payroll', source_id:run.id, memo:"Pembayaran gaji <period>"}`, two lines: **debit `PAYROLL_ACCOUNT_WAGE_EXPENSE` (default `6110` Biaya Gaji) / credit `PAYROLL_ACCOUNT_CASH` (default `1101` Kas)**, both configurable via `config/payroll.php` + env. Defaults line up with the Indonesian COA seeded in accounting.
  - `$client->postJournal($payload)`:
    - On success (201) → use `response.journalId`, `$reconciled = false`.
    - On `DuplicateIdempotencyException` (409) → adopt `$e->existingJournalId` and mark `$reconciled = true`. If accounting failed to include `existing_journal_id`, surface as `PayrollException::accountingApiFailed('duplicate without existing_journal_id')` — **do not mark the run paid** because the book side is indeterminate.
    - On any other `ApiException` (401/403/422/5xx/network) → re-raise as `PayrollException::accountingApiFailed($e->getMessage())` → run stays at `approved`, no state leak, caller decides whether to retry.
  - After journal resolved: DB tx marks run `paid` + sets `journal_id / paid_at / paid_by` + writes `payroll.pay` audit with metadata `{period_label, total_wages, journal_id, reconciled_existing}` → fireAfter `payroll.after_pay`.
- **Gates** registered in `AppServiceProvider::boot()` — `payroll.approve` + `payroll.pay`, both delegating to `rbac User::hasPermission($ability, $run->entity_id)`. Closures typed `?User` for null-user safety (same pattern as accounting's journal gates).
- **Config** `config/payroll.php` — `accounts.wage_expense` + `accounts.cash` env-backed (`PAYROLL_ACCOUNT_WAGE_EXPENSE` + `PAYROLL_ACCOUNT_CASH`). Lets tenants override COA codes without editing action source.
- **Pest tests** (installed Pest 3 + pest-plugin-laravel 3 in `apps/payroll`):
  - `tests/Feature/Payroll/PayPayrollActionTest.php` (7 cases): happy path 201 posts journal via `Http::fake` + marks paid + verifies full payload shape (Bearer header + idempotency_key + account codes + debit/credit amounts as decimal-string + source_app + date) + audit row created; 409 duplicate reconciles to `existingJournalId` + `reconciled_existing=true` in audit; 422 + 401 leave run at `approved` + throw PayrollException; rejects non-approved status w/o hitting HTTP (`Http::assertNothingSent`); rejects zero total w/o HTTP; hooks fire `[before:approved, after:paid]`.
  - `tests/Feature/Payroll/ApprovePayrollActionTest.php` (4 cases): approves + audit; rejects non-draft; rejects zero total; fires hooks.
  - **Suite: 11 tests / 29 assertions, exit 0** (DEPR noise = PHP 8.5 vendor `PDO::MYSQL_ATTR_SSL_CA`, benign per step 7 note 4).
  - Test-setup caveat: `config('akunta-api-client.auto_journal')` is overridden per-test + `app()->forgetInstance(AutoJournalClient::class)` forces SP to re-resolve client with the test base_url/token before `Http::fake()` intercepts.
- **Filament resources:**
  - `EmployeeResource` — name + email + monthly_wage (numeric, IDR display) + is_active toggle. List/Create/Edit pages. Tenant-scoped via `$tenantOwnershipRelationshipName='entity'`. Nav group `Karyawan`.
  - `PayrollRunResource` — period_label + run_date + total_wages form (with helper "v1: manual total. Sum employees feature deferred."). Table with status badge (`draft`→gray, `approved`→warning, `paid`→success), journal_id copyable column, paid_at toggleable. Nav group `Penggajian`. Edit page hides Edit + Delete on non-draft. **Header actions on Edit page:** `Approve` (confirmable, visible on draft, calls `ApprovePayrollAction`, catches Throwable → red notification), `Pay` (confirmable w/ modal "Posting will call the Accounting auto-journal API", visible on approved, calls `PayPayrollAction`, success notification includes resolved journal_id).
- **Route verification:** `route:list` shows 10 panel routes (was 4 — added 6 resource routes: employees index/create/edit + payroll-runs index/create/edit).
- **Migrations clean (sqlite disk):** 14 total — 3 Laravel defaults + 1 audit + 8 rbac + 2 payroll (employees, payroll_runs).

**Learnings (caveats saved for later):**

1. **Pest `fn` arrow functions in `Event::listen` do NOT capture `$fired` by reference.** Cost me a failing test. Arrow functions in PHP only support by-value capture — pushes to `$fired` from inside a `fn` are lost to the outer scope. Must use `function () use (&$fired) { ... }` explicitly for hook-assertion helpers. Applies across all actions that fire hooks + all tests that collect them. Document this anywhere we onboard new hook tests.
2. **Singleton reset is required when tests override `akunta-api-client.auto_journal` config.** `ApiClientServiceProvider` binds `AutoJournalClient` as singleton reading config at the first resolution. If a test sets `config()->set('akunta-api-client.auto_journal', ...)` AFTER app boot, the singleton still holds the old values. Call `app()->forgetInstance(AutoJournalClient::class)` right after the config override, before the first `app(...)` or client usage, so the SP re-runs with the new config.
3. **Keep idempotency_key deterministic** — `PayrollRun::idempotencyKeyForPay()` hashes nothing + adds no timestamp. Stable across retries + reconciles + UI double-clicks. Any future mutation of the key shape becomes a breaking change for outstanding in-flight journals at accounting side; treat as contract.

**Deferred:**

- Sum-from-employees feature on PayrollRun create (auto-fill total_wages from all active employees × monthly_wage) → UI sugar, not blocker.
- Multi-employee line breakdown (`payroll_run_lines` with per-employee debit/credit lines) → depends on requirement for per-employee audit trail. Route when actually needed.
- BPJS/PPh21 withholding lines in the journal → requires tax decision on which account codes. Parked with tax module work.
- E2E test with real accounting server running + real `ApiTokenAuth` middleware — pending step 12 tenant provisioning + token issuance UI.
- Payslip PDF generation, payroll scheduler, recurring auto-approve — out of 10c scope.

## Locked 2026-04-24 — step 12a done (Tenant provisioning — control DB layer)

User picked 12a scope split (control layer only, no `CREATE DATABASE`). 12b (actual PG per-tenant DB allocation) + 12c (async queued provisioning) deferred until local PG infra runs.

Landed:

- **Migration** `modules/rbac/database/migrations/2026_04_24_000100_extend_tenants_with_registry.php` — adds 5 control-registry columns to existing `tenants` table: `db_name` nullable (target tenant DB name, e.g. `tenant_<ulid>`), `plan` string(40) nullable, `status` string(20) default `provisioning`, `provisioned_at` timestampTz nullable, `license_key` string nullable. Plus index on `status`. **Critical placement note:** migration moved from `apps/accounting/database/migrations/` → `modules/rbac/database/migrations/` after payroll suite regressed w/ `table tenants has no column named status` — rbac owns the `tenants` table, so any schema extension of it must live in rbac's migrations directory to be picked up by every app that depends on rbac.
- **`Akunta\Rbac\Models\Tenant`** updated — `STATUS_PROVISIONING / STATUS_ACTIVE / STATUS_SUSPENDED / STATUS_ARCHIVED` constants, `provisioned_at` cast to datetime, `$attributes['status'] = 'provisioning'` default so `Tenant::create([...])` populates the status column without callers specifying it, `isActive()` helper.
- **Hook** `Akunta\Core\Hooks::TENANT_BEFORE_PROVISION = 'tenant.before_provision'` added as counterpart to existing `TENANT_AFTER_PROVISION`. Not in spec §6.1 minimum set but natural pair that lets modules veto provisioning (e.g. plan-quota check) before seed work happens.
- **Seeder** `Database\Seeders\PresetRolesSeeder` — 14 preset roles per spec §5.5 (super_admin, app_admin, owner, finance_manager, accountant, accountant_assistant, approver, tax_officer, hr_manager, hr_staff, cashier, internal_auditor, auditor_external, viewer). Uses `firstOrCreate(['code', 'tenant_id' => null])` — idempotent across re-runs, safe to call every provisioning. `is_preset=true`, `tenant_id=null` (global). **No permissions attached at seed level** — each app calls `PermissionRegistry` on install (spec §5.8 flexible UI-based assignment).
- **Exception** `App\Exceptions\ProvisionException` — static factories `duplicateSlug / seedFailed`.
- **Action** `App\Actions\ProvisionTenantAction` (lives in accounting because it's the hub + seeds Accounting's COA):
  - Signature: `execute(array $input): Tenant` where `$input = {slug, name, plan?, entity_name?, legal_form?, accounting_method?='accrual'}`.
  - Flow: pre-flight dedupe check on slug → fire `tenant.before_provision` → DB tx { create Tenant status=provisioning → stamp `db_name = 'tenant_'.$tenant->id` (reserved name for 12b) → create initial Entity (defaults to tenant name if `entity_name` missing) → `CoaTemplateSeeder::run($entity->id)` (46-row COA) → `PresetRolesSeeder::run()` → flip tenant status=active + provisioned_at=now → audit entry with action `tenant.provision` } → fire `tenant.after_provision`.
  - Seed errors wrap as `ProvisionException::seedFailed('COA: ...' / 'Preset roles: ...')` — tx rolls back, no half-provisioned state.
- **CLI** `php artisan tenant:provision --slug= --name= [--plan=] [--entity-name=] [--legal-form=] [--accounting-method=accrual]`. Calls action, prints `{id, slug, db_name, status, provisioned_at}`. Returns INVALID exit code on missing required flags, FAILURE on `ProvisionException`.
- **Pest tests** `tests/Feature/Tenant/ProvisionTenantActionTest.php` — 5 cases, 16 assertions, exit 0:
  - Happy path creates tenant status=active w/ db_name=`tenant_<ulid>` + plan + 1 entity + 46 accounts + 14 preset roles + 1 tenant.provision audit row + provisioned_at set.
  - Duplicate slug → `ProvisionException`, no partial state (original row count stays at 1).
  - Preset roles idempotent across two provisions (count stays at 14, not 28).
  - Fires both before + after hooks in order `[before:<slug>, after:active:<slug>]`.
  - Omitted `entity_name` falls back to tenant name.
- **Full accounting suite:** 32 tests / 84 assertions, exit 0 (was 27/68 — added 5 provisioning tests).
- **Full payroll suite:** 11 tests / 29 assertions, exit 0 — no regression after rbac migration move.

**Secondary fix during 12a:**

Payroll `config/payroll.php` default `wage_expense` account code was `6110` but seeded COA uses `6101` (Biaya Gaji). Config default changed to `6101`. `PayPayrollActionTest` assertion updated to match. Caught only because 12a forced me to re-examine the COA template against payroll's posted journal — integration tests between real apps would have caught this sooner (step 12b+).

**Learnings saved:**

1. **Migrations that mutate a table owned by a module MUST live in that module's `database/migrations/` directory, not in the consuming app.** Rbac owns `tenants`; I put the extend-registry migration in apps/accounting's directory, which meant only accounting picked it up. Payroll (which consumes rbac but not accounting) re-created the `tenants` table without the new columns and every payroll test broke on `Tenant::create` via the new `$attributes['status']` default. Rule: whichever module defines `Schema::create`, owns all subsequent `Schema::table` alters of it.
2. **Tenant provisioning in 12a is synchronous + in-process.** Fine for MVP + CLI + admin-initiated flows. When async provisioning lands (12c), the action should emit a `ProvisionTenantRequested` event + the handler (queue job) dispatches this action inside `retry()` wrapper. Keep action idempotent by convention: slug is pre-checked, but the inner tx could still race under concurrency. Consider adding a DB-level advisory lock or `INSERT ... ON CONFLICT DO NOTHING` pattern in 12c.
3. **Seeder path inside the action is a tight coupling** — `(new CoaTemplateSeeder)->run($entity->id)` + `(new PresetRolesSeeder)->run()` directly. Fine for v1, but if seeders grow (tax codes, default journal templates, default employees), promote to a `TenantSeederPipeline` service that listens to `tenant.before_provision` and runs in order. Hook-ready.

**Deferred to 12b:**

- Actual `CREATE DATABASE "tenant_<ulid>"` via raw PG statement (needs `GRANT CREATEDB` + connection running as superuser).
- Migrate onto the new tenant DB + copy the `tenants` anchor row into it (per arch §4.3 each tenant DB mirrors minimal tenant config).
- Integration test that runs `tenant:provision` → spawns real accounting server → posts auto-journal from payroll → asserts journal lands in correct tenant DB.

**Deferred to 12c:**

- Queued `ProvisionTenantJob` on `default` queue (4.7.C) with retry/backoff.
- `provisioning_log` table for observability + idempotency per slug.
- Webhook out to WordPress `tenant.provisioned` after success (spec §3.3).

**Deferred to step 10+:**

- First admin user invite + auto-assign `super_admin` role + issue scoped API token (so Payroll can immediately POST auto-journal after provisioning).

## Locked 2026-04-24 — step 10d done (API token issuance UI + CLI)

Closes the loop for Payroll → Accounting integration post-provisioning: admin can now mint scoped tokens via Filament UI or CLI without touching the DB directly.

Landed:

- **Filament resource** `App\Filament\Resources\ApiTokenResource` in accounting panel (Admin nav group, key icon):
  - Form fields: `name`, `user_id` (Select over all rbac users, searchable, required — Gate downstream needs a user), `app_id` (Select over rbac apps by code, required — `ApiTokenAuth` rejects `null app_id` w/ 403 per step 9 decision d), `permissions` TagsInput (free-text CSV-ish — admin types codes like `journal.create`, `journal.post` + Enter), `expires_at` DateTimePicker (nullable = non-expiring).
  - Table columns: name + user.name + app.code badge + permissions badge (comma-separated) + expires_at + last_used_at + `revoked_at` as icon (check/x). Ternary filter on revoked state. Default sort `created_at desc`.
  - `isScopedToTenant() = false` — tokens are tenant-global, not per-entity. URL still carries `/{tenant}` prefix (Filament panel-wide tenancy is on) but query scoping is disabled for this resource.
  - `CreateApiToken::handleRecordCreation()` calls `ApiToken::issue($data)` instead of `$model::create($data)` — the model's hashing contract lives in `issue()`, so all paths (UI, CLI, action classes) route through it. After create, plain token is flashed to session as `api_token_plain`.
  - `ListApiTokens::mount()` reads + pulls that session key and renders a **persistent warning notification** on the list page redirect target. Token is shown ONCE; admin must copy immediately. Matches security posture: we store sha256 only, so there's no way to re-retrieve.
  - **Revoke action** on row — confirmable, visible only when `revoked_at === null`, sets `revoked_at = now()`. No delete — revoked tokens kept for audit trail.
- **CLI** `php artisan token:issue --name --user-email --app-code --permissions=csv [--expires=ISO]`. Validates required options, looks up user by email + app by code (error if missing), splits permissions CSV, calls `ApiToken::issue(...)`, prints plain token ONCE in terminal + metadata summary. Exit codes: SUCCESS on issue, INVALID on missing opts, FAILURE on not-found user/app.
- **Pest tests** `tests/Feature/ApiToken/ApiTokenIssueTest.php` — 8 cases, 23 assertions, exit 0:
  - `ApiToken::issue()` returns plain with `akt_` prefix + 32-char random suffix (total 36).
  - Stored `token_hash` is sha256 of plain (verified via raw attribute to bypass `$hidden`), not plain.
  - `findByPlain(plain)` returns the model; `findByPlain(wrong)` returns null.
  - Fresh token has `last_used_at === null` + `isActive() === true`.
  - `isActive()` flips false after setting `revoked_at`; also false for a token with `expires_at` in the past.
  - `token:issue` CLI happy path — plain token in output + metadata row persists with correct `permissions` array + user_id + app_id.
  - CLI error when user email not found (exit 1) + when any required option empty (exit 2).
- **Full accounting suite:** 40 tests / 107 assertions, exit 0 (was 32/84 — added 8 token-issue tests).
- **Full payroll suite:** 11/29 green, no regression.

**Design decisions resolved during 10d:**

- **No permission catalog UI in 10d.** Admin types codes as free-text Tags. Spec §5.8 promises "registry + pick-and-mix via UI" — that's coupled with per-app `PermissionRegistry::registerMany()` which currently has no live subscribers (apps don't self-register permissions yet). Deferred until we build at least one app's permission manifest. Until then: free text + admin responsibility to match documented codes.
- **Tokens are tenant-global, not entity-scoped.** Rationale: token authenticates an app talking to accounting, which then resolves entity via request body's `entity_id`. If later we decide per-entity tokens (e.g. a payroll bot scoped to only one entity), add an optional `entity_id` column — not migration-breaking.
- **No rotation / no regenerate-in-place.** To rotate: revoke old, issue new. Keeps token_hash uniqueness + audit trail intact. Rotation UX sugar deferred.
- **Session-flash plain token**, not URL param or DB column. Admin who loses the popup has to revoke + reissue — same security posture as GitHub/Stripe PAT UX.

**Learnings saved:**

1. **`$this->app` collides with Laravel TestCase's container** — every Pest test using `$this->app = ...` for a rbac App fixture will cause `PendingCommand::__construct(): Argument #2 ($app) must be of type Container, Akunta\Rbac\Models\App given` the first time you call `$this->artisan(...)`. Use `$this->rbacApp` (or any other non-`app` name) for rbac App fixtures. Applied to ApiTokenIssueTest; note for future tests touching rbac apps.
2. **Filament `handleRecordCreation` is the right place to route through a factory method.** Overriding `mutateFormDataBeforeCreate` would hash before `Model::create`, but we lose the plain string at that point (it's only returned by `issue()`). Moving the `issue()` call into `handleRecordCreation` lets us capture + flash the plain before `Model::create` happens at all. Generalizes: any resource with a factory pattern that returns `[$model, $secret]` should override `handleRecordCreation`, not the form-data mutator.
3. **Tenant-scoped URL + untenanted query is a valid Filament combination** — `isScopedToTenant() = false` keeps the resource URL path under `/{tenant}/...` (so all admin routes stay consistent) while turning off automatic WHERE-scoping on Eloquent queries. Good fit for global admin tables living inside a tenant-scoped panel.

**Deferred:**

- `PermissionRegistry`-backed permissions picker (Select instead of Tags), once apps register permission manifests on install.
- Token rotation UX (one-click "rotate" that revokes + re-issues with same config).
- Bulk revoke + filter by app.
- Per-app + per-entity token constraints (column + Gate integration).

## Locked 2026-04-24 — step 10e done (ProvisionTenantAction returns bootstrap user + API token)

Closes arch §5.4 for standalone mode: single `tenant:provision` CLI call yields a fully usable tenant — admin login + scoped API token for the auto-journal path.

Landed:

- **DTO** `App\DTO\ProvisionResult` — final readonly: `tenant`, `entity`, `adminUser`, `adminPasswordPlain`, `apiToken`, `apiTokenPlain`. Only place where plaintext secrets live post-action. Documented as: do NOT log, do NOT cache, display + discard.
- **`ProvisionTenantAction` extended**:
  - Constructor now injects `Akunta\Rbac\Services\AssignmentService` (the existing rbac service that fires `user.role_assigned`).
  - Input contract extended: `admin_email` required, `admin_name?`, `app_code?` (default `'accounting'`), `token_permissions?` (default `['journal.create', 'journal.post']`), `token_name?` (default `"{slug} bootstrap token"`).
  - Dedupe now also rejects duplicate `admin_email` via `User::where('email', …)->exists()` before any tx — no partial state on conflict.
  - After tenant/entity/COA/preset-roles, inside the same tx: `RbacApp::firstOrCreate(['code' => $appCode], [...])` so the app row is idempotent across provisions; creates `User` with `password_hash = Hash::make(Str::random(16))`; looks up global preset `super_admin` role; `assignments->assign($user, $role, $app, $entity)` (fires `user.role_assigned`); `ApiToken::issue([...])` with the requested permissions.
  - Tenant status flipped `active` + `provisioned_at=now()` only after admin user + token succeed.
  - Audit metadata now also carries `admin_user_id` + `api_token_id` so tenant.provision audit entry is self-describing.
- **CLI `tenant:provision` updated** — added `--admin-email` (required), `--admin-name`, `--app-code=accounting`, `--token-permissions=journal.create,journal.post`. Prints sectioned output: `Tenant / Initial entity / Admin user / Bootstrap API token`. **Admin password + API token plain shown ONCE** — output documents "SECRETS BELOW SHOWN ONCE — copy now."
- **rbac `User::hasPermission` super-admin short-circuit** — `spec §5.5 "Super Admin — Pemilik tenant, akses semua"` is now enforced at the permission-check layer. If user holds an active `super_admin` role assignment in the requested entity scope (same entity OR tenant-wide null entity_id + revoke/validity filters applied), `hasPermission()` returns true without consulting `role.permissions`. Code is the source of truth for the bypass — renaming `super_admin` is a security event. Documented inline.
- **Pest tests** `tests/Feature/Tenant/ProvisionTenantActionTest.php` — updated from 5→8 cases, 38 assertions, exit 0:
  - Happy path now asserts: result is `ProvisionResult`; tenant active + db_name + provisioned_at; entity + 46 COA rows + 14 preset roles; admin user email + bcrypt password length 16 + `Hash::check` roundtrip; rbac App `accounting` exists; `UserAppAssignment` w/ super_admin role targeting entity; ApiToken with correct user/app/permissions/isActive + plain token resolves via `findByPlain`; audit metadata carries admin_user_id + api_token_id.
  - Rejects duplicate slug (no partial state).
  - Rejects duplicate admin_email across tenants (0 extra Tenant row, single User).
  - Reuses existing accounting App row across multiple provisions (count stays 1).
  - Fires both provision hooks in order.
  - Accepts custom `token_permissions` override.
  - Default `entity_name` falls back to tenant name.
  - **End-to-end:** bootstrap token + admin user + open period → `POST /api/v1/journals` via real middleware stack → response 201 + status=posted. First fully in-tree E2E test of the auto-journal pipe (previously mocked via Http::fake on payroll side).
- **Full accounting suite:** 43 tests / 129 assertions, exit 0 (was 40/107).
- **Full payroll suite:** 11/29 green, no regression from `hasPermission` change.

**Design decisions locked this step:**

- **Super admin bypass lives in `User::hasPermission`, not in `Gate::before`.** Reason: keeps authorization logic portable across apps (payroll + cash-mgmt inherit it automatically through the shared rbac User). If it lived in accounting's `AppServiceProvider::Gate::before`, payroll would need to re-register the same bypass.
- **Bootstrap token scoped to `accounting` app, not `payroll`.** Admin gets a token to call accounting's own API (e.g. for scripted journal posting by ops). Per-consumer tokens (payroll bot, cash-mgmt bot) still need to be issued separately via UI/CLI post-provision. Alternative considered: auto-issue N tokens for all installed apps — rejected because "installed apps" is tenant-specific configuration that isn't known at provision time.
- **Plaintext admin password carried in `ProvisionResult`, not stored.** Same posture as API token plain: exists during the call, returned to caller, never persisted anywhere except bcrypt hash. If the CLI/UI operator misses the print, recovery path = manual password reset (not yet implemented; will track separately).
- **Plain 16-char random password.** `Str::random(16)` produces a 16-character alphanumeric string (~95 bits of entropy). Adequate for a one-time bootstrap credential that the admin rotates at first login. Force-rotate-on-first-login UX deferred.

**Learnings saved:**

1. **`$activeAssignments` query must be `clone`d** when reusing as a base for two different whereHas branches (super_admin check + permissions check). Without clone, the first `whereHas` mutates the builder and the second short-circuit check never runs. PHP Eloquent query builders are NOT value-objects — treat them like any stateful builder.
2. **Gate closures in `AppServiceProvider` still require `journal.post` to be reachable via permissions OR super_admin bypass.** Without the super_admin short-circuit in rbac User, an admin user with `super_admin` role but no permission attachments still got 403 on every gated action. The fix is NOT to attach all permissions to the role at seed time (brittle + every new permission needs retroactive grant) — it's the role-code bypass. Spec §5.5 agrees ("akses semua").
3. **`$this->artisan(…)` uses Laravel TestCase's `$this->app`.** Tests that touched rbac's `App` model in beforeEach via `$this->app = RbacApp::create(...)` clobbered the container, which broke every subsequent `$this->artisan(...)` call. Already hit this in step 10d and memorialized there — reiterating because it resurfaced in 10e's provisioning tests. **Rule: tests never write to `$this->app`.**

**Deferred:**

- Force-password-rotation on admin's first Filament login (mark user with `must_change_password=true`).
- Invite-email flow (send admin a one-time-link instead of plain password in terminal output).
- Issue N bootstrap tokens (one per installed app) — depends on "which apps are installed" at provision time, which requires an install manifest (TBD).
- Admin password-reset command (`user:reset-password --email=...`) — small follow-up, not blocker.

## Locked 2026-04-24 — step 12b-lite done (TenantProvisioner abstraction)

Smallest-but-extendable slice of step 12b. Delivers driver abstraction + SQLite + PG impls + SP binding + CLI + tests, without touching `ProvisionTenantAction` or `TenantResolver`. Future 12b-α/β/γ layers plug in naturally.

Landed:

- **Contract** `App\Tenancy\Contracts\TenantProvisioner` — `create(dbName)`, `drop(dbName)`, `exists(dbName)`, `connectionConfig(dbName): array`. `IDENTIFIER_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]{0,62}$/` (63-char PG limit + alphanumeric+underscore). Whitelist IS the SQLi defense — PG forbids parameterized DB names in DDL.
- **Exceptions** `App\Tenancy\Exceptions\{InvalidTenantIdentifier, TenantDatabaseAlreadyExists}`.
- **`SqliteTenantProvisioner`** — `create` auto-mkdirs + `touch({storage}/{dbName}.sqlite)`; `drop` idempotent on missing; `connectionConfig` returns sqlite config w/ `foreign_key_constraints=true`.
- **`PostgresTenantProvisioner`** — `CREATE/DROP DATABASE "name"` on control conn; `exists` queries `pg_database`; `connectionConfig` clones tenant connection template + overrides database name. All ops guard identifier before string concat.
- **SP binding** in `AppServiceProvider::register` — singleton for `TenantProvisioner::class`. Driver selection: `tenancy.provisioner.force_driver` → `database.connections.{control}.driver` → fallback `sqlite`. Unsupported driver → `RuntimeException`.
- **Config** `tenancy.provisioner.{force_driver, sqlite_storage_path}` with `TENANT_PROVISIONER_FORCE_DRIVER` + `TENANT_SQLITE_STORAGE` env.
- **CLI** `php artisan tenant:db {create|drop|exists} --name=X`. Catches `InvalidTenantIdentifier` + `TenantDatabaseAlreadyExists` → FAILURE. Missing name → INVALID. Unknown action → INVALID.
- **Pest tests** (3 files, 16 cases, 37 assertions, exit 0):
  - `SqliteTenantProvisionerTest` (8): create+exists roundtrip; drop; drop-idempotent; rejects 5 invalid patterns (digit-start, space, SQLi attempt, empty, 64-char); accepts 63-char boundary; `TenantDatabaseAlreadyExists` on duplicate; `connectionConfig` shape; implements contract.
  - `TenantProvisionerBindingTest` (4): force_driver=sqlite + force_driver=pgsql bind correct impl; unsupported throws; default inference from control-connection driver.
  - `TenantDbCommandTest` (4): CLI roundtrip create→exists→drop; missing name; unknown action; invalid identifier surfaces error.
  - Storage uses isolated `sys_get_temp_dir().'/akunta-tenant-dbs-'.uniqid()` + `afterEach` cleanup.
- **Full suites:** accounting **59 tests / 166 assertions** exit 0 (was 43/129, +16/+37). Payroll 11/29 + api-client 9/26 unchanged.

**Design decisions locked:**

- Identifier whitelist single source = `TenantProvisioner::IDENTIFIER_PATTERN` const. Changes propagate to both impls + tests in lockstep.
- `force_driver` config escape-hatch for tests; prod leaves null → inferred from control-connection driver.
- Drop is idempotent on both drivers — cleanup scripts safe to re-run.
- Contract does NOT run migrations. Boundary: provisioner creates empty DB + returns connection config. Caller registers connection + runs migrations. Keeps provisioner unit-testable without migration stack.

**Learnings saved:**

1. **PG DDL identifiers cannot be parameterized** — must concat with `"quoted"` identifier syntax. Whitelist is the mandatory defense. Update `IDENTIFIER_PATTERN` + both impls + tests together.
2. **`$this->artisan()` expects positional args for Artisan signature args**, keyed `--opt` for options. `['action' => 'create', '--name' => 'x']` works.
3. **Config-consuming singletons must be flushable via `app()->forgetInstance(...)` in tests.** Same pattern as step 10c `AutoJournalClient`. Tests mutating `tenancy.provisioner.*` always forget the binding first.

**Deferred to 12b-α:**

- Wire `TenantProvisioner` into `ProvisionTenantAction` — provisioner creates tenant DB + register tenant conn + migrate + move Entity/COA/presets/admin/token seeding onto tenant conn + control `tenants` row stays on control conn.
- Update `TenantResolver` to pull `Tenant->db_name` + register via `connectionConfig()` instead of hardcoded `db_prefix + tenant.id`.
- `tenant:archive --slug=...` drop flow.

**Deferred to 12b-β:** anchor-row mirror + control↔tenant sync (arch §4.3).
**Deferred to 12b-γ / 12c:** `ProvisionTenantJob` async + `provisioning_log` + retry/backoff.

## Locked 2026-04-24 — step 12b-α-i done (Provisioner wired into ProvisionTenantAction + tenant:archive)

Narrow slice of 12b-α. Connection swap + migrations-on-tenant-conn + seed split stay deferred to 12b-α-ii, so existing 59 tests survive untouched. This step only: tenant DB is physically allocated on provision + disposed on archive.

Landed:

- **`ProvisionTenantAction` constructor** now takes a second dependency `TenantProvisioner`.
- **Flow change:** before the inner `runInTransaction`, pre-generate a `$tenantId = Str::ulid()`, compute `$dbName = 'tenant_'.$tenantId`, then call `$this->provisioner->create($dbName)`. Tenant row is created with the pre-generated id so `tenant.id` and `db_name` stay in lockstep (DB file name == tenant id — ops correlation stays trivial).
- **Rollback:** the whole `runInTransaction(...)` block is wrapped in `try { ... } catch (Throwable $e) { $this->provisioner->drop($dbName); throw $e; }`. Drop swallows its own exceptions (best-effort) so the original failure surfaces. Ensures no orphan tenant DB on mid-provision failure.
- **`TenantDatabaseAlreadyExists`** maps to `ProvisionException::seedFailed(...)` so the action only emits its domain exception type. (Collision on ULID is effectively impossible; keep the guard anyway.)
- **CLI** `php artisan tenant:archive --slug=X [--force]`:
  - Lookup tenant by slug, error if missing.
  - Refuse if already archived.
  - Confirm-unless-`--force`: `"DROP tenant DB [%s] and archive [%s]? cannot be undone"`.
  - `$provisioner->drop($tenant->db_name)` → tenant row `status=archived`.
  - Exit codes: INVALID on missing `--slug`, FAILURE on not-found / already-archived, SUCCESS otherwise.
- **`tests/TestCase.php`** — every accounting test now runs in `setUp()`: `config()->set('tenancy.provisioner.force_driver', 'sqlite')` + `sqlite_storage_path = sys_get_temp_dir().'/akunta-test-tenant-dbs'` + `app()->forgetInstance(TenantProvisioner::class)`. Without this, the provisioner defaulted to `pgsql` (inherited from the control-connection driver config) and tried to open a real Postgres connection on every provision call. Shared storage dir is acceptable — ULID-based file names guarantee no collision across tests.
- **Pest tests** `tests/Feature/Tenant/ProvisionerIntegrationTest.php` — 7 cases, 17 assertions:
  - Happy path creates `tenant_<ulid>.sqlite` at the configured storage path + `tenant.db_name == 'tenant_'+tenant.id`.
  - Duplicate slug does NOT leave a stray DB file (dedup check happens before `provisioner->create`).
  - Mid-transaction failure (induced by a listener on `USER_ROLE_ASSIGNED` throwing) triggers the rollback path and the DB file is not left behind.
  - `tenant:archive --force` drops the DB file + flips `tenant.status` to `archived`.
  - Archive rejects already-archived + missing-slug + unknown-slug with the right exit codes.
- **Existing provision tests rewired:** `ProvisionTenantActionTest` expectation `tenant.db_name == 'tenant_'+tenant.id` still holds because tenant id is now pre-generated and passed into `Tenant::create(['id' => $tenantId, ...])`. Kept the assertion — it's a real invariant now, not accidental.
- **Full suites:** accounting **66 tests / 183 assertions** exit 0 (was 59/166, +7/+17 from integration tests). Payroll 11/29 unchanged. api-client 9/26 unchanged.

**Design decisions locked:**

- **Pre-generate tenant id + db_name.** Avoids the chicken-and-egg of "Tenant row needs id but db_name depends on id before row is persisted". Also means `provisioner->create($dbName)` can run before the transaction opens — if the provisioner fails, no wasted DB writes.
- **Best-effort drop on rollback.** Drop-time exceptions are swallowed (the original exception is the one ops need to see). Accepts a tiny risk of orphan DB if drop fails, in exchange for never masking the real failure. If that risk matters later, add a `provisioning_log` table and a reaper job (12c territory).
- **Archive is destructive by default** — requires `--force` OR interactive confirm. No soft-delete-first path. Tenant rows stay in control.tenants with `status=archived` so audit + slug uniqueness are preserved; only the physical DB is dropped.
- **TestCase forces sqlite driver.** The alternative (letting each test config the driver) duplicates boilerplate. Any test that wants PG integration testing can override in its own `beforeEach`.

**Learnings saved:**

1. **Constructor-adding a dependency to a singleton Action breaks every test that runs it until test harness provides the dep.** The SP binds `TenantProvisioner` based on control-connection driver, which defaults to `pgsql` — no PG in tests → `Connector.php:67` PDO exception, every provision test red. Fix lives in `tests/TestCase::setUp()` so it applies globally. Remember: adding a constructor param to an Action that's `app()`-resolved in tests means checking the SP's resolution path against test config.
2. **ULID pre-generation lets you carry an identity across a transaction boundary.** Instead of creating a DB row to reserve an id, mint the ULID up-front and thread it through. Keeps `tenant.id == substr(db_name, 7)` invariant trivial to check + lets side-effects (provisioner.create) precede the tx cleanly.

**Deferred to 12b-α-ii:**

- Register tenant connection via `provisioner->connectionConfig($dbName)` + `Config::set` + `DB::purge`.
- Run rbac + accounting migrations on the tenant DB (`Artisan::call('migrate', ['--database' => 'tenant', '--force' => true])`).
- Move seeds (Entity, COA, preset roles, admin user, App, assignment, ApiToken, audit) onto the tenant connection.
- Keep `Tenant` registry row on the control connection via `Tenant::on($controlConnection)->create(...)`.
- Seed tenant-anchor row (tenant DB mirror of control's tenants row).
- Refactor `TenantResolver` to resolve `Tenant->db_name` + register tenant connection from provisioner.

**Deferred to 12b-β:** anchor-row sync + control↔tenant reconciliation.
**Deferred to 12c:** async `ProvisionTenantJob` + retry + `provisioning_log`.

## Locked 2026-04-24 — v1.2 cash-mgmt done

`apps/cash-mgmt` shipped as third ecosystem app. Mirrors payroll pattern — second auto-journal consumer validates multi-app shape + multi-source-app routing through `AutoJournalClient`.

Landed:

- **Scaffold** (Laravel 11 + Filament v3): composer wired w/ 5 akunta path repos + Filament + Pest 3. `CashMgmtPanelProvider` at `/admin-cash-mgmt` (Sky color) + `->tenant(Entity::class)`. rbac User subclass w/ HasTenants. TenantResolver + tenancy config + `ecosystem_control`/`tenant` PG conns + PHP 8.5 SSL constant patch. `.env.example` APP_URL=8002, CACHE_PREFIX=akunta_cashmgmt, `ACCOUNTING_API_*` pre-wired. Migrations clean: 15 total (3 Laravel + 1 audit + 8 rbac + 1 tenants extend + 2 cash-mgmt).
- **Hooks added to `modules/core`**: `EXPENSE_BEFORE_APPROVE`, `EXPENSE_AFTER_APPROVE`, `EXPENSE_BEFORE_PAY`, `EXPENSE_AFTER_PAY`. Slots into spec §6.1 minimum-set pattern.
- **Migrations:**
  - `funds` — ULID PK, entity_id FK, name, account_code (maps to accounting COA cash line, e.g. `1101` Kas / `1102` Bank), balance decimal(20,2), is_active. UQ(entity_id, name).
  - `expenses` — ULID PK, entity_id + fund_id FKs, expense_date, amount decimal(20,2), category_code (maps to accounting COA expense line, e.g. `6103` Listrik), reference?, memo?, status draft/approved/paid, journal_id? (populated after pay), approved_at/by, paid_at/by, created_by.
- **Models** `Fund` (relations entity + expenses) + `Expense` (STATUS_* constants, `isDraft/isApproved/isPaid`, `idempotencyKeyForPay() = 'cashmgmt-expense-<id>-pay'` — stable across retries/reconcile).
- **Exception** `App\Exceptions\CashMgmtException` — `notDraft / notApproved / zeroAmount / inactiveFund / accountingApiFailed` static factories.
- **Actions:**
  - `ApproveExpenseAction` — authorize `expense.approve` → validate (status=draft + amount > 0) → `EXPENSE_BEFORE_APPROVE` → tx(flip status + audit) → `EXPENSE_AFTER_APPROVE`.
  - `PayExpenseAction` — authorize `expense.pay` → validate (status=approved + amount > 0 + fund active) → `EXPENSE_BEFORE_PAY` → build journal payload (debit `expense.category_code` / credit `fund.account_code`, source_app=`cashmgmt`, source_id=expense.id, memo=expense.memo or `"Pengeluaran <category>"`) → `AutoJournalClient::postJournal($payload)` → on success use journalId; on 409 adopt `existingJournalId` + flag `reconciled_existing=true`; other `ApiException` → `CashMgmtException::accountingApiFailed($msg)`, state unchanged at `approved`. tx(flip status=paid + journal_id + paid_at/by + audit) → `EXPENSE_AFTER_PAY`.
- **Gates** `expense.approve` + `expense.pay` registered in `App\Providers\AppServiceProvider::boot()`, delegating to rbac `User::hasPermission(..., $expense->entity_id)`. Super_admin short-circuit inherited from step 10e.
- **Config** `config/cashmgmt.php` — `accounts.cash` env-backed fallback (`CASHMGMT_ACCOUNT_CASH`, default `1101`). Per-fund override lives on `fund.account_code` column; action prefers it. Config used only when fund record is missing (defensive fallback).
- **Filament resources** `FundResource` + `ExpenseResource` both tenant-scoped (`$tenantOwnershipRelationshipName='entity'`), "Kas Kecil" navigation group:
  - Fund form: name + account_code + balance + is_active. Table: name/badge code/IDR money/boolean. TernaryFilter on active.
  - Expense form: Select fund (active only) + expense_date + amount + category_code + reference + memo. Table: date + fund.name + category badge + IDR money + status badge (gray/warning/success) + journal_id copyable + paid_at. Filters status + fund.
  - ExpenseResource Edit page: **Approve** (confirmable, draft only, calls `ApproveExpenseAction`, Throwable → red toast) + **Pay** (confirmable w/ modal, approved only, calls `PayExpenseAction`, success toast shows journal_id, failure → red toast).
- **Pest tests** (2 files, 12 cases, 28 assertions, exit 0):
  - `ApproveExpenseActionTest` (4): approves+audit; rejects non-draft; rejects zero amount; fires hooks `[before:draft, after:approved]`.
  - `PayExpenseActionTest` (8): happy 201 → paid + journal_id + paid_by + audit + **payload shape verified** (source_app=`cashmgmt`, idempotency_key=`cashmgmt-expense-<id>-pay`, debit category_code / credit fund.account_code, amount formatted decimal-2); 409 duplicate reconciles w/ existing_journal_id + `reconciled_existing=true` in audit; 422 leaves expense approved; 401 leaves expense approved; non-approved reject w/o HTTP; zero amount reject; inactive fund reject; hooks `[before:approved, after:paid]`.
- **Full suites (all apps):** accounting **66/183**, api-client **9/26**, payroll **11/29**, cash-mgmt **12/28**. Total **98 tests / 266 assertions green, exit 0**.
- **Route registration verified:** 10 `admin-cash-mgmt` Filament routes (dashboard + login/logout/tenant + 6 resource routes for funds/expenses CRUD).

**Design decisions locked this step:**

- **Fund has its own `account_code`** instead of using a single config fallback. Rationale: UKM often runs multiple cash accounts (Kas Kecil 1101, Kas Bank 1102), different categories expense different accounts, and audit trail requires the GL account to be recorded on each Fund. Config fallback (`cashmgmt.accounts.cash`) is defensive only; prod flows always use `fund.account_code`.
- **Category as free-text COA code** (`expense.category_code`), not FK to a cash-mgmt-side category table. Keeps consumer app lean — accounting's COA is the single source of truth. Validation of code existence happens server-side at `POST /api/v1/journals` (accounting returns 422 `account_code_not_found` → `CashMgmtException::accountingApiFailed`, caught in UI as red toast).
- **Idempotency key shape `cashmgmt-expense-<id>-pay`** — matches payroll's `payroll-run-<id>-pay` pattern. **Stability = contract.** Changing either shape = breaking change for in-flight journals because accounting's `journals.idempotency_key` UQ keeps the old key pinned. Documented at `Expense::idempotencyKeyForPay()`.
- **v1 `PayExpenseAction` does NOT debit `funds.balance`**. `funds.balance` is a display-only cache — source of truth for cash position is the GL (accounting). Auto-sync of the cache from accounting is deferred; admin can reconcile manually for now. Alternative considered: decrement cache atomically in pay tx — rejected because it adds a dual-write failure mode with the GL.

**Learnings saved:**

1. **`pest()->extend(...)->use(RefreshDatabase::class)->in('Feature')`** applies to files under `tests/Feature/` including nested subdirs. Consistent w/ accounting + payroll pattern.
2. **Second consumer app validates `AutoJournalClient` contract surface.** Any design leak in step 10a's client would've surfaced here; none did. Typed exception hierarchy + `JournalResponse` DTO carry cleanly into completely different domain.
3. **Pre-existing COA codes (`6101 Biaya Gaji`, `6103 Biaya Listrik`)** from step 6's COA seeder cover payroll + cash-mgmt natural categories. When a fourth app lands, check COA seeder coverage before assuming codes exist.

**Deferred (cash-mgmt specific):**

- Recurring expenses (monthly subscriptions) — hook-ready via scheduled action.
- Per-category budget envelopes + over-budget guard (listener on `EXPENSE_BEFORE_APPROVE`).
- Expense attachments (receipts) — reuse `attachments` polymorphic pattern from spec §6.2.
- Fund balance auto-sync from accounting GL (reporting side-query) — wait for reporting step.
- Multi-currency funds — out of v1 per spec §4.7.H.

---

## Pending 2026-04-24 — cross-app entity-switch + Google SSO requirements

### LEGACY section (kept for historical context — cash-mgmt portion now done):

#### Paused → DONE: v1.2 cash-mgmt scaffold (tasks 41-47 all completed)

State when paused (historical):

- `apps/cash-mgmt/` Laravel 11 skeleton created via `composer create-project`.
- Composer wired: 5 akunta path repos (`../../modules/{core,rbac,audit,ui,api-client}` symlinked) + `filament/filament ^3.0` + Pest 3 dev deps. `minimum-stability: dev`.
- Filament `CashMgmtPanelProvider` at `id('cash-mgmt')`, `path('admin-cash-mgmt')`, color `Color::Sky`, `->tenant(Entity::class)`. Registered in `bootstrap/providers.php`.
- Default `App\Models\User` + `UserFactory` + `0001_01_01_000000_create_users_table.php` deleted. Replaced with rbac User subclass implementing `HasTenants` (mirror of payroll).
- `0001_01_01_000003_create_sessions_and_password_resets_tables.php` in place.
- `TenantResolver` middleware copied + registered globally in `bootstrap/app.php`.
- `config/tenancy.php` exempt `/admin-cash-mgmt*`. `config/database.php` patched for PHP 8.5 SSL constant + `ecosystem_control` + `tenant` PG connections appended.
- `.env.example` written: APP_URL=8002, CACHE_PREFIX=akunta_cashmgmt, `ACCOUNTING_API_*` block pre-wired.

**Outstanding before cash-mgmt is smoke-green:**

1. Reset `database/seeders/DatabaseSeeder.php` — still references default `User::factory()->create(...)` which will fail (User has no factory now).
2. Generate `.env` + `php artisan key:generate` + `composer dump-autoload -o`.
3. Smoke `migrate:fresh --database=sqlite` on a tmp sqlite file — expect 12 migrations (3 Laravel + 1 audit + 8 rbac).
4. Verify `php artisan route:list` shows 4 `admin-cash-mgmt` routes.

**Outstanding to finish v1.2 (tasks 42-47):**

- Migrations `funds` + `expenses` (ULIDs, entity_id FK, status draft/approved/paid, journal_id nullable, idempotency pattern identical to payroll_runs).
- Models `Fund` + `Expense` with `isDraft/isApproved/isPaid` + `idempotencyKeyForPay()`.
- `modules/core` `Hooks` additions: `EXPENSE_BEFORE_APPROVE`, `EXPENSE_AFTER_APPROVE`, `EXPENSE_BEFORE_PAY`, `EXPENSE_AFTER_PAY`.
- `CashMgmtException` w/ static factories. `ApproveExpenseAction`. `PayExpenseAction` (consumes `AutoJournalClient`, idempotency_key `cashmgmt-expense-<id>-pay`, source_app `cashmgmt`, debits `expense.category_code`, credits env-backed `CASHMGMT_ACCOUNT_CASH` default `1101`).
- Gates `expense.approve` + `expense.pay` in `AppServiceProvider`. `config/cashmgmt.php`.
- Filament `FundResource` + `ExpenseResource` with Approve + Pay header actions on Edit page (mirror payroll pattern).
- Pest tests mirroring `PayPayrollActionTest`: `Http::fake` happy 201, 409 reconcile, 422/401 rollback, reject non-approved, hooks firing.

### NEW REQUIREMENT (user-raised 2026-04-24): cross-app entity switching

> Spec §8.3 already mandates this ("Multi-entitas yang dapat dipilih ... Dengan bergantinya entitas, segala ekosistem juga mengikuti."). User reiterated 2026-04-24 — treat as hard requirement, not nice-to-have.

**Current state:**

- **In-app switch: easy.** Filament's built-in tenant switcher auto-renders since every panel (accounting/payroll/cash-mgmt) sets `->tenant(Entity::class)`. `User::getTenants()` feeds the dropdown with entities user is assigned to. `User::canAccessTenant()` guards URL-swap attempts. User clicks → URL swaps to `/admin-{app}/{new-entity}/...`.
- **Cross-app switch: NOT synced.** Each panel URL is independent. Switching in cash-mgmt does NOT propagate to accounting or payroll — user must switch manually in each.

**Options evaluated:**

1. **Shared cookie on ecosystem domain** (e.g. `.akunta.local`). Each app's middleware reads `selected_entity_id` cookie; if URL tenant ≠ cookie, redirect to cookie. Writes cookie on switcher click. Simple, works same-domain (subdomain-per-app OR single-domain w/ path segmentation).
2. **localStorage + `postMessage`** — JS stores selection, broadcasts via messaging. Brittle cross-origin, fine same-origin.
3. **JWT claim** — USE_MAIN_TIER=true case: main-tier holds current entity as JWT claim, every app derives same value. Cleanest for SaaS mode. Couples sync to main-tier rollout (step 11).
4. **Shared Redis state** — key `user:{id}:current_entity`. Middleware in each app reads + overrides URL tenant. Works cross-domain + cross-app. Needs Redis reachable from each.

**Recommendation:**

- **Interim (before step 11):** option 1 (shared cookie) as a small `SharedEntitySelector` middleware in each app. Write cookie on switcher click (via a small JS hook in panel layout + a `/entity/select` endpoint that sets the cookie + redirects).
- **Long-term (step 11+):** migrate to option 3 (JWT claim) so SaaS multi-app deployments get sync via auth, not cookies.

**Implementation plan (future step, label = "step 13 cross-app entity sync"):**

1. Add `App\Http\Middleware\SharedEntitySelector` in each app. Reads `selected_entity_id` cookie. If URL tenant differs + user has access, 302 to the cookie value. Registered AFTER TenantResolver + before panel middleware.
2. Add POST endpoint `/entity/select` that validates, sets cookie (domain = `env('ECOSYSTEM_BASE_DOMAIN')`, httpOnly, secure in prod, sameSite=Lax), then redirects back to `Referer` with the new entity in the path.
3. Hook into Filament's tenant switcher to POST to `/entity/select` instead of navigating directly. Possibly via a Filament Renderhook on panel-menu tenant-menu.
4. Test: integration test hits cash-mgmt switcher → asserts cookie set → hits accounting root → asserts 302 to same entity.
5. Document env var `ECOSYSTEM_BASE_DOMAIN` across all three apps' `.env.example`.

**Status:** captured as explicit user requirement. Scheduled AFTER v1.2 cash-mgmt smoke-green + domain complete. Before building any further apps or refactoring to main-tier.

### NEW REQUIREMENT (user-raised 2026-04-24): Google SSO login/register

> "User can login or register easily via Google SSO as alternative login or register using email." — treat as hard requirement alongside email/password.

**Current state:**

- Every panel (accounting / payroll / cash-mgmt) ships Filament's default email/password login only (`->login()` in PanelProvider).
- `users.password_hash` is already nullable (rbac migration) — schema already supports no-password accounts.
- `users.main_tier_user_id` column exists as nullable but is unused; spec §5.6 hints at SSO path via main-tier. Currently standalone mode (`USE_MAIN_TIER=false`) has no SSO wired.
- No `google_id` / `avatar_url` columns. No OAuth routes. No Socialite installed.

**Decisions that remain open (before coding starts, pick in the step itself):**

1. **Register vs login-only?** SSO accepts brand-new users (creates account on first Google login) OR login-only (user must already exist via admin invite, Google just binds). SaaS signup goes through WordPress → tenant provision → Google can login-only. Direct-Google-registration for self-hosted case is unclear — tenant context must come from somewhere (which tenant owns the new user?). **Rec: login-only + explicit invite/provision flow creates user row first; Google binds on first login via email match.** Direct-register-via-Google deferred.
2. **Library:** Laravel Socialite (standard Google driver) vs `dutchcodingcompany/filament-socialite` (Filament v3 plug-in that adds SSO button to login page + handles binding automatically). **Rec: filament-socialite** — battle-tested, matches our panel-first UX. Falls back to raw Socialite for non-Filament routes (API OAuth flows later).
3. **Scope:** identical flow per app (accounting + payroll + cash-mgmt each consume Google directly) vs single main-tier handles SSO + issues JWT to apps. **Rec short-term (pre step 11):** each app wires Socialite locally — less architecture churn, matches standalone mode. **Long-term (step 11+):** main-tier becomes SSO broker; apps delegate via OIDC.
4. **Account linking rule:** user with existing email signs in via Google → link `google_id` automatically (email-match = proof of ownership) OR require explicit "link account" confirmation (guards against hijack if email provider sells domain). **Rec: auto-link on first Google login IF existing user has `email_verified_at` set; otherwise show confirmation dialog.**
5. **Multi-provider extensibility:** design columns so Google is one of N providers (GitHub/Microsoft/etc later)? Either wide-table (`google_id`, `github_id`, ...) or `social_accounts` pivot (`user_id`, `provider`, `provider_user_id`). **Rec: `social_accounts` pivot** — clean for N providers + per-provider revoke.

**Implementation plan (future step, label = "step 14 Google SSO"):**

1. Migration `social_accounts`: `id ulid, user_id fk → users cascadeOnDelete, provider string(40), provider_user_id string, email nullable, avatar_url nullable, linked_at, last_used_at`, UQ(`provider, provider_user_id`) + UQ(`user_id, provider`) + index(`user_id`).
2. Model `Akunta\Rbac\Models\SocialAccount` in rbac module. `User::socialAccounts(): HasMany`.
3. Add `Akunta\Rbac\Models\User` method `linkSocial(string $provider, array $profile): SocialAccount` (idempotent `firstOrCreate` on `provider + provider_user_id`).
4. Install `laravel/socialite` at **root composer.json** (shared across apps) + `dutchcodingcompany/filament-socialite` per app that needs it.
5. Config `config/services.php`: `google.client_id / client_secret / redirect` entries (env-backed per-app since each app has its own panel URL).
6. Routes: `/auth/google/redirect` + `/auth/google/callback` per app. Callback resolves `socialite->user()`, matches email to existing `User`, calls `User::linkSocial('google', ...)`, logs in via Filament auth guard.
7. UI: filament-socialite plugin injects "Sign in with Google" button on `/admin-*/login` page automatically.
8. Per rec #4: auto-link if `email_verified_at IS NOT NULL`, else redirect to confirmation page showing `"Link Google account <email> to existing Akunta account?"`.
9. Audit entry on every successful SSO login (`user.sso_login` action with `provider` metadata).
10. Tests: Pest w/ Socialite faker. Login existing user + email match → binds SocialAccount; login existing user w/o email match → new user creation blocked (configurable via `AUTH_SSO_AUTO_REGISTER` env, default false for self-hosted); second login → reuses existing binding, updates `last_used_at`; revoked SocialAccount → Google login rejected; email mismatch on re-login (Google email changed) → update existing link with new email but require admin re-confirm (future v2 — v1 just updates silently).
11. Env: each app `.env.example` gains `GOOGLE_CLIENT_ID=`, `GOOGLE_CLIENT_SECRET=`, `GOOGLE_REDIRECT_URI=`, `AUTH_SSO_AUTO_REGISTER=false`.

**Status:** captured as explicit user requirement. Scheduled in the priority list below (step 14). Lands after step 13 (cross-app entity sync) because SSO flow needs auth stable and entity context will be different per-panel.

## Locked 2026-04-25 — step 13 done (cross-app entity sync via shared cookie)

Delivers the interim solution per the user-raised requirement: in-app entity switch stays easy (Filament built-in tenant dropdown), and switching propagates across sibling apps via a shared cookie. Long-term JWT-claim path (step 11+) remains on the roadmap.

Landed (in all 3 apps — accounting, payroll, cash-mgmt):

- **`App\Http\Middleware\SharedEntitySelector`** — after-response middleware. If the current route carries a `{tenant}` parameter (Filament panel convention) and the visited entity id differs from the `akunta_entity` cookie, writes a fresh cookie pointing at the visited entity. No-op on routes without `{tenant}`, no-op when cookie already matches. Cookie shape: name `akunta_entity`, value = entity ULID, lifetime 30 days rolling, httpOnly, sameSite=lax, secure follows `session.secure`, domain = `config('tenancy.ecosystem_base_domain')` (null = same-origin only, dev default).
- Registered in each panel's `->middleware([...])` list AFTER Filament's session/auth chain so we have auth + route + model context.
- **`App\Models\User::getDefaultTenant(Panel)`** (Filament `HasDefaultTenant` contract) — reads cookie, verifies `Entity::find(...)` + `canAccessTenant(...)`, returns the cookie entity if valid. Otherwise falls back to the first result of `getTenants($panel)`. Handles null cookie, missing entity, and inaccessible entity silently. Applies across all 3 apps identically.
- **Cookie encryption exempt list** — `bootstrap/app.php` in each app: `$middleware->encryptCookies(except: [SharedEntitySelector::COOKIE_NAME])`. Cookie is a non-sensitive ID, stays unencrypted so sibling apps on the ecosystem domain read the same plaintext value. Tampering is caught by `canAccessTenant()` check in `getDefaultTenant`.
- **Config** `tenancy.ecosystem_base_domain` + env `ECOSYSTEM_BASE_DOMAIN` added to all 3 apps' `config/tenancy.php` + `.env.example`.
- **Pest tests** (accounting, `tests/Feature/Tenancy/SharedEntitySelectorTest.php`, 8 cases, 13 assertions, exit 0): writes cookie on `{tenant}` URL w/ httpOnly + lax; no-op when cookie matches; rewrites on different entity; no-op without `{tenant}`; `getDefaultTenant` prefers cookie when accessible; falls back when inaccessible/missing/stale; tests use `withoutMiddleware(TenantResolver::class)` for isolation and `withUnencryptedCookie` since the cookie is exempt from encryption.
- **Full suites post step 13:** accounting **74/196** (+8 / +13 from step 13), payroll 11/29, cash-mgmt 12/28, api-client 9/26.

**Design decisions locked this step:**

- **Middleware writes cookie; model reads cookie.** Write side is infrastructural (runs on every response); read side is user policy (honors `canAccessTenant`). Splitting them keeps each layer single-purpose.
- **Cookie unencrypted by design.** Entity ID isn't sensitive + cross-app readability matters more than encryption. `canAccessTenant` is the trust boundary. Documented inline.
- **No cookie on root `/admin-*` paths** — only writes when URL has `{tenant}`. Filament's default tenant resolver calls `getDefaultTenant` which reads cookie. So root visit → `getDefaultTenant` → cookie → redirect to `/admin-*/{entity}` → that response writes the same cookie (idempotent).
- **Same-origin default** — `ECOSYSTEM_BASE_DOMAIN` null in dev/test. Production sets e.g. `.akunta.app` so cookies span `accounting.akunta.app`, `payroll.akunta.app`, `cash.akunta.app`. Single-domain deploys (all paths on one host) work too since cookie defaults to current host.

**Learnings saved:**

1. **`withCookie` in Laravel tests goes through the encryption pipeline even for exempt cookies** — use `withUnencryptedCookie` to simulate a browser sending a plaintext cookie. Noticed when test 2 ("no-op when cookie matches") failed silently because the encrypted payload never equaled the entity id.
2. **Global `TenantResolver` middleware intercepts non-`/admin-*` test routes with 400.** Custom Pest routes for middleware unit tests must `$this->withoutMiddleware(TenantResolver::class)` in `beforeEach`. Otherwise the global-append middleware runs before the test's custom route-level middleware and short-circuits.
3. **Per-app middleware duplication is fine v1.** `SharedEntitySelector` is copy-pasted across 3 apps, not promoted to `modules/ui` or `modules/core`. Reason: apps are intended to stay independently deployable + middleware is 70 LOC. Promote only if a 4th+ app brings a divergent variant.

**Deferred:**

- Actual cross-origin test harness (would need 2 Laravel apps running simultaneously on different ports w/ shared `.akunta.local` — defer to a dedicated integration suite).
- Filament tenant switcher `onclick` hook to flush cookie via AJAX before URL nav (current approach lets server write on next request, which is one request late — acceptable UX).
- Retire this middleware once step 11 main-tier JWT claim ships. Cookie is interim.

## Locked 2026-04-25 — step 14-i done (SocialAccount schema + User::linkSocial helper)

Narrow data-layer slice of the Google SSO requirement. Schema + rbac model + helper are shared by every app; per-app Socialite install + filament-socialite plugin + OAuth callback lands later as step 14-ii (heavier, needs composer installs per app + real OAuth config).

Landed:

- **Migration** `modules/rbac/database/migrations/2026_04_24_000200_create_social_accounts_table.php` — ULID PK, `user_id` FK → users cascadeOnDelete, `provider` string(40), `provider_user_id` string, `email` nullable, `avatar_url` nullable string(500), `linked_at` timestampTz, `last_used_at` timestampTz nullable, timestampsTz. UQ `(provider, provider_user_id)` (one external account cannot link to two users) + UQ `(user_id, provider)` (one user has at most one account per provider) + index `user_id`.
- **Migration** `modules/rbac/database/migrations/2026_04_24_000210_extend_users_with_email_verified.php` — adds `email_verified_at` timestampTz nullable to the `users` table. Powers the auto-link rule from decisions' linking-rule #4: auto-link if `email_verified_at IS NOT NULL`, else confirmation prompt (UX lands in 14-ii).
- **Model** `Akunta\Rbac\Models\SocialAccount` — `HasUlids`, `$guarded=[]`, casts `linked_at` + `last_used_at` to datetime, `user()` belongsTo.
- **`User` (rbac) helpers:**
  - `socialAccounts(): HasMany` relation.
  - `linkSocial(string $provider, array $profile): SocialAccount` — idempotent on `(user_id, provider)` via `firstOrNew`. Updates `provider_user_id` + `email` + `avatar_url` + `last_used_at`. Sets `linked_at` on first insert only (so "when did we first connect this" is preserved across relinks).
  - Doc comment: caller vouches that OAuth flow verified ownership of `provider_user_id` — the model does not re-verify.
  - Added `email_verified_at` cast on User.
- **Pest tests** (`apps/accounting/tests/Feature/Rbac/SocialAccountTest.php`, 5 cases, 19 assertions, exit 0):
  - `linkSocial` creates row w/ provider_user_id + email + avatar + linked_at + last_used_at.
  - Second call on same `(user_id, provider)` is idempotent — returns same row id, refreshes email/avatar, preserves linked_at, advances last_used_at.
  - DB UQ enforcement: different user with same `(provider, provider_user_id)` throws `QueryException`.
  - `user->delete()` cascades, `social_accounts` rows gone.
  - `User::socialAccounts()` HasMany returns linked accounts.
- **Full suites post step 14-i:** accounting **79/215** (+5/+19), payroll 11/29, cash-mgmt 12/28, api-client 9/26 → **111 tests / 298 assertions total**, exit 0.

**Design decisions locked this step:**

- **Pivot table `social_accounts`** (not wide columns `google_id / github_id / ...` on `users`). Extends to N providers without schema churn. Index + both UQs support the expected query shapes: "find user by google sub" (UQ1), "list providers for user" (UQ2).
- **Caller vouches for verification.** The model trusts the caller (OAuth flow) to have proven ownership of `provider_user_id`. Keeps the model testable without OAuth infra + matches Laravel Socialite's normal usage pattern.
- **`linked_at` is sticky, `last_used_at` advances.** First linked timestamp is preserved across relinks — useful for audit ("since when did this user use Google login"). Last-used updates on every call — supports UI like "last login 2 days ago".
- **`email_verified_at` on users** is additive, nullable, no seeding. Existing users remain unverified until either: (a) admin marks verified manually, (b) email-verification flow ships as part of step 14-ii, (c) they log in via Google with a matching verified Google email — at which point auto-link rule promotes `email_verified_at` to Google's verification timestamp (defer exact semantics to 14-ii).

**Learnings saved:**

1. **Adding a migration to rbac module that touches `users` goes in rbac, not apps/accounting.** Same lesson as step 12a's tenants-extend mistake — whichever module owns the create-table migration must also own the alters. Applied correctly this time.
2. **`sleep(1)` in idempotency test is deliberate.** The test needs `last_used_at` to be strictly greater than first call; DB timestamp resolution is 1s on many drivers. Using `Carbon::setTestNow()` would be cleaner — swap to that pattern when we tighten test speed.

**Deferred to step 14-ii (per-app Socialite install + OAuth flow):**

- `composer require laravel/socialite dutchcodingcompany/filament-socialite` in each of accounting + payroll + cash-mgmt.
- `FilamentSocialitePlugin::make()->providers([...])` wired in each panel provider, `registration(false)` for login-only v1.
- `userResolver` closure that matches by email, invokes `$user->linkSocial('google', [...])`, honors `email_verified_at` gate for auto-link.
- `/auth/google/redirect` + `/auth/google/callback` routes per app (filament-socialite ships these).
- `config/services.php` google.client_id/secret/redirect + envs `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`.
- `AUTH_SSO_AUTO_REGISTER=false` default — if flipped on, `userResolver` creates a User row when match missing.
- Audit entry `user.sso_login` with `provider` + ip metadata on every successful SSO.
- Integration tests using `Socialite::fake()` or bypass-at-userResolver pattern.

**Deferred to step 14-iii / step 11 (main-tier broker):**

- Retire per-app Socialite clients; delegate to main-tier JWT with `google_linked=true` claim.
- Multi-provider grid (GitHub / Microsoft / etc).
- Account-linking confirmation UI for unverified emails.
- SSO login throttle + abuse protection.

## Locked 2026-04-25 — step 14-ii done (per-app Google SSO wired)

Browser-usable end of the Google SSO pipe. 14-i's `SocialAccount` model now implements filament-socialite's contract + each panel loads the plugin configured for our ULID-based user store + our v1 auto-link rule ("verified email required").

Landed:

- **Composer:** `laravel/socialite ^5.26` + `dutchcodingcompany/filament-socialite ^2.4` installed in all 3 apps.
- **`Akunta\Rbac\Models\SocialAccount` implements `FilamentSocialiteUser` contract** — plugin uses our model directly. Static `findForProvider` + `createForProvider` methods map plugin's `provider_id` to our `provider_user_id` column; `createForProvider` also populates `email`, `avatar_url`, `linked_at`, `last_used_at` from the Socialite oauth user.
- **Plugin registered in each panel provider** (`AccountingPanelProvider`, `PayrollPanelProvider`, `CashMgmtPanelProvider`) via `->plugin(FilamentSocialitePlugin::make()...)`:
  - Google provider (Red, globe icon, label "Google").
  - `->userModelClass(\App\Models\User::class)` — per-app User subclass (HasDefaultTenant + HasTenants).
  - `->socialiteUserModelClass(\Akunta\Rbac\Models\SocialAccount::class)` — no separate plugin table.
  - `->registration(function (...) { ... })` gate closure: existing user matched by email → allow ONLY if `email_verified_at !== null`; no match → allow only if `config('services.akunta_sso.auto_register')` is true (default false).
  - Plugin auto-wires `/<panel-id>/oauth/{provider}` + `/<panel-id>/oauth/callback/{provider}` routes.
- **`config/services.php`** in each app: `google.{client_id, client_secret, redirect}` + `akunta_sso.auto_register` env-backed.
- **`.env.example`** gets `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `AUTH_SSO_AUTO_REGISTER=false`. Redirect URIs target each panel's canonical callback, e.g. `http://localhost:8000/accounting/oauth/callback/google`.
- **Tenancy exempt_paths** extended per app: `/accounting/oauth/*`, `/payroll/oauth/*`, `/cash-mgmt/oauth/*`. Without these, the global `TenantResolver` middleware 400s OAuth callbacks with "Unable to resolve tenant context".
- **Pest tests** `apps/accounting/tests/Feature/Auth/GoogleSsoTest.php` — 5 cases, 19 assertions, exit 0. Mockery stubs `Socialite::driver('google')->user()` returning a mock `SocialiteUserContract`. Coverage:
  - Verified-email existing user → callback creates `SocialAccount` link + authenticated.
  - Unverified-email existing user → registration gate returns false → no link + guest.
  - No matching email + auto-register=false → no user created + no link + guest.
  - Returning user with existing link → single link row, authenticated as original owner.
  - UQ enforcement verified.
- **Full suites post step 14-ii:** accounting **84/234** (+5/+19), payroll 11/29, cash-mgmt 12/28, api-client 9/26 → **116 tests / 317 assertions green total**.

**Design decisions locked:**

- **Reuse `social_accounts` as plugin link table.** Chose NOT to publish filament-socialite's built-in `socialite_users` migration (incompatible shape: auto-increment + `provider_id` column). Made `SocialAccount` implement the plugin's contract + override static factories to translate columns. Zero duplication of link state.
- **Registration closure as single gate.** All OAuth "can this login succeed?" logic in one closure; no splitting across `resolveUserUsing`/`createUserUsing`/separate verification checks.
- **Per-app Socialite install, not shared at root.** Same pattern as per-app Filament install. Apps stay independently deployable.
- **Redirect URI embeds panel id, not panel path.** filament-socialite builds routes under `/<panel-id>/oauth/...` (panel ID = `accounting` / `payroll` / `cash-mgmt`), NOT panel path (which would be `admin-accounting` etc).
- **`auto_register` config at `services.akunta_sso.auto_register`**, not in `config/auth.php`. Services-level flag is appropriate for external-provider policy.

**Learnings saved:**

1. **filament-socialite route prefix = panel ID, NOT panel path.** Caught when `TenantResolver` rejected the callback — added exempt paths per app.
2. **Mockery facade stubs suffice for unit testing OAuth callback** — `Socialite::shouldReceive('driver')->andReturnSelf() + shouldReceive('user')->andReturn(...)`. No need for full `Socialite::fake()`.
3. **Plugin catches `InvalidStateException` from missing session state** — our unit tests hit `/oauth/callback/*` without the redirect that would set state. Works because the mocked `user()` call succeeds before state check asserts.

**Deferred to step 14-iii (future):**

- Panel login page "Sign in with Google" button render verification (browser-level; requires filament-socialite views:publish + cookie-consent styling).
- `user.sso_login` audit entry via listener on `SocialiteUserConnected` + `Login` events.
- Multi-provider: GitHub / Microsoft / Azure AD. Today only Google wired.
- Proper `Socialite::fake()` when stable helpers ship.
- Account linking confirmation UI for unverified-email users (today silently rejected).

## Locked 2026-04-25 — reporting phase 1 done (Trial Balance + Balance Sheet + Income Statement)

Spec §10 phase 1. Three reports compute directly from `journal_entries` with posted-only + date filters. No extra domain tables. Covers ~70% of daily UKM bookkeeping needs. Deferred (phase 2): Arus Kas, Buku Besar drill-down, Aged AR/AP, comparative 2-period, export PDF/XLSX.

Landed:

- **Services** in `apps/accounting/app/Services/Reporting/`:
  - `TrialBalanceService::compute($entityId, $asOfDate)` — per-account debit/credit sums from posted journals up to `as_of` inclusive. Normal-balance-aware net balance. Only postable accounts w/ non-zero activity. Grand totals tie if every posted journal was itself balanced (enforced by `PostJournalAction`).
  - `IncomeStatementService::compute($entityId, $start, $end)` — aggregates `revenue` / `cogs` / `expense` accounts in inclusive date range. Computes `gross_profit = revenue - cogs`, `net_income = gross_profit - expenses`. Returns account-level lines for drill-down.
  - `BalanceSheetService::compute($entityId, $asOfDate, ?$periodStart)` — groups postable accounts by type into assets / liabilities / equity at cutoff. Injects YTD net income from nested `IncomeStatementService` over `(periodStart default = year-Jan-1) → asOfDate`. Returns `balanced` boolean asserting Assets == Liabilities + Equity (incl. YTD NI).
- **Filament pages** (`apps/accounting/app/Filament/Pages/`):
  - `TrialBalance` — nav group "Laporan", calculator icon. Date picker + Refresh. Blade at `resources/views/filament/pages/trial-balance.blade.php` renders code / name / type / debit / credit / balance table with IDR thousands-dot decimal-comma.
  - `BalanceSheet` — scale icon. Two-column layout (Aktiva left, Kewajiban + Ekuitas right). Inline "Laba Tahun Berjalan" line from IS. Balance status footer (green ✓ or red ⚠).
  - `IncomeStatement` — chart-bar icon. Date range (start/end w/ `afterOrEqual`). Stacked Pendapatan → HPP → Laba Kotor → Biaya Operasional → Laba Bersih. Emerald-highlighted net income.
  - All pages tenant-scoped via Filament's `->tenant(Entity::class)`. Shared Livewire pattern: `mount()` fills form + runs once; `run()` reads `$this->form->getState()` + stores result in `?array $report`.
- **Routes:** `/admin-accounting/{tenant}/trial-balance`, `/balance-sheet`, `/income-statement` all registered.
- **Pest tests** `apps/accounting/tests/Feature/Reports/ReportingTest.php` — 7 cases, 22 assertions, exit 0. Fixture helper `$this->postJournal()` bypasses `PostJournalAction` (sets status=posted directly — tests aggregation math, not post pipeline). Coverage:
  - Trial balance: 3 journals → grand totals tie at 1.7M; per-account balances match expected.
  - Trial balance excludes draft journals.
  - Trial balance date filter works.
  - Income statement: revenue - cogs - expense = net income (500k).
  - Income statement date range filter excludes out-of-range.
  - Balance sheet balanced: 10M opening + 2M revenue - 500k expense → Assets = L+E = 11.5M.
  - Balance sheet balanced after reversal mirror entry.
- **Full suites post reporting:** accounting **91/256** (+7/+22), payroll 11/29, cash-mgmt 12/28, api-client 9/26 → **123 tests / 339 assertions green total**.

**Design decisions locked:**

- **All-`bcmath` arithmetic on string amounts.** Every balance/sum/reduce uses `bcadd / bcsub / bccomp` with scale=2. Prevents float rounding on IDR billion-size amounts. `decimal:2` Eloquent cast keeps ingress as string.
- **YTD net income auto-injected into equity on Balance Sheet.** Without it, Neraca never balances between closing periods — Revenue sits on IS side until closed to Retained Earnings. Standard "current year earnings" auto-line. Manual period-close flow lives separately; reports stay consistent meanwhile.
- **Services return structured arrays w/ nested Collections**, not DTOs. Simpler for Blade views; DTO ceremony adds no runtime value for read-side.
- **Fixture helper `$this->postJournal()` in tests bypasses `PostJournalAction`.** Tests aggregation math, not post pipeline. Direct `Journal::create(['status' => 'posted'])` gives room to seed edge cases.
- **No Arus Kas in phase 1.** Indirect-method Cash Flow needs working-capital reconciliation (AR/AP/inventory) — those domain tables don't exist yet. Direct-method from cash-touching journals is computable but non-standard for UKM. Defer.

**Learnings saved:**

1. **`Collection::reduce` with `'0'` initial returns `'0'` (no scale) when collection is empty** — breaks `->toBe('0.00')`. Use `'0.00'` as initial to preserve bcmath scale. Applied to all 3 services.
2. **SQLite `LEFT JOIN journals ON ... AND journals.status = 'posted' AND journals.date <= ?`** needs filter INSIDE join clause, not WHERE — else accounts with no activity get filtered out entirely. Laravel query builder's closure form on `leftJoin` supports it.

**Deferred to reporting phase 2:**

- Comparative (side-by-side 2-period) BS + IS.
- Arus Kas (Cash Flow) — needs AR/AP domain OR direct-method decision.
- Buku Besar (General Ledger) drill-down per-account-date-range. Data there, needs UI.
- Neraca Saldo after closing vs before closing (closing entries flow).
- Aged AR / Aged AP — needs AR/AP transaction tables.
- Export: PDF (`barryvdh/laravel-dompdf`) + XLSX (`maatwebsite/excel`). Spec §4.7.K.
- Consolidated multi-entity report — needs intercompany elimination rules.

## Locked 2026-04-25 — step 12b-α-ii-min done (tenant DB bootstrap — migrations + anchor row mirror)

Minimal slice of 12b-α-ii. Delivers real schema on tenant DB + anchor row mirror per arch §4.3. Does NOT touch `TenantResolver`, `User` auth paths, or seed locations — full connection swap + seed split deferred to 12b-α-iii.

Landed:

- **`ProvisionTenantAction` extended** — after `provisioner->create($dbName)` succeeds:
  1. Dynamically register a unique connection `tenant_bootstrap_<ulid>` via `Config::set` + `DB::purge`.
  2. `Artisan::call('migrate', ['--database' => $conn, '--force' => true])` runs full migration chain on tenant DB. All rbac + audit + app-local migrations picked up via service providers — no `--path` needed.
  3. `DB::connection($conn)->table('tenants')->insert([...])` writes anchor row mirror (id, slug, name, db_name, plan, status=active, accounting_method, base_currency=IDR, locale=id_ID, timezone=Asia/Jakarta, audit_retention_days=1095, provisioned_at, timestamps).
  4. `DB::purge($conn)` releases PDO handle.
- **Rollback extended** — bootstrap failure wraps as `ProvisionException::seedFailed('tenant DB bootstrap: ...')` + best-effort `provisioner->drop($dbName)` + purge before re-throw.
- **Pest tests** `apps/accounting/tests/Feature/Tenant/TenantDatabaseBootstrapTest.php` — 2 passing, 1 skipped:
  - Tenant DB has 16 expected tables (`tenants, entities, users, apps, permissions, roles, role_permissions, user_app_assignments, social_accounts, audit_log, accounts, periods, journals, journal_entries, api_tokens, migrations`).
  - Anchor row matches control row id/slug/name + IDR/id_ID defaults applied.
  - Bootstrap-rollback test skipped — covered indirectly by existing `ProvisionerIntegrationTest` rollback case; dedicated fault injection deferred.
- **No regression** — 91 existing accounting tests + 11 payroll + 12 cash-mgmt + 9 api-client all green. Seeds still on default conn.
- **Full suites:** accounting **94/282** (+3/+26), payroll 11/29, cash-mgmt 12/28, api-client 9/26 → **126 tests / 365 assertions green total**.

**Design decisions locked:**

- **Per-provision unique connection name** (`tenant_bootstrap_<ulid>`) — avoids clobbering long-lived `tenant` connection pointer + keeps bootstrap side-effect-free.
- **Hardcoded defaults in anchor INSERT** — redundant with migration-level defaults but explicit intent. Raw `table()->insert` bypasses Eloquent; better to be explicit than rely on implicit.
- **Seeds stay on default conn (v1)** — migration-to-seed move is 12b-α-iii. Current step establishes schema foundation without breaking auth/query paths.
- **`Artisan::call('migrate', ['--database' => ...])` runs all registered migrations** — no per-path invocation needed. Modules' migration paths are globally discoverable via service providers.
- **`DB::purge($conn)` after use** — releases PDO handle; lets next test/provision allocate clean state. Also good hygiene for Windows file handle release.

**Learnings saved:**

1. **`Artisan::call('migrate', ['--database' => $conn])` runs ALL registered migrations on that connection** regardless of which connection owns the migration — because modules register paths globally with the Laravel migrator.
2. **`DB::connection($conn)->table(...)->insert(...)` bypasses Eloquent** — must include `created_at` + `updated_at` + column defaults manually.
3. **Per-test migrate (4s) acceptable but noticeable.** If suite time becomes concern, share a single-migrated template DB + copy file per test instead of re-migrating each time. Not worth optimizing now.

**Deferred to 12b-α-iii:**

- Move seeds (Entity, COA, preset roles, admin user, App, assignment, ApiToken, audit) from default conn onto tenant conn. Requires every seeder + model call to target tenant conn, OR `DB::setDefaultConnection($tenantConn)` swap with save/restore around the seed block.
- Refactor `TenantResolver` to use `Tenant->db_name` + `provisioner->connectionConfig()` for real connection swap. Remove `/admin-*` exempt bypasses.
- Auth path (Filament login, session) on tenant connection — after seed split, users live on tenant only.
- Cross-tenant login pre-resolution — login page must query control DB for user-tenant mapping before swapping.

**Deferred to 12b-β:** bidirectional anchor-row sync (control ↔ tenant). Today's insert is one-way.

**Deferred to 12c:** async queued `ProvisionTenantJob` + retry/backoff + `provisioning_log`.

## Next Step

Step 12b-α-ii-min closed. Remaining priority:

1. **12b-α-iii** — seed split + TenantResolver connection swap + tenant-conn auth. Multi-hour refactor; expects test-harness rewiring across 94 accounting tests. *Dibatalkan 2026-11-19 — diganti isolasi `tenant_id` + RLS di shared database (lihat "shared database multi-tenant").*
2. **Reporting phase 2** — Buku Besar drill-down + PDF/XLSX export + comparative BS/IS. Low risk, demo-ready.
3. **Step 14-iii** — GitHub/Microsoft multi-provider + SSO audit + login button polish.
4. **Step 11** — main-tier OIDC (now ECOPA — see below).

Recommend **reporting phase 2** for demo polish (low risk). **12b-α-iii** is the natural continuation for tenant isolation but is the heavy step.

## Locked 2026-04-25 (revised) — Ecopa = single-org by design; Division = primary scoping unit

User correction (2026-04-25 evening, second clarification):

> "Di Ecopa hanya 1 organisasi, namun yang banyak adalah divisi."

> *Superseded 2026-11-19:* Ecopa kini multi-organisasi; Akunta memetakan satu
> organisasi Ecopa ke satu tenant di shared database. Lihat "shared database
> multi-tenant" dan `docs/plans/ecopa-multi-org-workspaces.md`.

**Multi-organization roadmap dropped.** Ecopa serve **satu organisasi** per deployment. Multi-org clients = deploy Ecopa instance terpisah (bukan multi-tenant in single instance). Pengelompokan internal user pakai existing `divisions` table.

**Schema impact (revised migrations):**
- DELETED `2026_04_25_100000_create_organizations_table.php`
- DELETED `2026_04_25_100100_create_organization_memberships_table.php`
- DELETED `2026_04_25_100200_add_organization_id_to_existing_tables.php`
- KEPT `2026_04_25_100300_create_app_permissions_table.php` — but **drop `organization_id` column**, unique key now `(website_id, user_id)`
- KEPT `2026_04_25_100400_add_metadata_fields_to_websites_table.php` — `slug`, `metadata_url`, `roles_schema`, `metadata_synced_at`
- DELETED `App\Models\Organization`, `App\Models\OrganizationMembership`
- KEPT `App\Models\AppPermission` — without `organization_id`

**ID Token claims (revised):**
- DROPPED: `org_id`, `org_role`
- ADDED: `divisions` (array of `{id, name, color}`) — replaces multi-org scoping
- KEPT: `app_role`, `app_scopes` (REQUIRED for app access)
- KEPT (back-compat): `division` string `"id:name id:name ..."`

**UI revision (Ecopa Filament):**
- DELETED OrganizationResource + Pages
- KEPT AppPermissionResource — without organization field
- Existing DivisionResource (under "Manage" group) tetap satu-satunya scoping unit

**Integration impact:**
- Akunta `Entity` mirrors Ecopa `Division`, not Organization.
- `EcopaController::provisionUser` consume `divisions` claim, not `org_id`.

## Locked 2026-04-25 (refined) — Ecopa = "OS for organization" mental model

User clarification (2026-04-25 evening) refined the relationship:

- **Ecopa is OPTIONAL.** When connected to Akunta (`ECOPA_CLIENT_ID` set), Ecopa becomes the auth gateway + identity authority. When NOT set, Akunta runs standalone with own login form + Google socialite.
- **Mental model: Ecopa = OS untuk organisasi.** Akunta + payroll + cash-mgmt + future apps = modul/program ter-install di "desktop" itu. User login ke OS dulu, baru bisa pakai aplikasi. Permission untuk akses tiap aplikasi diatur per-user di OS.
- **Identity authority split (when Ecopa active):**
  - Ecopa owns: user identity (name, email, password, MFA), organization, division, app permissions (`(user × app)` matrix).
  - Akunta owns: app-specific role assignment (`(user × role × entity)`) + Akunta-specific data.
  - Akunta NEVER auto-creates user from SSO. User must pre-exist in Ecopa + be assigned to Akunta in Ecopa's permission matrix. Akunta `EcopaController.provisionUser` rejects unknown users with 403.
  - Akunta NEVER edits identity attrs (name/email/password/MFA). UI shows them read-only with link to Ecopa.
  - Akunta MAY edit role/entity assignment for known users.
- **`AUTH_SSO_AUTO_REGISTER`** removed from EcopaController flow. Was a holdover from Google socialite era; Ecopa is authoritative so auto-register is wrong.

**Implementation status:**

Akunta side (done):
- `RedirectGuestToEcopa` middleware: guest hits panel → bounce to `/auth/ecopa/redirect`.
- Filament login form disabled when `ECOPA_CLIENT_ID` set (conditional `->login()` via `->when()`).
- Google socialite plugin gated to standalone-only mode.
- User-menu logout points to `/auth/ecopa/logout` which kills local session + redirects to Ecopa `/custom-logout`.
- `EcopaController.provisionUser`: match by sub → fallback by email + auto-link → reject if unknown. No auto-create.

Ecopa side (existing, unchanged):
- OAuth2 authorization-code flow with RS256 JWT id-token + JWKS.
- App catalog (`Website` model) with `is_restricted` boolean.
- API: `/api/users`, `/api/user/{id}`, `/api/check-approval/{userId}`.

**Gap analysis: Ecopa needs more to fully serve "OS for org" role.** Documented in `ecopa/docs/ROADMAP.md`. Highlights:

- **§1 Multi-org** (P0) — Ecopa currently flat, single-org. Need `Organization` model + tenancy.
- **§2 App Permission Matrix** (P0) — replace boolean `is_restricted` with `(user × app × app_role)` table. SSO authorize must check matrix before issuing code.
- **§3 Webhooks** (P1) — user.disabled / app_permission.granted events for client apps.
- **§4 Single Logout** (P1) — back-channel logout to kill all client sessions when user disabled.
- **§5 App Metadata** (P1) — apps self-describe role list via `/.well-known/akunta-app.json`.
- **§7 UserInfo endpoint** (P1) — refresh user info without re-authorize redirect.
- **§9 MFA** (P1 production) — TOTP / WebAuthn at Main Tier, not per-app.
- **§10 Audit log** + **§4 Single Logout** + **§11 App Health** + **§12 Branding** — polish.

**Recommended execution batch:** Ship Ecopa §1 + §2 + §5 as coordinated milestone (multi-org + app perm matrix + app metadata self-description), then Akunta-side adapter follows. Anything earlier is partial.

## Locked 2026-04-25 — Main Tier identified as **Ecopa** (formerly app-management-portal)

The Main Tier role specified in spec is now filled by **Ecopa** — pre-existing Laravel 12 + Filament v4 portal app at `ecopa/` (renamed from `app-management-portal/`).

Existing Ecopa surface (no breaking changes):

- **SSO IdP** with OAuth2 authorization-code flow + RS256 JWT id-tokens. JWKS published.
  - `GET /oauth/authenticate?response_type=code&client_id=...&state=...&redirect_uri=...`
  - `POST /oauth/token` (form: code/client_id/client_secret/redirect_uri) → `{ id_token }`
  - `GET /oauth/jwks.json`
- **Server-to-server APIs** (Bearer "Company App" token):
  - `GET /api/users` · `GET /api/user/{id}` · `GET /api/check-approval/{userId}`
- **App catalog** via `Website` + `SSOIntegration` models in Ecopa admin panel.

ID token claims: `iss = "ecopa"`, `aud = client_uri`, `sub = ecopa_user_id`, plus `name`/`email`/`role`/`division`. Lifetime 10 min.

Decisions:

1. **No fork.** Akunta accounting/payroll/cash-mgmt act as Ecopa SSO clients. Ecopa stays as own deployment (`home.opensynergic.com`).
2. **New shared module `modules/ecopa-client/`** (composer path repo, namespace `Akunta\EcopaClient\`) provides:
   - `EcopaClient` service: `authorizeUrl()`, `verifyState()`, `exchangeCode()`, `verifyIdToken()`, `fetchJwks()`, `fetchUser()`, `listUsers()`, `checkApproval()`.
   - `EcopaAuthController` abstract base — consuming app subclasses + implements `provisionUser($claims)` to upsert local user.
   - Config `ecopa.php` reads `ECOPA_URL`, `ECOPA_CLIENT_ID/SECRET/REDIRECT_URI`, `ECOPA_API_TOKEN`.
   - Guzzle + firebase/php-jwt + JWK::parseKeySet for verify.
3. **Integration spec** frozen at `ecopa/docs/INTEGRATION.md` — versioned. Breaking change = bump iss to `ecopa-v2`.
4. **Internal name normalization in Ecopa:** `iss` claim now reads `config('sso.app_name', 'ecopa')` (env-overridable), `APP_NAME=Ecopa`. JWT consumers must verify exact `iss` match.
5. **Step 11 supersedes:** instead of building a fresh main-tier app inside `apps/`, integrate Akunta apps as Ecopa clients via `Akunta\EcopaClient\`. Drops scope of step 11 from "build OIDC provider" to "wire Filament socialite-style adapter for Ecopa + replace per-app Google with Ecopa as primary login".

Pending (deferred):

- Filament socialite-style adapter for Ecopa (similar to `dutchcodingcompany/filament-socialite` but pointing at Ecopa endpoints instead of Google).
- `users.ecopa_user_id` column + migration in `modules/rbac/`.
- Webhook receiver in client apps for Ecopa user-lifecycle events (disable/role-change). For now, client apps poll `/api/user/{id}` on each login.
- Apps-catalog integration on Ecopa side: list which Akunta apps a given user can access (already partially modeled via `Website` + `Division`).
- Replace per-app Google socialite once Ecopa SSO is the dominant path. Keep Google as fallback during transition.

## Locked 2026-04-30 — Jurnal Khusus: Resource per type (opsi B)

**Context:** UMKM Indonesia pakai SAK-ETAP — terbiasa dgn Jurnal Penjualan / Pembelian / Penerimaan Kas / Pengeluaran Kas terpisah dari Jurnal Umum. Akunta v0.6 spec §8 awalnya cuma punya General/Adjustment/Closing. Non-akuntan tidak fluent debit/kredit → butuh wizard preset.

**Two opsi dipertimbangkan:**

| | Opsi A — Single Resource + tab filter | Opsi B — Resource per type |
|---|---|---|
| Footprint | Light (1 Resource extend) | 4 Resource baru |
| Permission granularity | Per ability tab (kompleks) | Per Resource (Filament-native) |
| Navigation | 1 menu w/ tabs | 4 menu items, clear |
| Number sequence | Bercabang dlm 1 controller | Per Resource (clean) |
| Form wizard | Switch by type field | Per Resource (clean) |
| Risk | Permission bug, UX confusion | More boilerplate |

**Decision:** Opsi B — 4 Resource baru sharing single `Journal` model + `journal_entries` table (preserve double-entry single source of truth). Discriminator via `type` column.

**Why opsi B:**
1. Permission per role (sales clerk hanya akses `SalesJournalResource`) trivial via Filament policy
2. Number sequence per type (JS / JP / JKM / JKK) clean — counter per (entity, type, year-month)
3. Nav group "Operasional" jelas — user lihat menu langsung tahu jenis transaksi
4. Wizard form per type tidak campur — mengurangi konsumsi mental
5. Tabel scope `where('type', X)` cheap, indexed

**Why bukan tabel terpisah per jenis:** Memecah `journals` table = break double-entry guarantees yang sudah dibangun (DB-level balance constraint, immutable post-posting, period lock). Reporting cross-type (Trial Balance, Buku Besar) jadi UNION mahal. Single table + discriminator = idiomatik (STI / discriminator pattern).

**Type constants tambahan:**
- `Journal::TYPE_SALES = 'sales'`
- `Journal::TYPE_PURCHASE = 'purchase'`
- `Journal::TYPE_CASH_RECEIPT = 'cash_receipt'`
- `Journal::TYPE_CASH_DISBURSEMENT = 'cash_disbursement'`

**Migration footprint (12c-i):**
- `journals.partner_id` (FK → partners.id, nullable; wajib utk sales/purchase via app validation, bukan DB constraint)
- `journals.business_total` (numeric(20,2), nullable; gross sebelum tax — utk reporting)
- `journal_templates.applies_to_type` (varchar nullable; null = template type-agnostic)
- Extend `type` enum constraint utk 4 value baru

**Phasing locked:**
- 12c-i — Sales + Purchase (foundation AR/AP)
- 12c-ii — Cash Receipt + Cash Disbursement
- 12c-iii — Buku Pembantu Piutang/Hutang + Register PPN reports
- 12c-iv — Template per-type + recurring per-type

**Pending (12c-i):**
- Migration + model TYPE constants + partner relation
- 2 Action class (PostSalesJournalAction, PostPurchaseJournalAction)
- 2 Filament Resource w/ Stepper wizard
- `JournalNumberGenerator` service (atomic via row lock)
- Pest tests: balance enforced, period lock honored, tax auto-inject correct, partner mandatory

**Out of scope this lock:**
- Inventory tracking di Sales/Purchase (deferred ke v2 Inventory app)
- Multi-currency Sales/Purchase (deferred — v1 IDR only per spec §8)
- Approval workflow per jurnal khusus (deferred — pakai existing draft → posted flow)

**References:** spec §8.6, architecture §4.4.

## Locked 2026-08-18 — independent Intern/Fiskal books and fiscal corrections

Akunta supports an entity-level `bookkeeping_mode` with `independent_books` as the dual-book option. In this mode, Intern and Fiskal are complete, independent ledgers. Normal input targets exactly one book; the explicit `Intern & Fiskal` input option atomically creates two draft journals with the same transaction code and an `input_group_id` link, while retaining separate numbers, entries, posting state, and balances. Account availability (`intern`, `fiskal`, `both`) controls selectable accounts only and never synchronizes balances. A selected attachment has a distinct attachment record on each journal, and both records may reference the same stored file. Existing attachments are mapped to the newly created partner when a single-book journal is first converted to combined input; later attachment changes remain independent.

Accounts available to the Fiscal book (`fiskal` or `both`) require persisted legal-basis metadata. The SPA and tenant-scoped account API both enforce this requirement; Intern-only accounts do not require it.

Fiscal corrections are stored separately in `fiscal_adjustments`. A correction may reference one posted Fiscal journal, but never an Intern journal. It records an income-statement account, positive/negative direction, amount, justification, optional legal basis, evidence, creator, and approval metadata. Draft corrections do not affect reports. Approved corrections affect only the Fiscal reconciliation and do not post debit/credit entries or modify either ledger. Approved corrections and their evidence are immutable; later changes require a new correction.

### Amendment 2026-08-21 — current-tax provision is a separate Intern journal

The financial-statement effect of current income tax is a separate accounting event. A confirmed calculation is stored in `tax_provisions` together with its reconciliation snapshot and creates one balanced `internal` adjustment journal in `draft` status: debit current-income-tax expense, credit prepaid tax for credits applied, and credit current-income-tax payable for the remainder. The journal affects the Intern ledger only after normal posting; it never rewrites the Fiscal ledger or the originating corrections. A draft/rejected journal may be recalculated in place, while a submitted/posted journal must be reversed before a replacement calculation is created. This provision is an accounting estimate and workflow artifact, not a filed tax return.

The SPA presents the calculation as read-only text and renders each required journal as a separate recommendation row. “Tambahkan jurnal” opens the standard journal form with the Intern book, adjustment type, accounts, description, date, and amount prefilled; opening the form does not persist a journal. This keeps review and final submission inside the normal journal workflow and allows future tax calculations that require more than one journal to expose separate recommendation rows.

Every entity receives four idempotently provisioned system accounts identified by an entity-scoped `system_key`: prepaid tax (`both`), current-tax payable provision (`intern`), definitive current-tax payable (`both`), and current-income-tax expense (`intern`). Provisioning runs at entity creation, after COA templates, and in the database/fake-data seed paths. Their structural fields are protected and the accounts cannot be deleted through COA or fake-data cleanup; descriptions and legal-basis metadata remain editable. The provision payable and expense stay Intern because they represent an accounting estimate, while prepaid tax and a definitive tax payable may be presented in both independent ledgers.

Deferred tax is not inferred from positive/negative fiscal corrections. Its recognition requires carrying amounts, tax bases, reversal expectations, and applicable rates for the underlying assets and liabilities. Until those inputs have a dedicated model and review workflow, deferred tax is recorded through a separately reviewed journal and the tax-provision API reports it as not calculated.

Inspector access is enforced server-side: inspector cannot access the management dashboard, is redirected to the Fiscal journal list, journal lists are forced to Fiscal, Intern journal detail and Intern report requests return 403, and correction/evidence access requires the fiscal read permission. UI menu filtering is supplementary and not the security boundary. The dashboard Intern/Fiscal toggle is for authorized management/tax users; its tax amount is explicitly a simulation and must not be presented as a filed SPT liability.

## Locked 2026-10-27 — explicit batch account replacement

The account-deletion remediation list supports an explicitly requested batch
action. Users select up to 100 journal IDs and one replacement account, review
the journal/entry counts in a popup, and confirm a fingerprint-bound snapshot.
Both the existing journal editor and the batch action use the same journal edit,
balance, and account availability checks. The batch additionally requires every
original period to remain open and locks the selected records for execution.
Only account IDs on matching entries change; amounts, metadata, workflow status,
attachments, and unselected book counterparts remain intact. All selected edits
and per-journal/batch audits commit in one transaction or are rolled back
together. This explicit action does not authorize background replacement or
unrequested synchronization of the independent books.

### Amendment 2026-10-28 — period locks and soft-deleted accounts

The period list separates open (Periode Aktif), inactive (Periode Non Aktif),
and closed (Ditutup). Existing `closing` records remain locked and appear with
inactive periods. Deactivation is reversible with unfinished journals; closing
requires completion of draft, submitted, and rejected journals. A later new
period starts inactive. Activation of one period leaves other open periods intact.

Both single and batch edits require the journal's original period to be open.
Changing the date to another open period cannot bypass this lock. Admins use the
existing period detail UI to explicitly reactivate with a mandatory reason and
confirmation; the `period.reopen` permission remains admin-only by default and
can be granted through Role Management. New `period.deactivate` defaults to
Supervisor only; Operator/Inspector and existing custom allowlists do not gain it.
Transitions are authorized and audited transactionally with before/after hooks.
Attachments and workflow mutations also respect the original-period lock.

Deleting a non-system account means soft deletion. Correction on 2026-10-28:
the first delete attempt for a used account must return its unique journal count
and the existing related-list navigation. Active-period references must be
replaced first, singly or through the existing selected-journal batch action.
The related list has active/inactive period tabs; inactive includes closing and
closed periods. Reversed or trashed journals in an active period still block
deletion. Only references verified to belong to inactive/closing/closed periods
may remain after explicit `confirm_inactive_usage` confirmation. Eligibility is
rechecked transactionally, so reopening a period invalidates that exception.
Unknown or cross-entity period references never qualify. Existing journal entries and report values in each independent book
are preserved. Historical relations and report queries explicitly include deleted
accounts; input and replacement selectors, API writes, template execution, and
posting reject deleted accounts. Account codes remain reserved. System accounts
and parents with undeleted children remain protected. `account.delete` authorizes
this existing delete action; no parallel permission or journal editor is added.
The delete audit and soft deletion commit atomically. Native demo restore may
physically remove only verified marked accounts without unmarked dependencies;
manual or unverifiable accounts, including soft-deleted ones, remain preserved.

Targeted batch replacement validates the replacement account for active/postable
status and book availability. Untouched lines preserve their historical account
references, even if those accounts have since been archived or made unavailable
for input; all references must still exist in the same entity. Revalidating every
unchanged historical line as new input incorrectly blocked the batch preview.
This exception does not permit archived accounts as replacement targets or new
input, and does not bypass journal permissions, original-period locks, balance,
atomicity, audit, or the independence of the unselected ledger/journals.

Cross-page batch selection keeps the normal journal list paginated at 50 rows.
The existing list endpoint accepts `for_account_replacement=1` only with
`journal.read`, `journal.update`, and `account.read`, and returns compact eligible
references plus selected/skipped counts under the same source/filter scope.
The UI offers select all and clear selection, resets selection on scope changes,
and ignores late responses. Closed/inactive periods and uneditable statuses are
excluded on the server. The former 100-journal batch limit is removed; all exact
selected IDs still pass the existing atomic preview/apply validation and audit.
There is no live filter expansion during save. The review dialog renders only
20 reference examples to keep the interface light for large selections.

## Locked 2026-08-18 — Technology & IT COA and safe demo data

The Technology & IT COA classifies ordinary economic accounts—cash, receivables, payables, operating revenue, COGS, substantiated expenses, prepaid tax, and definitive current-tax payable—as `both`. Management-only accruals, reserves, internal allocations, commercial-only depreciation/amortisation, current-income-tax expense, and current-tax payable provision are `intern`. Fiscal depreciation remains `fiskal`; fiscal corrections are presented from `fiscal_adjustments` and do not require ledger presentation accounts. Fake-data import never reclassifies an existing user-created account.

Generic financial demo import is no longer exposed for normal entities. Their Settings flow is limited to the Technology & IT COA and demo users required for impersonation. Every model created by either remaining importer has an explicit `fake_data_records` marker. Clear Fake Data may follow only those markers within the same entity and must stop at dependencies that could contain manual data; a cross-entity or unverifiable marker never authorizes deletion.

## Locked 2026-08-18 — Account descriptions are persisted domain metadata

Account descriptions are stored on `accounts`, exposed by the tenant-scoped API, editable in the COA form, searchable, and available as tooltips in list/tree/T-view. A curated template description contains three practical elements: definition, when to use the account, and a representative economic event. It is not generated at runtime from an account name.

Technology & IT template accounts all carry explicit curated descriptions. Fake-data re-import may backfill those descriptions only when the account itself is proven fake by an entity-scoped marker. It never overwrites a manual account that merely has the same code.

## Locked 2026-08-18 — Fake accounts become permanent through real use

The account API exposes entity-scoped fake provenance for UI indicators. A grey dot means the account is still owned by the removable demo dataset. Creating or changing a non-fake journal entry to use that account removes the account marker and all ancestor-account markers in the same database transaction. Entries generated by the fake-data importer are explicitly excluded and do not promote their accounts.

Technology COA import resolves duplicates conservatively. Exact or normalized codes take priority; name matching requires compatible account type, normal balance, postable status, and book availability, followed by exact normalized or very-high-similarity names. A compatible manual account can satisfy a canonical demo role without being renamed, overwritten, or marked fake. The Technology & IT template also covers implementation/integration, support and maintenance, cybersecurity/audit, IT training, direct customer support, third-party service licenses, product research, and internal security/compliance.

## Locked 2026-08-18 — Account SOP backfill and availability review

Every persisted account must carry a curated operator-facing SOP description with a definition, usage boundary, and economic-event example. `accounting:backfill-account-sop` is the repeatable audit mechanism. It defaults to dry-run, preserves non-empty manual descriptions, and applies no changes if any account name in scope is unresolved.

For `independent_books`, ordinary transaction accounts, prepaid tax, and definitive current-tax payable are `both`; management estimates/allocations, commercial depreciation/amortisation, current corporate-income-tax expense, and the current-tax payable provision remain `intern`. Fiscal depreciation remains `fiskal`, while fiscal-correction presentation comes from `fiscal_adjustments` rather than ledger accounts. An `internal_only` entity remains entirely `intern`. This classification controls selection in independent books and does not synchronize journal balances.

A matching account code is not sufficient proof of semantic equivalence during Technology COA import. Code, account nature, and a strongly equivalent name must agree. When a legacy code is occupied by a different economic account, the importer preserves it and creates the Technology account under a deterministic `.01`-style alternate code instead of posting demo journals to the wrong account.

## Locked 2026-08-21 — native PT. Fake Data entity

Application seeding creates exactly one `PT. Fake Data` workspace in the
configured super-admin tenant. The entity carries an explicit `is_fake_data` database flag
and an idempotently provisioned, entity-scoped dataset. It is not populated by
an operator pressing Import All. Its records use the same models, APIs, tenant
filters, reporting services, and dashboard queries as normal accounting data.
Dashboard requests carry the selected entity and active period explicitly. The
backend rejects cross-entity period IDs, period-flow metrics use only journals
from that entity-period pair, and balance metrics are calculated as of the
selected period end date. Static financial figures are not permitted.

The native dataset covers all user-facing Accounting domains: complete
Technology & IT COA with independent Intern/Fiskal availability, one open
annual period (`Demo 2026`), posted journals plus draft/submitted/rejected/
reversed workflow samples, source references, journal templates and recurring
journals, fiscal corrections with evidence, tax and organizational dimensions,
auto-mapping raw data and a saved rule, webhooks and delivery history, and demo
users with explicit per-entity assignments. Every generated record has either
the entity-level marker or a `fake_data_records` provenance marker.

Entity switches discard the previous entity's active-period selection. The
native demo therefore resolves to its sole 2026 period even when the source
workspace was on 2028 or another year. Native recurring schedules are display
samples only: the background recurring command excludes `is_fake_data`
entities, while manual UI inspection of active/paused/ended examples remains
available.

Workspace availability is independent from the currently selected workspace.
An admin may disable `PT. Fake Data` in Settings without disabling other
entities; disabled entities remain manageable in Settings but are excluded from
the toolbar selector. At least one workspace per tenant must remain active.
Settings shows the latest audited activity (falling back to the workspace
metadata timestamp), rendered relatively for the first year with an absolute
timestamp tooltip. A normal inactive workspace moves to Archive only after an
admin types its exact name in the confirmation modal; the backend repeats both
checks, scopes the target to the selected tenant, and records
`workspace.archive`. Restore clears the archive timestamp but deliberately
keeps the workspace inactive. After one year, the scheduler only dispatches a
unique queue job; the queue worker rechecks retention and archive state before
permanent deletion and records `workspace.purge`. The native `PT. Fake Data`
workspace can be deactivated but never archived or deleted.
Workspace settings are entity-scoped. Backend values live on the target
entity's `workspace_settings` or entity columns, while browser caches use an
entity-ID namespace. Switching entities resets format state to defaults plus
the selected entity's values; it never merges missing keys from the previously
selected entity.
Journal and transaction number starts are stored per entity. The configured
start is a floor, not a counter reset: an existing higher numeric suffix always
wins and the generator returns that suffix plus one.
Native demo data cannot be imported over or cleared through the generic fake
data endpoints. Normal entities no longer receive Import All or any financial,
period, template, recurring-journal, or auto-mapping demo import; only COA and
impersonation-user provisioning remain.

The native dataset is a versioned product fixture. Version `2026.1.0` is shown
in the workspace selector and Settings together with its `Demo 2026` label.
Admins restore it through a dedicated preview-and-reset flow, not through the
generic importer cleanup. The preview reports marker counts, stale provenance,
and unmarked records that will survive, and produces a fingerprint token. Reset
requires both that token and the exact confirmation phrase; a changed snapshot
returns a conflict. Deletion follows only verified `fake_data_records` markers
for the same entity, executes with dependency-aware ordering in one transaction,
re-provisions the target version, deletes obsolete attachment objects only after
commit, and records `fake_data.dataset_reset` in the audit log. Manual records
and cross-entity or unverifiable markers are never deletion authority.

Native periods are immutable at the API boundary: create, update, close, reopen,
and delete are rejected even if the UI is bypassed. Native `posted` and
`reversed` journals and their attachments are also immutable. The SPA mirrors
these constraints with lock notices and hidden mutation actions. Draft workflow
examples remain interactive for permission-appropriate simulations, while the
baseline is recovered only through the audited dataset reset.

### Amendment 2026-10-27 — native demo is an editable practice sandbox

The product owner explicitly replaces the native period/journal immutability
policy above. PT. Fake Data exists for training and bug reproduction. Its
periods, journals, and journal attachments now follow ordinary permissions,
workflow statuses, open-period checks, and balancing rules. There is no extra
write denial based on is_fake_data. Supervisor/admin may edit posted examples
with journal.update; Operator and Inspector restrictions remain unchanged.
Reversed journals remain read-only under the ordinary journal workflow.

The existing Settings restore workflow remains the recovery mechanism. It
rebuilds verified marked fixtures, including edited/deleted/Trashed examples,
while preserving manual data and unverifiable/cross-entity records. No tenant-wide
deletion or implicit promotion of manual records into reset ownership is allowed.
The original baseline remains Demo 2026; additional manual periods are preserved.
Background recurring execution continues to skip demo entities.

## Locked 2026-08-28 — Ecopa registration and local Accounting roles

Akunta stores installation-wide integration state in
`ecopa_config_integration`. Before login, a fresh installation shows a wizard
that asks only for Ecopa URL and Registration Token. The browser submits both
to the Akunta backend; only the backend calls Ecopa. Akunta derives canonical
slug `accounting`, APP_URL, callback URI, and `{APP_URL}/webhooks/ecopa`.

A 200/202 registration response leaves the installation pending. Approval is
not confirmed manually: Ecopa sends `app.registration.approved` to the standard
webhook, signed with the one-time Registration Token as bootstrap trust. The
callback contains generated client ID, client secret, and the registered
redirect URI. Akunta keeps the permanent webhook secret generated before
submission, verifies request ID/slug/redirect URI, encrypts credentials, and
only then writes `integration_status=on`. The encrypted bootstrap secret is retained to
authenticate idempotent callback retries. Existing env-based credentials remain
a compatibility fallback, not the new-install workflow.

After activation the registration wizard disappears and SSO begins. The first
Ecopa admin is redirected to Akunta onboarding and creates the initial entity,
selects bookkeeping mode and COA, creates a period, and finishes setup.
Onboarding completion is installation-wide and irreversible in ordinary
operation: subsequent admins or users are redirected to the dashboard, not the
wizard. The initial entity retains its own bookkeeping configuration; later
entities are configured through ordinary workspace/settings workflows.

Ecopa owns identity, enabled/disabled state, and the coarse per-app level
`admin` or `user`. Akunta owns fine-grained Accounting roles per entity. An
Ecopa app admin can assign a local Accounting role in Settings; the mutation is
audited and invalidates the affected user's sessions and tokens. An Ecopa
`user` with no local role intentionally has no Accounting action permissions.

The trusted, signed `/webhooks/ecopa` receiver handles `app.admin_bootstrap`,
`app.access.granted`, `app.access.restored`, and `app.access.revoked`, plus the
user lifecycle and legacy assignment aliases. Event IDs are durably idempotent.
`user.assigned` provisions a local shadow identity and an app-wide or
entity-scoped assignment with no local role. This narrowly supersedes the older
blanket statement that Akunta never creates users. Interactive SSO still cannot
create an unknown non-admin user. Revocation/deletion sets `disabled_at` where appropriate,
revokes assignments/sessions/tokens, and never deletes the user or historical
accounting/audit records attributed to that user.

Each delivery attempt is recorded separately in `ecopa_webhook_logs`. This is
an operational delivery history, not the idempotency boundary: accepted event
IDs remain unique in `ecopa_webhook_receipts`, while retries, duplicates,
rejected payloads, invalid signatures, and server failures each produce their
own log row. This separation lets operators diagnose Ecopa delivery behavior
without risking duplicate business mutations.

Webhook logs intentionally exclude raw payloads, signature headers, and every
registration/SSO/webhook secret. Only bounded event metadata, a limited subject
reference, outcome/result code, HTTP status, signature verdict, retryability,
timing, and a bounded message are retained for 12 months. Read access is
limited to Admin Aplikasi through Settings > Integration and the authenticated
SPA API; scheduled pruning covers both ordinary webhook deliveries and Ecopa
inbound webhook logs.

## Locked 2026-09-17 — multiple open periods for admin activation

Admin dan Super Admin boleh mengaktifkan lebih dari satu periode yang tidak
saling tumpang tindih pada satu entitas. Endpoint aktivasi (`reopen`) hanya
membuka periode target dan tidak lagi menutup periode terbuka lain. Periode
aktif untuk dashboard dan input jurnal tetap dipilih per sesi/browser melalui
`ActivePeriod`; status `open` adalah syarat periode dapat dipilih, bukan tanda
bahwa entitas hanya memiliki satu periode aktif. Accountant dan role lain tetap
tidak boleh melakukan reaktivasi kecuali diberi otorisasi produk tersendiri.


## Locked 2026-10-27 — workspace role and permission management

Accounting permission configuration is scoped to the active entity. Admins edit
complete role allowlists in workspace settings instead of changing
global preset role pivots. Missing overrides use the documented defaults; an empty
allowlist grants nothing from that role. Multiple assignments combine grants.

The catalogue separates account renaming, structural editing, activation, and
deletion, and enumerates journal/template, attachment, period, recurring,
auto-mapping, reporting, fiscal, and delegable settings actions. Backend route
checks and Gate use effective entity permissions; account updates authorize
actual changed fields. UI controls use the per-entity auth bootstrap.

Configuration saves use row locking, a revision check, and a transactional audit.
Permission management and protected admin operations cannot be granted through
this catalogue. Impersonation cannot configure permissions. Existing posting,
period, system-account, native-demo, and independent-book invariants remain
mandatory after a grant. Inspector dashboard requests are rejected even when
other roles provide a dashboard grant; the regression expectation now follows
the already-locked Inspector boundary. See docs/permission-management.md.

### Amendment 2026-11-04 — Auto Mapping source entity routing

Auto Mapping accepts either the legacy Akunta `entity_id` or a stable
`source_entity_id` from the sending app, never both. A unique app ID and source
entity ID pair resolves to one Akunta entity before raw data is saved. The app
identity comes from the Bearer token; the sender does not need to store Akunta
entity IDs. Missing mappings fail closed. Both paths check the token user's
effective create and post permissions on the target entity before ingest.
The external identifier and idempotency key remain on raw data; source-entity
ingest scopes deduplication by app and source entity. Mapping management uses
the existing Auto Mapping page with separate `automapping.entity_link.manage`
permission, workspace scoping, and transactional audit. Deleting a mapping
does not move or delete historical raw data or journals.

### Amendment — named roles and user groups

A role itself is a named access group containing many users, as explicitly
selected by the product owner. Role Management provides searchable roles and
permission/member details. Supervisor, Operator, and Inspector Fiskal are the
three built-in profiles; admins may create workspace-specific roles from an
empty permission set or a one-time copy of a managed role's saved permissions.
Role definitions and initial permissions are entity-scoped workspace settings
referencing a tenant-custom RBAC Role. They do not alter global preset pivots.
Copied Inspector profiles retain immutable fiscal-only, read-only restrictions.
Bulk assignment replaces selected entity-local assignments atomically while
preserving the existing protected-admin and session/token revocation rules.
Custom roles with unrevoked assignments cannot be removed; their shared Role
rows remain for historical assignment references after removal from the registry.

## Locked 2026-11-19 — shared database multi-tenant (pooled); tenant = organisasi Ecopa

**Status:** dikunci atas persetujuan pemilik produk (2026-11-19). Implementasi
belum dikerjakan; lihat urutan di bawah. Keputusan ini **menggantikan**
database-per-tenant di `docs/spec.md` §11, `docs/architecture.md` §4.3/§5.4/§6,
baris Q2 pada "architecture defaults accepted", dan rencana 12b-α-iii (swap
koneksi per tenant). Bersama `docs/plans/ecopa-multi-org-workspaces.md`,
keputusan ini juga menggantikan "Multi-organization roadmap dropped"
(2026-04-25): Ecopa kini multi-organisasi dan Akunta mengikutinya.

### Konteks

- Target pasar adalah ribuan UKM dengan nilai langganan kecil dan data per
  tenant kecil–menengah. Database per tenant membuat provisioning, migration
  (N kali, risiko skema berbeda antar-tenant), backup, monitoring, dan pooling
  koneksi PostgreSQL makin berat seiring jumlah tenant, tanpa manfaat yang
  sebanding untuk segmen ini. UU PDP dan audit mensyaratkan kontrol akses,
  enkripsi, audit trail, serta export/penghapusan per pelanggan, bukan
  pemisahan database fisik.
- Audit kode 2026-11-19:
  - Seluruh data tenant sudah berada di satu database PostgreSQL (koneksi
    default `ecosystem_control`). `config/tenancy.php` mengecualikan
    `/api/v1/spa/*`, `/dashboard`, `/admin-accounting/*`, serta API jurnal,
    auto-mapping, akun, dan webhook dari `TenantResolver`, sehingga swap
    koneksi `tenant_<ulid>` tidak pernah aktif di jalur yang dipakai user.
  - `ProvisionTenantAction` masih membuat database fisik `tenant_<ulid>` lewat
    `TenantProvisioner`, tetapi database itu tidak dipakai saat runtime.
  - Pemisahan data memakai `entity_id`. Di skema Accounting/RBAC hanya
    `entities` dan `roles` yang memiliki `tenant_id`; `journal_entries` terikat
    lewat `journal_id`, sedangkan `user_app_assignments`, `api_tokens`, dan
    `audit_log` tidak menyimpan tenant.
  - `ResolvesTenant` menerima entity dari header `X-Tenant-Slug` (berisi ID
    entity) dan memperlakukan assignment `entity_id = NULL` sebagai akses ke
    entity mana pun tanpa memeriksa tenant assignment tersebut.
    `EcopaWebhookController` dan `EcopaReconcile` memakai fallback
    `Tenant::query()->first()`. Dengan lebih dari satu tenant, keduanya membuka
    akses lintas tenant.

### Keputusan

1. **Default: satu database bersama per aplikasi (pooled).** Semua tenant
   Accounting berada di satu database PostgreSQL Accounting. Tenant baru tidak
   lagi mendapat database fisik sendiri. Pemisahan database **per aplikasi**
   tetap: Accounting, Payroll, Cash-mgmt, POSO, dan Ecopa masing-masing
   memiliki database sendiri dan berkomunikasi hanya lewat API
   (`modules/api-client`). Schema-per-tenant tidak dipakai.
2. **Tenant = organisasi Ecopa (1:1).** `tenants.ecopa_organization_id` unik.
   Setiap entity/workspace milik tepat satu tenant; satu tenant boleh memiliki
   banyak entity. Mode standalone (tanpa Ecopa) memakai satu tenant default.
   `users` tetap identitas global; keanggotaan dan role terhadap tenant/entity
   dinyatakan lewat `user_app_assignments` yang terikat tenant.
3. **Isolasi berlapis. Semua lapis wajib:**
   1. **`tenant_id NOT NULL` di setiap tabel milik tenant**, termasuk tabel anak
      (`journal_entries`), assignment, role kustom, token API, audit, lampiran,
      auto-mapping, marker fake data, dan pengaturan workspace. `entity_id`
      tetap menjadi scope workspace di dalam tenant. Tabel global yang sah tanpa
      `tenant_id` hanya `users`, `apps`, `permissions`, role preset
      (`tenant_id` null), tabel infrastruktur (cache, jobs, sessions), dan
      konfigurasi tingkat instalasi. Setiap tabel baru wajib dinyatakan sebagai
      milik tenant atau global.
   2. **Integritas di database.** `entities` mendapat unique `(tenant_id, id)`.
      Foreign key ke entity atau record induk memakai pasangan, misalnya
      `(tenant_id, entity_id)` dan `(tenant_id, journal_id)`, sehingga baris
      tidak dapat menunjuk record tenant lain. Index utama diawali `tenant_id`
      atau `entity_id`.
   3. **Konteks tenant di aplikasi.** Setiap request dan job memiliki satu
      `TenantContext` yang ditentukan dari identitas terautentikasi
      (organisasi pada sesi Ecopa, token API, atau tenant milik entity yang
      di-assign ke user), bukan dari header klien saja. Header entity dari
      klien hanya memilih entity di dalam tenant tersebut dan ditolak bila
      berbeda tenant. Assignment tenant-wide (`entity_id` null) hanya berlaku
      untuk entity pada tenant assignment itu. Model milik tenant memakai satu
      trait/global scope bersama yang mengisi dan memfilter `tenant_id`.
      Perintah terjadwal yang memproses banyak tenant mengiterasi tenant dan
      menetapkan konteks per tenant. Tidak ada fallback ke "tenant pertama".
   4. **PostgreSQL Row-Level Security sebagai pengaman terakhir.** Tabel milik
      tenant memakai `ENABLE` + `FORCE ROW LEVEL SECURITY` dengan policy
      `tenant_id = current_setting('app.tenant_id', true)`; konteks kosong
      berarti tidak ada baris (fail-closed). Traffic aplikasi memakai role
      database non-owner tanpa `BYPASSRLS`; migration dan maintenance memakai
      role owner terpisah. Konteks diset per transaksi (`set_config(..., true)`)
      atau di awal request/job dan selalu di-reset di akhir, agar aman untuk
      koneksi persisten, worker queue, dan PgBouncer mode transaksi.
   5. **Sumber daya di luar database** diberi namespace tenant: key cache, path
      penyimpanan lampiran, payload job, webhook, idempotency key, dan log.
4. **Database khusus (silo) hanya opsi, bukan default.** Dipakai untuk tenant
   enterprise yang mewajibkan isolasi fisik secara kontrak, atau tenant besar
   yang mengganggu tenant lain. Routing ditentukan kolom koneksi pada `tenants`
   (default pooled); skema dan migration identik; `tenant_id` tetap disimpan
   sehingga perpindahan pooled↔silo berupa salin/hapus berdasarkan `tenant_id`.
   `TenantProvisioner` dipertahankan untuk jalur ini tetapi tidak dijalankan
   pada provisioning default. Jalur silo tidak dibangun sebelum ada kebutuhan
   kontraktual.
5. **Backup, export, dan penghapusan.** Disaster recovery memakai backup
   seluruh database dengan point-in-time recovery. Export/restore per tenant
   dilakukan secara logis berdasarkan `tenant_id`, termasuk untuk permintaan
   data pelanggan. Penghapusan tenant adalah operasi admin terpisah yang
   diaudit, bukan bagian dari `Clear Fake Data`; aturan provenance fake data
   tetap berlaku.
6. **Skala.** Bila tabel jurnal membesar: partisi hash berdasarkan `tenant_id`,
   read replica untuk laporan, lalu pindahkan tenant terbesar ke silo.

### Yang tidak berubah

- Invariant Intern/Fiskal, status/periode jurnal, balance, Inspector
  fiskal-only, dan permission efektif per entity tetap berlaku di dalam tenant.
- Tidak ada kode permission baru. Admin SSO hanya admin pada tenant
  organisasinya; UI tidak menyediakan akses lintas tenant. Akses dukungan
  lintas tenant, bila kelak dibutuhkan, memerlukan keputusan terpisah dan
  audit, dan tidak boleh memakai bypass RLS dari jalur request.
- Payroll, Cash-mgmt, dan POSO mengikuti model yang sama di database
  masing-masing; pelaksanaannya dilacak terpisah.

### Urutan implementasi

Dikerjakan bersama `docs/plans/ecopa-multi-org-workspaces.md`. Migrasi data
mengikuti aturan aman di rencana tersebut: aditif, idempotent, backup terlebih
dahulu, dan jumlah record sebelum = sesudah.

1. Backup. Migration aditif `tenants.ecopa_organization_id` (+ slug) dan
   `tenant_id` nullable pada tabel milik tenant; backfill dari
   `entities.tenant_id` atau record induk; laporan jumlah; baru kemudian
   `NOT NULL` dan composite foreign key.
2. `TenantContext` dan global scope. Perbaiki `ResolvesTenant`, assignment
   tenant-wide, scope admin SSO, webhook, dan reconcile; hapus fallback tenant
   pertama. `TenantResolver` berhenti swap koneksi untuk tenant pooled dan
   pengecualian dev di `config/tenancy.php` diganti resolusi konteks.
   `ProvisionTenantAction` berhenti membuat database fisik secara default.
3. Test isolasi dua tenant: UI, API SPA, manipulasi header, token API, webhook,
   queue/recurring, lampiran, dan cache.
4. Aktifkan RLS bertahap (test → staging → production) dengan role database
   aplikasi non-owner.
5. Setelah semua hijau, Platform Owner Ecopa menyalakan **multi-organization
   ready** untuk Akunta. Sebelum itu, production tidak boleh menerima tenant
   atau organisasi kedua.
6. Jalur silo hanya saat ada kontrak yang memerlukannya.

### Amendment 2026-11-19 — penautan data lama ke organisasi default Ecopa (alur 1)

Tenant yang ada sebelum Ecopa multi-organisasi milik organisasi default Ecopa.
`tenants.ecopa_organization_id` (unik, + slug dan waktu tautan) diisi hanya dari
sumber tepercaya: login SSO bertanda tangan dengan `platform_admin = true`
(rumah Platform Owner selalu organisasi default) atau perintah operator
`ecopa:link-organization`. Tidak ada tebakan dari email, nama, atau "tenant
pertama". Penautan hanya menambah metadata dan mengisi
`user_app_assignments.tenant_id`; jumlah tenant, entity, user, role,
assignment, dan jurnal diperiksa sama sebelum dan sesudah, lalu dicatat di audit
(`tenant.ecopa_organization_linked`). Bila ada lebih dari satu tenant lama,
penautan otomatis tidak dilakukan; operator memilih dengan `--tenant`.

Sampai scoping per organisasi (langkah 2 dan seterusnya) selesai, hanya satu
organisasi yang boleh tertaut: penautan organisasi kedua ditolak, dan setelah
tertaut login dari organisasi lain ditolak 403. Login tanpa klaim `organization`
dan instalasi yang belum tertaut berperilaku seperti sebelumnya. Wizard
onboarding instalasi menautkan tenant barunya ke organisasi installer bila
belum ada tenant tertaut. Assignment baru mewarisi `tenant_id` dari entity,
role tenant, atau satu-satunya tenant; aturan transisi ini diganti
`TenantContext` pada langkah 2.

Admin Ecopa (`app_role = admin`) tanpa assignment lokal sudah memperoleh semua
workspace melalui `User::getTenants()` dan `AccountingPermissions`; resolusi
workspace SPA (`ResolvesTenant`) kini mengikuti aturan yang sama, sehingga
Platform Owner dapat memakai data workspace lama. Batas organisasinya dijaga
oleh penolakan login organisasi lain di atas sampai scoping per organisasi
selesai.

## Locked 2026-11-19 — Platform Owner, Organization Owner, dan Member di Akunta

**Status:** dikunci atas jawaban pemilik produk (2026-11-19). Implementasi
mengikuti `docs/plans/ecopa-multi-org-workspaces.md`.

Penamaan (diubah pemilik 2026-11-19): **Platform Owner (PO)**, dahulu Platform Admin, dan
**Organization Owner (OO)**, dahulu Organization Admin. Hanya label yang berubah; klaim dan field
Ecopa tetap `platform_admin`, `app_role`, dan `ecopa_role`.

Akunta mengenal tiga lapis akses dari Ecopa. Lapis ini berada **di atas**
role lokal Accounting per entity (Supervisor, Operator, Inspector Fiskal,
role kustom), bukan penggantinya.

| Lapis | Sumber | Wewenang di Akunta |
|---|---|---|
| Platform Owner (PO) | klaim `platform_admin = true` di token bertanda tangan | Pengaturan instalasi + admin di organisasi default |
| Organization Owner (OO) | `app_role = admin` dan `platform_admin` bukan true | Admin semua workspace dalam tenant organisasinya saja |
| Member | App Access dari OO | Hanya izin dari role lokal yang diberikan OO |

Keputusan:

1. **PO tidak melihat data bisnis organisasi lain.** PO adalah anggota dan
   admin organisasi default (Ecopa ADR-014), jadi ia memakai data lama di
   tenant default. Jurnal, laporan, user, dan role organisasi lain tertutup
   sepenuhnya, sesuai keputusan shared database. Akses support lintas tenant
   tetap memerlukan keputusan terpisah.
2. **Log untuk PO = metadata dan agregat per organisasi**: login terakhir,
   jumlah user aktif, jumlah jurnal/periode, error, status webhook dan antrean.
   Tanpa isi transaksi, tanpa melonggarkan scope `audit_log`. Dibaca lewat
   jalur platform yang eksplisit.
3. **Menu dan endpoint hanya untuk PO**: scheduler/cron, email keluar, queue
   dan worker, integrasi Ecopa (`ecopa_config_integration`, webhook logs,
   reconcile, registrasi), retensi log, purge workspace, backup, feature flag,
   dataset native `PT. Fake Data`, dan **branding** (satu branding untuk
   seluruh instalasi).
4. **Dikelola OO per organisasi**: workspace/entity, periode, Role Management
   dan assignment role lokal, **API token dan webhook outbound**, Auto Mapping,
   recurring, pengaturan workspace, serta **template COA kustom**. Template
   bawaan (Indonesian 4-digit, Technology & IT) tetap tersedia read-only untuk
   semua organisasi dan dapat disalin OO menjadi template organisasinya.
5. **Member tanpa role lokal** tidak mempunyai izin apa pun (keputusan
   2026-08-28 tetap) dan melihat pesan untuk menghubungi Organization Owner.
   Member tidak pernah melihat wizard.
6. **Dua wizard.** Wizard PO: registrasi integrasi dan setup tingkat
   instalasi. Wizard OO: membuat workspace organisasi (alur 2). PO juga OO di
   organisasi default, jadi PO dapat menjalankan keduanya. Menggantikan
   "onboarding oleh admin Ecopa pertama" pada keputusan 2026-08-28.
7. **Mode standalone**: super admin instalasi = PO; satu tenant default; admin
   tenant itu = OO. Pemisahan menu global tetap berlaku.
8. **Pencabutan status PO**: Ecopa menambahkan `platform_admin` ke payload
   `user.updated` (penambahan kompatibel pada
   `CHILD_APP_INTEGRATION_STANDARD.md`). Akunta memutus sesi dan token user
   saat nilainya berubah. Sampai kontrak itu ada, status PO hanya diperbarui
   saat login ulang.
   *Diimplementasikan 2026-11-26 (tahap 1 prompt agent):*
   - Nilai terakhir disimpan di kolom aditif `users.ecopa_platform_admin`
     (boolean nullable; NULL = belum pernah dilaporkan = bukan PO). Dipilih
     karena paling kecil: Akunta tidak punya tabel identitas Ecopa terpisah,
     dan `users.main_tier_user_id` sudah menjadi kunci identitas Ecopa.
   - Login SSO menyimpan nilai klaim yang sama dengan
     `session('ecopa.platform_admin')`. Setiap payload `user.*` yang membawa
     `platform_admin` boolean memperbarui nilai tersimpan; payload tanpa field
     tidak mengubah apa pun. Bila status efektif berubah, Akunta mengakhiri
     login lokal user itu (sesi database, token Sanctum, remember-me token)
     melalui `UserAccessRevoker::endLoginSessions`. Token API integrasi dan
     role/assignment bisnis tidak disentuh. NULL → false disimpan tanpa
     memutus sesi, karena sesi tanpa nilai tersimpan tidak pernah membawa hak PO.
   - Production memakai `SESSION_DRIVER=redis`, sehingga sesi tidak dapat
     dihapus per user dari tabel `sessions`. Middleware web
     `EndStalePlatformOwnerSession` membandingkan klaim di session dengan
     nilai tersimpan pada setiap request dan me-logout sesi yang tidak cocok
     (401 untuk SPA). Saat impersonation, pembandingnya adalah impersonator,
     pemilik klaim SSO. Sesi tanpa klaim (login lokal) tidak terpengaruh.
   - *Amendment 2026-12-24:* login SSO tidak lagi memakai remember-me. Cookie itu
     hidup lebih lama daripada sesi (`SESSION_LIFETIME`, dihitung sejak
     pemakaian terakhir) dan memulihkan user tanpa klaim Ecopa, sehingga tenant
     tidak dapat ditentukan (403). Dalam mode Ecopa, sesi user tertaut Ecopa
     tanpa `ecopa.app_role` diakhiri middleware yang sama (401), lalu SPA
     mengulang SSO. Login lokal dan mode standalone tidak terpengaruh.

Aturan penegakan:

- PO hanya dikenali dari klaim `platform_admin` bertanda tangan (disimpan di
  session saat login). Jangan membedakan PO dan OO dari `app_role`.
- PO **tidak** dipetakan ke preset `super_admin` atau role mana pun di tabel
  `roles`. Hak platform tidak masuk katalog Permission Management, tidak dapat
  diberikan ke role kustom, dan tidak terbawa saat impersonation.
- Endpoint platform ditolak 403 untuk non-PO walaupun menunya tersembunyi.
- Perubahan setting tingkat instalasi dicatat di audit tingkat platform
  terpisah, karena `audit_log` milik tenant mewajibkan `tenant_id`.
- *Diimplementasikan 2026-11-26 (tahap 2 prompt agent; inventaris disetujui
  pemilik dengan semua usulan default):*
  - Sumber status tunggal `App\Support\PlatformOwner`. Mode Ecopa: klaim
    session `ecopa.platform_admin` **dan** `users.ecopa_platform_admin` true.
    Mode standalone (integrasi belum `on`): super admin instalasi, yaitu
    assignment Accounting aktif yang berlaku untuk seluruh aplikasi dengan role
    preset `super_admin` (P1).
  - Middleware `platform.owner` (403 untuk non-PO) pada: `scheduler/status`,
    `ecopa-integration`, `ecopa-integration/webhook-logs`, semua
    `fake-data/*` (A3: impor/hapus data latihan ikut PO),
    `installation-onboarding/entity`, dan `workspaces/{id}/permanent`.
    Redirect SSO ke `/onboarding` hanya untuk PO.
  - A1: `settings.cron.manage` dan `settings.fake_data.manage` dihapus dari
    katalog dan registry permission; baris lama di tabel `permissions` dan
    override tersimpan dibiarkan, tetapi diabaikan.
  - A2: registrasi Ecopa tanpa login hanya selama integrasi belum
    dikonfigurasi; setelah itu wajib PO. Registrasi `pending` hanya dapat
    dibatalkan oleh sesi browser yang memulainya atau oleh PO.
  - A4: logo workspace tetap milik OO sampai keputusan branding di tahap 6.
  - A5: tabel global aditif `platform_audit_log` (tanpa `tenant_id`, append-only,
    nilai berkunci rahasia disamarkan) mencatat `ecopa.registration_requested`,
    `ecopa.registration_cancelled`, `installation.entity_created`, dan
    `workspace.purge_requested`. Tabel ini global, bukan milik tenant.
- *Diimplementasikan 2026-11-26 (tahap 3 prompt agent; metrik dan tiga default
  disetujui pemilik):* ringkasan penggunaan per organisasi untuk PO di
  `GET /api/v1/spa/platform/usage` (middleware `platform.owner`, tanpa tenant
  context, tampil di Settings › Integration). Hanya `COUNT`/`MAX`/`GROUP BY`
  (`App\Services\PlatformUsageReport`) dengan allowlist field: login terakhir,
  jumlah user aktif, workspace aktif/arsip, jurnal per bulan (6 bulan, per buku,
  tanpa jurnal terhapus), status webhook Ecopa dan jenis aksi pengaturan OO
  (30 hari), serta antrean dan kegagalan cron tingkat instalasi. Tidak ada
  nomor, memo, nilai, nama akun, nama atau e-mail user, actor, IP, maupun
  metadata audit. Workspace `is_fake_data` tidak dihitung. Aksi pengaturan
  memakai allowlist prefiks (`workspace.`, `permission.`, `role.`,
  `auto_mapping.`, `webhook.`, `period.`, `recurring.`, `template.`); aksi
  bisnis tidak dilaporkan.
  - Q1: kolom aditif `ecopa_webhook_logs.ecopa_organization_id` (nullable,
    diisi dari `subject.organization.id`, atau dari `admins[].organization.id`
    bila semuanya satu organisasi). Log lama tetap `NULL` dan dihitung sebagai
    "tanpa organisasi".
  - Q2: error server dan antrean hanya tingkat instalasi (`failed_jobs`, `jobs`,
    `cron_run_logs`); tidak ada tabel error per organisasi baru.
  - Q3: jendela 30 hari untuk webhook dan aktivitas pengaturan, 6 bulan
    kalender untuk jurnal.
  - Setiap pembukaan dicatat di `platform_audit_log` sebagai
    `platform.usage_viewed`. Pada tahap 9 (RLS) laporan ini wajib memakai jalur
    lintas-tenant yang eksplisit.
- *Diimplementasikan 2026-11-27 (tahap 4 prompt agent; daftar tabel dan lima
  usulan untuk tabel ambigu disetujui pemilik):* `tenant_id` pada seluruh tabel
  milik tenant, enam migration aditif dan idempotent
  (`2026_11_27_000100`–`000600`) dengan langkah bersama di
  `App\Support\Tenancy\TenantColumnMigrator`. Urutannya: kolom nullable →
  backfill hanya baris NULL → berhenti dan menyebut id baris bila masih ada yang
  tanpa tenant (tidak ada tebakan) → NOT NULL → composite foreign key.
  - Sumber kebenaran tunggal "tabel → induk": `App\Support\Tenancy\TenantOwnership`
    (dipakai migration, trait model `BelongsToTenant`, dan `ecopa:migration-report`).
  - Via `entity_id`: accounts, periods, journals, attachments, journal_templates,
    recurring_journals, fiscal_adjustments, tax_provisions, tax_codes, branches,
    cost_centers, projects, auto_mapping_rules, auto_mapping_raw_data,
    documentation_notes, source_ref_registry, fake_data_records. Anak:
    journal_entries (journal), journal_template_lines (template),
    webhook_deliveries (subscription). `tax_codes` dan `documentation_notes`
    ternyata per entity (entity_id NOT NULL), jadi milik tenant.
  - Tabel ambigu (1) `api_tokens`: tenant dari assignment user pemilik bila semua
    assignment-nya sepakat pada satu tenant; selain itu hanya instalasi satu tenant
    yang terisi otomatis, sisanya menghentikan migration. (2)
    `personal_access_tokens` (Sanctum) adalah tabel global: token milik user
    global, organisasi ditentukan per request (tahap 5), bukan dari kolom di
    token; dikeluarkan dari `TENANT_OWNED_TABLES`. (3) `audit_log`: tenant dari
    entity atau dari tenant yang menjadi resource entri; NULL sah dan permanen
    untuk aksi tingkat platform. Kolom diisi lewat migration dengan role owner
    tanpa mengubah action, resource, actor, metadata, atau waktu; FK ke `tenants`
    tidak cascade. Entri baru diatribusikan oleh listener `AuditLog::creating`
    di `AppServiceProvider`. (4) `webhook_subscriptions`: via entity; yang
    global (tanpa entity) mengikuti tenant pembuatnya, atau satu-satunya tenant.
    (5) Composite FK `(tenant_id, entity_id|journal_id|template_id|subscription_id)`
    ke induk dengan unique `(tenant_id, id)`.
  - Portabilitas: PostgreSQL (production) mendapat FK ke `tenants`, NOT NULL,
    unique, dan composite FK. SQLite (test dan instalasi standalone) mendapat
    kolom nullable dan index biasa, karena SQLite hanya dapat menambah FK dengan
    membangun ulang tabel, yang ditolak FK-nya sendiri bila tabel berisi data.
    Konsistensi di SQLite dibuktikan oleh trait dan `ecopa:migration-report`.
  - Model yang terdampak memakai `BelongsToTenant`: `tenant_id` terisi saat
    create dari induknya, nilai eksplisit dipertahankan, kolom disembunyikan dari
    serialisasi sehingga payload API tidak berubah. Scope query per tenant ada di
    tahap 5, bukan di trait ini. Penulisan massal yang melewati event model
    (mis. `JournalVolumeSeeder`) wajib menyertakan `tenant_id` sendiri.
  - `EcopaOrganizationLinker::counts()` kini memeriksa semua tabel milik tenant
    (kecuali log append-only); `ecopa:migration-report` memeriksa kesesuaian
    tenant terhadap induk yang tepat untuk setiap tabel.
- *Diimplementasikan 2026-11-27 (tahap 5 prompt agent):* `TenantContext` dan
  scoping per organisasi.
  - Konteks (`Akunta\Rbac\Support\TenantContext`) ditentukan dari identitas
    terautentikasi, tidak pernah dari header: klaim `organization` bertanda tangan
    di session -> `tenants.ecopa_organization_id`; token API -> tenant pemilik
    token; sesi standalone/tanpa klaim -> tenant yang disepakati semua assignment
    user, atau satu-satunya tenant. Middleware `EstablishTenantContext` (route SPA
    dan `/me`) menolak 403 sesi yang tenant-nya tidak dapat ditentukan, kecuali
    instalasi tanpa satu pun tenant (wizard instalasi). `ApiTokenAuth` memasang
    konteks dari token. `X-Tenant-Slug` hanya memilih workspace di dalam tenant itu;
    workspace organisasi lain ditolak (422), bukan diganti workspace default.
  - Global scope: `TenantScope` pada `Entity` dan 22 model bisnis (lewat trait
    `BelongsToTenant`), `AssignmentTenantScope` pada `UserAppAssignment`
    (assignment hanya berlaku di tenant-nya; assignment tanpa tenant hanya dihormati
    pada instalasi satu tenant), `SharedOrTenantScope` pada `Role` (preset global +
    role tenant sendiri). Tanpa konteks (artisan, seeder) tidak ada penyaringan;
    jalur lintas-tenant yang disengaja memakai `TenantContext::without()` dan
    laporan penggunaan PO memakainya. Query builder mentah ke tabel milik tenant
    diberi filter konteks lewat `TenantOwnership::restrict()` (pertahanan berlapis;
    caller tetap memfilter `entity_id` yang sudah diotorisasi).
  - Hak admin Ecopa (`app_role = admin`) adalah hak di satu organisasi: organisasi
    pada session (`RequestTenant::isSessionAdminOf`). Berlaku untuk
    `User::getTenants/canAccessTenant`, `accessibleEntityIdsFromTenantWide`,
    `AccountingPermissions::canManage`, dan `ResolvesTenant`. Role Management hanya
    menampilkan assignment dan user menunggu milik tenant aktor.
  - Webhook: tenant dari `subject.organization.id` (atau `admins[].organization.id`);
    tanpa organisasi hanya dipakai satu-satunya tenant. Fallback
    `Tenant::query()->first()` dihapus dan tenant tidak pernah dibuat dari webhook.
    Organisasi tanpa tenant: identitas disimpan, tanpa assignment
    (`organization_not_provisioned`; event `entity.*` menunggu/pending). Event
    pencabutan hanya mencabut akses dan token tenant yang disebut. Entity tidak
    dapat dipindah antar organisasi (`entity_tenant_mismatch`). Satu pengecualian:
    instalasi tanpa satu pun tenant dan payload tanpa organisasi mencatat grant
    app-wide tanpa tenant (diadopsi saat tenant tunggal ada).
  - `ecopa:reconcile` ditulis ulang per organisasi dengan `GET /api/users` dan
    `GET /api/apps/{slug}/accesses` (endpoint lama tidak ada di Ecopa): hanya
    memberi atau mencabut assignment app-wide di tenant organisasi user, tidak
    membuat tenant atau user, tidak menyentuh role, gagal secara terlihat bila
    Ecopa tidak dapat dibaca.
  - Pekerjaan terjadwal (`accounting:run-recurring`, `run-auto-reversals`,
    `queue-workspace-purges`, `prune-trashed-journals`) mengiterasi tenant dengan
    konteks masing-masing (`EachTenant`); satu tenant gagal tidak menghentikan yang
    lain. Job antrean (`ProcessAutoMappingRawData`, `DeliverWebhookJob`,
    `PurgeArchivedWorkspace`) membawa `tenantId` di payload dan berjalan dalam
    konteks itu (`RunInTenant`).
  - Namespace: `journals.idempotency_key` kini unik per `(tenant_id, key)`
    (migration `2026_11_27_000700`); lampiran baru disimpan di
    `attachments/{tenant}/{entity}/...` (baris lama tetap pada path tersimpan);
    key cache data tenant memakai `TenantCache::key()` (belum ada cache data tenant;
    heartbeat scheduler adalah entri tingkat instalasi).
  - Aturan sementara "hanya satu organisasi tertaut" pada login tetap berlaku sampai
    tes isolasi tahap 8 lulus.
- *Diimplementasikan 2026-11-27 (tahap 6 prompt agent; jawaban pemilik atas
  pertanyaan branding, cara mengubah template, dan izin):*
  - Template COA bawaan (7 file di `database/seed-data/coa-templates/`) tetap
    global dan read-only. Template organisasi adalah tabel milik tenant
    (`coa_templates`, `coa_template_accounts`, tenant-scoped): OO menyalin template
    bawaan atau template organisasinya sendiri, atau menyimpan Bagan Akun sebuah
    workspace sebagai template ("snapshot"). Tidak ada editor template baru:
    perubahan dilakukan di editor Bagan Akun yang sudah ada lalu disimpan ulang
    sebagai template. Organisasi lain tidak dapat melihat, mengubah, menyalin,
    memakai, atau menghapusnya (404, bukan 403). Template diterapkan oleh
    `ApplyCoaTemplateAction` yang sama (kunci `org:{id}`), saat onboarding maupun
    saat membuat workspace (`coa_template_key` pada `POST workspaces`); template
    hanya dapat diterapkan ke workspace organisasi yang sama.
  - Izin: `settings.coa_template.manage` dipakai ulang untuk melihat/menyalin/
    menyimpan/mengganti nama/menghapus template organisasi (tanpa kode permission
    baru, default role tidak berubah: tanpa default sehingga OO). Membuat workspace
    (`workspace.manage`) dengan `coa_template_key` tetap mensyaratkan izin template.
  - Salinan template membuang kode ganda (kemunculan pertama menang), sama seperti
    saat template diterapkan; template bawaan `retail` memiliki kode `1110` ganda.
  - Branding: nama dan logo aplikasi satu untuk instalasi, hanya PO yang mengubah
    (`POST /api/v1/spa/platform/branding`, `platform.owner`, audit platform
    `platform.branding_updated`); dibaca publik di `GET /api/auth/branding` untuk
    halaman login. Disimpan di tabel global `installation_settings`. Logo PNG/JPG/
    WebP maksimum 1 MB (SVG ditolak). Nama dan logo entitas, serta warna tema
    workspace, tetap data workspace milik OO (endpoint workspace yang sudah ada) —
    keputusan pemilik 2026-11-27, jadi A4 pada inventaris tahap 2 tetap OO.
- *Diimplementasikan 2026-11-27 (tahap 7 prompt agent):* tiga alur masuk per
  organisasi (kontrak Ecopa "Tenant onboarding flows"), diputuskan dari klaim
  `organization` bertanda tangan di session, bukan dari e-mail atau pilihan bebas.
  Status ada di `OrganizationEntryState` dan dikirim di `/api/v1/me` sebagai
  `organization.state`:
  - `ready`: workspace organisasi siap dan orang itu dapat bekerja (alur 1 untuk PO
    dan user lama; alur 3 untuk anggota yang punya role).
  - `needs_workspace` / `needs_setup`: admin (Organization Owner) organisasi tanpa
    tenant, atau tenant yang wizard-nya belum selesai: diarahkan ke `/onboarding`
    (alur 2). Anggota **tidak pernah** melihat wizard.
  - `workspace_missing`: "Workspace organisasi Anda belum disiapkan. Hubungi
    Organization Owner." (anggota; juga saat wizard OO belum selesai).
  - `no_role`: "Hubungi Organization Owner untuk mendapatkan peran." (workspace siap,
    anggota belum punya role).
  - Wizard OO: `POST /api/v1/spa/organization-onboarding/workspace` membuat **satu
    baris tenant** (status aktif, `ecopa_organization_id` dari klaim, tanpa database
    fisik; `TenantProvisioner` tidak dipanggil), entity pertama, akun dasar, dan
    assignment app-wide ber-tenant dengan preset `admin`: OO mengelola tenant itu
    saja. Hanya untuk `app_role = admin`, 409 bila organisasi sudah punya tenant,
    403 untuk anggota. Langkah berikutnya memakai ulang endpoint onboarding yang ada
    (mode buku, COA, periode) dan halaman `/onboarding` yang sama; PO tetap memakai
    endpoint instalasi (`installation-onboarding/*`, PO-only) untuk organisasi default.
  - Sesi organisasi tanpa tenant memakai konteks `RequestTenant::NO_TENANT` yang
    tidak cocok dengan baris mana pun (bukan konteks kosong yang tidak menyaring) dan
    hanya boleh memanggil `/me` dan `organization-onboarding/*`; selainnya 403.
  - Onboarding kini status per tenant (`tenants.onboarding_completed_at`, migration
    `2026_11_29_000100`, menyalin flag instalasi lama ke tenant yang sudah ada); flag
    lama hanya dibaca sebelum ada tenant atau untuk tenant tunggal tanpa nilai sendiri.
  - Gerbang login: aturan sementara "hanya satu organisasi tertaut" kini dikendalikan
    `config('tenancy.multi_organization')` (env `AKUNTA_MULTI_ORGANIZATION`, **default
    false**). Selama false perilaku tidak berubah: organisasi kedua ditolak di login
    dan wizard OO tidak dapat dipakai. Nyalakan hanya setelah tes isolasi tahap 8
    lulus dan saklar "multi-organization ready" Ecopa untuk Akunta dinyalakan.
- *Diimplementasikan 2026-11-27 (tahap 8 prompt agent, gerbang keamanan):* tes isolasi
  dua organisasi lengkap (`tests/Feature/Tenancy/TwoOrganization*Test.php`). Fixture:
  organisasi A dan B, masing-masing dengan Organization Owner, Member, Inspector, user
  menunggu, workspace, periode, akun, jurnal dua buku (+ draft), lampiran (berkas nyata di
  path ber-tenant), koreksi fiskal, template dan baris, jurnal berulang, aturan dan data mentah
  auto-mapping, catatan, kode pajak, subscription webhook (per workspace dan global), token API,
  template COA organisasi, dan role kustom. Bukti:
  - Sapuan seluruh route SPA (128) dengan owner, member, dan inspector B: id dan workspace A di
    path, body, dan query, dan workspace A di header. Hasil tidak boleh sukses untuk sumber daya
    A dan respons tidak boleh memuat marker data A. Fingerprint seluruh baris milik tenant A
    (semua tabel, akses, user, dan berkas) harus identik sebelum dan sesudah. Kontrol positif
    membuktikan sapuan mendeteksi kebocoran (sapuan terhadap data B sendiri penuh pelanggaran).
  - Sapuan seluruh route token API (24) dengan token B; daftar token B hanya data B.
  - Webhook Ecopa organisasi B (termasuk satu orang yang berada di dua organisasi) tidak dapat
    mengubah grant, entity, assignment, atau token A.
  - Dispatch webhook, job antrean, perintah terjadwal, lampiran (id, upload, path berprefiks
    tenant), key cache, Role Management, Permission Management, dan Platform Owner organisasi
    lain (PO bukan jendela ke organisasi lain).
  - Temuan dan perbaikan: (1) **kebocoran nyata**: `POST /api/v1/webhooks` tidak memvalidasi
    `entity_id`, sehingga token organisasi B dapat memasang subscription pada workspace A dan
    menerima event jurnal A; kini entity harus berada di tenant token (422) dan tenant diisi dari
    token. (2) `WebhookDispatcher` memilih subscription global tanpa batas tenant eksplisit; kini
    event hanya sampai ke subscription tenant workspace-nya, apa pun konteksnya, dan tanpa tenant
    tidak dikirim ke siapa pun. Test lama yang mengabadikan "subscription global menerima semua"
    (termasuk tenant lain) diperbarui. (3) Pagar tulis di `BelongsToTenant`: selama konteks tenant
    aktif, membuat baris milik tenant lain ditolak (`AuthorizationException`, 403), apa pun yang
    dilakukan controller; `tenant_id` juga tidak dapat di-mass-assign.
  - Pengecualian sapuan yang disengaja dan beralasan: route yang terikat identitas atau instalasi,
    bukan workspace (status setup orang itu, status instalasi tenant sendiri, daftar aplikasi
    Ecopa, status integrasi dan log webhook Ecopa, status scheduler, ringkasan penggunaan);
    marker memastikan tidak satu pun memuat konten tenant.
  - Aturan sementara login "hanya satu organisasi tertaut" digantikan oleh
    `tenancy.multi_organization` (tahap 7). Keputusan: flag **tetap ada dan tetap mati** setelah
    tahap 8 sebagai saklar rilis; ia baru dinyalakan pada tahap 10 bersama saklar "multi-organization
    ready" Ecopa. Test pengganti: `OrganizationEntryFlowsTest` (flag mati menolak organisasi kedua,
    flag nyala mengizinkan dan mengisolasi) dan sapuan di atas.
- *Diimplementasikan 2026-11-27 (tahap 9 prompt agent, Row-Level Security):* lapisan ketiga
  isolasi, **opt-in dan mati secara default**. Runbook: `docs/row-level-security.md`.
  - Dua saklar independen: `php artisan akunta:rls enable|disable|status [--dry-run]` (policy
    di 29 tabel milik tenant: `ENABLE` + `FORCE ROW LEVEL SECURITY`, policy `SELECT/INSERT/UPDATE/DELETE`
    berdasarkan `tenant_id = app.tenant_id`) dan `AKUNTA_RLS=true` (aplikasi menyalin `TenantContext`
    ke setting database). Kebijakan tanpa lapisan aplikasi = nol baris; sebaliknya = tanpa efek.
    Urutan: database uji → staging → production **hanya atas perintah pemilik**; rollback:
    `AKUNTA_RLS=false` lalu `akunta:rls disable`.
  - Konteks ditulis sebagai setting **transaksi-lokal** (`set_config(..., true)`) oleh
    `TenantAwarePostgresConnection`; statement di luar transaksi dibungkus transaksi sendiri.
    Konteks tidak pernah menjadi setting sesi, sehingga koneksi persisten, worker antrean, dan
    PgBouncer mode transaksi tidak membawa tenant satu pekerjaan ke pekerjaan lain. Biaya: beberapa
    round-trip tambahan per statement di luar transaksi.
  - Tanpa konteks = tanpa baris. Hanya dua pintu lintas tenant, keduanya hanya-baca dan eksplisit
    di kode: `TenantContext::platformRead()` (pencarian tingkat instalasi sebelum konteks ada) dan
    `TenantContext::without()` (agregat instalasi). Semua penulisan milik satu tenant. Policy
    `roles` mengizinkan preset global (`tenant_id` NULL); `audit_log` append-only (tanpa policy
    `UPDATE`/`DELETE`, entri tingkat platform boleh ditambahkan).
  - Role database: aplikasi dan queue memakai role non-owner tanpa `BYPASSRLS`; migration dan
    maintenance (`akunta:rls`, `ecopa:link-organization`, `ecopa:migration-report`) memakai role owner.
  - Kode yang disesuaikan agar tidak bergantung pada bypass: `ResolvesTenant`, `TenantOwnership`,
    `ApiTokenAuth`, `UserAccessRevoker`, `EcopaWebhookController`, `EcopaOrganizationLinker`,
    `InstallationOnboardingController`, `EcopaController`.
  - **Tidak didukung saat RLS menyala** (langkah owner dengan role owner): penautan data
    pra-multi-organisasi saat login Platform Owner (`linkLegacyTenants`, kini dilewati; gunakan
    `ecopa:link-organization` sebelum RLS menyala) dan grant webhook tanpa tenant pada instalasi
    baru yang belum punya tenant.
  - Bukti: `RowLevelSecurityTest` (PostgreSQL, role non-owner: nol baris tanpa konteks, tiap tenant
    hanya barisnya di setiap tabel, penulisan lintas tenant ditolak, mode baca platform tidak
    menulis, tidak ada konteks yang bocor ke pekerjaan berikutnya, preset role dan audit append-only,
    perintah terjadwal di bawah role non-owner) dan **mode diagnostik seluruh suite**
    (`AKUNTA_RLS_TEST_HTTP=1`: setiap request HTTP test berjalan sebagai role non-owner dengan
    policy terpasang, termasuk dua sapuan tahap 8). Test yang memang tidak berlaku saat RLS menyala
    dilewati dengan alasan tertulis (`skip(fn () => rlsHttpMode(), …)`).
- *Diimplementasikan 2026-11-27 (tahap 10 prompt agent, gladi migrasi dan checklist rilis):* gladi penuh pada salinan
  sekali pakai (build v1 asli, 15.144 jurnal) lulus dengan selisih nol; laporan di
  `docs/plans/ecopa-multi-org-workspaces.md`, checklist di `docs/release-readiness-multi-org.md`. Keputusan: (1) gladi
  dijalankan oleh `apps/accounting/scripts/migration-rehearsal.sh`, yang menolak berjalan tanpa
  `AKUNTA_REHEARSAL_CONFIRM` = nama database; (2) snapshot laporan "sebelum" diambil dengan build v1; (3) tabel yang
  dibuat migration itu sendiri dan masih kosong bukan selisih pada `ecopa:migration-report`; (4) `AKUNTA_MULTI_ORGANIZATION`
  dan `AKUNTA_RLS` tetap mati saat rilis dan saklar Ecopa "multi-organization ready" tetap mati sampai production lulus;
  (5) eksekusi di production hanya atas perintah eksplisit pemilik.
- Amandemen atas "Locked 2026-11-19 — shared database … Amendment": admin Ecopa
  tanpa assignment lokal hanya memperoleh workspace **dalam tenant
  organisasinya**, bukan semua workspace. Aturan "semua workspace" hanya benar
  selama satu organisasi tertaut, dan diganti pada langkah `TenantContext`.

## Locked 2026-11-19 — migrasi data v1 ke v2 (multi-organisasi) tanpa kehilangan data

**Status:** dikunci atas permintaan pemilik produk (2026-11-19). Runbook,
daftar tabel, dan query verifikasi: `docs/ecopa-multi-org-migration.md`.

v1 = Akunta single-organisasi; v2 = Akunta multi-organisasi (tenant =
organisasi Ecopa). Semua data v1 menjadi milik organisasi default Ecopa.

1. **Definisi terdaftar.** `users` tetap global. User v1 terdaftar di
   organisasi default bila tenant v1 tertaut ke `organization.id` default dan
   setiap assignment user (app-wide maupun per entity, dengan atau tanpa role)
   ber-`tenant_id` tenant itu. Keanggotaan organisasi tetap bersumber dari
   Ecopa (`sub` → organisasi default); Akunta mencocokkannya sebelum migrasi.
2. **Tidak ada akses baru.** Migrasi tidak membuat user, assignment, atau
   role. User tanpa assignment tidak diberi assignment; ia dilaporkan sebagai
   kategori tersendiri. Role, entity, `ecopa_role`, masa berlaku, `revoked_at`,
   dan `disabled_at` tidak berubah.
3. **Aditif dan idempotent.** Kolom nullable → backfill hanya baris `NULL`
   dari induknya → verifikasi → `NOT NULL` dan composite foreign key. Tanpa
   menghapus atau mengubah nilai bisnis. Baris tanpa induk yang jelas
   menghentikan migrasi, bukan ditebak.
4. **Organisasi default tanpa tebakan.** Diambil dari login PO bertanda tangan
   atau `ecopa:link-organization` (dengan `--dry-run` lebih dulu). Lebih dari
   satu tenant lama → operator memilih `--tenant`.
5. **Urutan wajib:** rekonsiliasi identitas dengan Ecopa → latihan di salinan
   production → backup + uji restore → maintenance mode, scheduler dan worker
   berhenti → penautan organisasi → `tenant_id` di seluruh tabel milik tenant →
   verifikasi → smoke test per kategori user → buka kembali.
6. **Bukti tidak ada data hilang.** Snapshot sebelum dan sesudah harus sama
   untuk: jumlah baris per tabel, jumlah per entity, `SUM(debit)/SUM(credit)`
   per entity dan buku, jumlah koreksi fiskal, keanggotaan dan role tiap user,
   serta file lampiran. Nol baris `tenant_id IS NULL` dan nol baris yang tenant-
   nya berbeda dari entity induk. Laporan Neraca Saldo, Neraca, dan Laba Rugi
   per entity identik dengan v1.
7. **Rollback** memakai restore dump, bukan `down()`. `down()` hanya
   menghapus kolom tambahan.
8. Saklar Ecopa **multi-organization ready** untuk Akunta tetap mati sampai
   migrasi, scoping per organisasi, dan test isolasi dua tenant lulus.

## Locked 2026-12-16 — tabel memakai @vincjo/datatables (headless)

### Keputusan

1. Semua `<table>` di Accounting Web dan POSO Web memakai `@vincjo/datatables`
   2.8.0 (2.8.1 butuh Svelte 5.56). Library ini headless: markup, kelas, warna
   heading, colspan/rowspan, `onclick` baris, dan `data-return-row` tetap milik
   halaman. Helper bersama ada di `src/lib/components/datatable/` tiap aplikasi
   (`useDataTable`, `useStaticTable`, `SortTh`, `TableSearch`, `TablePager`).
2. **Daftar** (Bagan Akun, Periode, Template, Jurnal Berulang, Auto Mapping,
   Integrasi, Settings, Koreksi Fiskal, POSO) mendapat sort header, search, dan
   pagination di klien. Pencarian yang sudah ada di halaman tetap dipakai; tidak
   ada kotak search kedua. Halaman, jumlah baris, dan sort ikut disimpan oleh
   list-return sehingga kembali dari detail membuka halaman yang sama.
3. **Daftar jurnal** tetap dipaginasi server. `GET /api/v1/spa/journals`
   menerima `sort` (`number`, `reference`, `journal_mode`, `date`, `memo`,
   `total`, `status`) dan `direction` (`asc`/`desc`); nilai lain kembali ke
   urutan tanggal terbaru. Izin tetap `journal.read`; scoping tenant dan buku
   Fiskal untuk Inspector tidak berubah.
4. **Laporan** (Buku Besar, Buku Pembantu, Neraca Saldo, Laba Rugi, Neraca,
   rekonsiliasi Fiskal, provisi pajak) dan **form baris** (Auto Mapping detail,
   form transaksi POSO) memakai `useStaticTable`: tanpa sort, search, atau
   pagination, karena urutan baris dan subtotal adalah isi laporan dan
   `bind:value` harus menunjuk array sumber, bukan snapshot baris library.
5. Kolom nominal berupa string diurutkan lewat callback `Number(...)`; kode akun
   memakai kolasi numerik `id-ID` agar 1101 / 1101.10 / 12 berurutan benar.
6. Klik header berputar tiga langkah: naik (asc), turun (desc), lalu urutan
   bawaan dari halaman atau server, kembali ke halaman 1. Daftar jurnal
   menghapus `sort` dan `direction` dari permintaan dan URL.

## Locked 2026-12-16 — primitif UI frontend memakai bits-ui (headless)

### Keputusan

1. Accounting Web memakai **bits-ui** (Svelte 5, headless) untuk semua kontrol
   interaktif: Select, Combobox, Dialog, DropdownMenu, Popover, Collapsible,
   dan primitif lain yang tersedia. Styling tetap memakai token Tailwind proyek
   (`--m-*`), sehingga tidak ada tema library yang menggantikan token.
2. Halaman memakai wrapper bersama di `src/lib/components/ui/` (`Select.svelte`,
   `Combobox.svelte`, `Dialog.svelte`). `<select>` native dan modal manual tidak
   dipakai lagi di halaman.
3. Fitur baru memakai wrapper yang ada, lalu primitif bits-ui, dan baru membuat
   komponen interaktif sendiri jika bits-ui tidak menyediakannya (alasan dicatat
   di PR). Lihat `AGENTS.md` bagian "Komponen UI frontend: bits-ui lebih dulu".
4. Library komponen bergaya (shadcn-svelte, Flowbite, Skeleton, daisyUI) tidak
   dipakai: versi terbarunya mensyaratkan Tailwind 4 atau membawa tema sendiri.
5. E2E memilih opsi lewat `tests/e2e/support/select.ts` (`chooseOption`), bukan
   `selectOption` native.

## Locked 2026-12-16 — ikon memakai @lucide/svelte

### Keputusan

1. `@lucide/svelte` adalah satu-satunya set ikon di Accounting Web. Ikon
   mewarisi `currentColor`, ukuran `h-4 w-4` untuk navigasi/tombol dan
   `h-3.5 w-3.5` di samping teks kecil, serta selalu `aria-hidden="true"`;
   label, `aria-label`, dan `title` tetap ada pada elemen pembungkus.
2. Glyph Unicode/emoji tidak dipakai sebagai ikon (sebagian tampil sebagai
   kotak kosong, misalnya lonceng notifikasi). Glyph tetap boleh sebagai teks:
   panah di dalam kalimat atau data (`A → B`), petunjuk keyboard (`⌘K`, `↵`),
   tanda minus/plus nominal, dan `—` untuk nilai kosong.
3. Ikon halaman berasal dari `src/lib/config/page-icons.ts` (`PAGE_ICONS`,
   `ECOSYSTEM_ICONS`), sehingga satu halaman memakai ikon yang sama di sidebar,
   tab workspace, command palette, dan Panduan Pengguna. Konfigurasi menu
   menyimpan komponen ikon (`LucideIcon`), bukan string glyph.

### Amendment 2026-12-17 — sort dan search pada laporan

Neraca Saldo, Laba Rugi, Neraca, Buku Besar, dan Buku Pembantu kini punya sort
header dan satu kotak search, tetap **tanpa pagination**. Satu search dan satu
header mengendalikan semua seksi laporan sekaligus. Hanya baris akun/baris
jurnal yang bergerak; saldo awal, subtotal, total, dan baris laba berjalan tetap
di tempatnya. Total dan subtotal selalu berasal dari API (semua akun); saat
search aktif, catatan di atas tabel menyebut jumlah baris yang cocok. Di Buku
Besar, saldo berjalan tetap melekat pada barisnya; bila diurutkan selain tanggal,
catatan menjelaskan bahwa saldo berjalan dihitung menurut urutan tanggal. Search
dan sort ikut dipulihkan saat kembali dari drill-down. Form baris (Auto Mapping
detail, form transaksi POSO) tetap statis.
