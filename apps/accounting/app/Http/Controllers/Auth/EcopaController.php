<?php

namespace App\Http\Controllers\Auth;

use Akunta\EcopaClient\Http\EcopaAuthController;
use App\Models\User;
use App\Services\EcopaOrganizationLinker;
use App\Services\InstallationOnboardingService;
use App\Support\PlatformOwner;
use App\Support\Tenancy\TenantRls;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;

class EcopaController extends EcopaAuthController
{
    /**
     * Ecopa = authoritative identity store.
     *
     * Akunta NEVER creates users from SSO claims. Admin must pre-assign user
     * to Akunta inside Ecopa (App Permissions matrix). On callback we:
     *   1. Match by main_tier_user_id  → login.
     *   2. Fallback by email → link main_tier_user_id, login.
     *   3. No match → reject. User must be assigned in Ecopa first.
     *
     * Identity attributes (name, email, picture) are mirrored from Ecopa on
     * every login so they stay in sync. Akunta never edits them locally.
     */
    protected function provisionUser(array $claims): void
    {
        $email = $claims['email'] ?? null;
        $ecopaSub = (string) ($claims['sub'] ?? '');
        $name = $claims['name'] ?? null;
        $appRole = $claims['app_role'] ?? null;
        $appScopes = $claims['app_scopes'] ?? [];
        $divisions = $claims['divisions'] ?? [];

        if (! $email || ! $ecopaSub) {
            abort(422, 'Ecopa claims missing email/sub');
        }

        // §2 — if app_role missing, user is not assigned to Akunta in Ecopa
        if (! $appRole) {
            abort(403, 'Akun belum di-assign ke Akunta. Hubungi admin Ecopa.');
        }

        // Ecopa multi-organisation (docs/plans/ecopa-multi-org-workspaces.md).
        // The Platform Owner's home is always Ecopa's default organisation, so
        // its signed login links the pre-existing tenant to that organisation
        // (flow 1). Once linked, only that organisation may enter until
        // per-organisation workspaces (flows 2–3) are implemented.
        $organization = EcopaOrganizationLinker::normalize($claims['organization'] ?? null);
        $platformAdmin = ($claims['platform_admin'] ?? false) === true;
        $linker = app(EcopaOrganizationLinker::class);

        // Linking pre-multi-organisation data rewrites rows of the tenant it adopts. That is a
        // one-time owner/maintenance step (`ecopa:link-organization`); with Row-Level Security
        // on, the application role cannot do it, and by then it has long been done.
        if ($platformAdmin && $organization !== null && ! TenantRls::enabled()) {
            $linker->linkLegacyTenants($organization, 'platform_admin_login');
        }

        if ($organization !== null && ! $linker->organizationMayEnter($organization['id'])) {
            abort(403, $appRole === 'admin'
                ? 'Workspace untuk organisasi Anda belum tersedia di Akunta. Hubungi Platform Owner Ecopa.'
                : 'Workspace organisasi Anda belum disiapkan. Hubungi Organization Owner.');
        }

        // 1. Match by sticky Ecopa user id
        $user = User::query()->where('main_tier_user_id', $ecopaSub)->first();

        // 2. Fallback by email — link if found
        if (! $user) {
            $user = User::query()->where('email', $email)->first();
            if ($user) {
                $user->main_tier_user_id = $ecopaSub;
                $user->email_verified_at ??= now();
            }
        }

        // 3. Auto-create — admin role bypasses provisioning gate; non-admin
        //    needs pre-existing local user OR explicit admin-grant.
        if (! $user) {
            if ($appRole !== 'admin') {
                abort(403, 'Akun belum di-assign ke Akunta. Hubungi admin Ecopa.');
            }
            $user = new User;
            $user->id = (string) Str::ulid();
            $user->email = $email;
            $user->name = $name ?? Str::before($email, '@');
            $user->main_tier_user_id = $ecopaSub;
            $user->email_verified_at = now();
            // No password_hash — SSO-only.
        }

        if ($user->disabled_at !== null) {
            abort(403, 'Akses Akunta untuk akun ini telah dinonaktifkan di Ecopa. Hubungi administrator Ecopa.');
        }

        // Mirror Ecopa attrs (Ecopa = source of truth)
        if ($name && $user->name !== $name) {
            $user->name = $name;
        }
        $user->last_login_at = now();
        // Same value as session('ecopa.platform_admin') below, so
        // EndStalePlatformOwnerSession sees them agree until Ecopa reports a
        // change through a user.* webhook.
        $user->ecopa_platform_admin = $platformAdmin;
        $user->save();

        // Stash claims in session so app code can map app_role → local RBAC role
        // and scope by Ecopa division when picking entity.
        session([
            'ecopa.app_role' => $appRole,
            'ecopa.app_scopes' => $appScopes,
            'ecopa.divisions' => $divisions,
            'ecopa.organization' => $organization,
            'ecopa.platform_admin' => $platformAdmin,
            'ecopa.access_token' => $claims['access_token'] ?? null,
            'ecopa.token_expires_at' => isset($claims['token_expires_in'])
                ? now()->addSeconds((int) $claims['token_expires_in'])->timestamp
                : null,
        ]);

        // No remember-me: it would outlive the session and its Ecopa claims.
        Auth::guard('web')->login($user);
    }

    protected function successRedirect(): string
    {
        // SvelteKit SPA dashboard (lives on a different host:port). Tenant
        // is resolved client-side from /api/v1/me + cookie.
        $spa = rtrim((string) config('app.spa_url'), '/');

        // Only the Platform Owner runs the installation wizard; an Organization
        // Owner lands on the dashboard, which explains that setup is pending.
        $needsOnboarding = ! app(InstallationOnboardingService::class)->isCompleted()
            && PlatformOwner::check();

        return ($spa !== '' ? $spa : url('')).($needsOnboarding ? '/onboarding' : '/dashboard?resume=1');
    }

    protected function failureRedirect(): string
    {
        $spa = rtrim((string) config('app.spa_url'), '/');

        return ($spa !== '' ? $spa : url('')).'/login';
    }
}
