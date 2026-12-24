<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Models\User;
use App\Support\PlatformOwner;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Ends a web session whose Ecopa claims are missing or no longer current.
 *
 * The SSO login stores the signed claim both in the session
 * (`ecopa.platform_admin`) and on the user (`users.ecopa_platform_admin`).
 * When Ecopa grants or removes Platform Owner status, the user.* webhook
 * updates the stored value and deletes database sessions. Sessions kept in
 * another store (production uses SESSION_DRIVER=redis) cannot be found per
 * user, so this check ends them on their next request instead.
 *
 * The claim belongs to the account that signed in through Ecopa. While an
 * admin impersonates someone, that is the impersonator, not Auth::user().
 * An SSO session always carries `ecopa.app_role`. An Ecopa user without it was
 * restored by a remember-me cookie after the session expired: signed in, but
 * with no organisation, so every request would be refused with 403. Ending it
 * sends the browser through SSO again, which rebuilds the claims. Local logins
 * (standalone mode, or a user not linked to Ecopa) are left alone.
 */
class EndStalePlatformOwnerSession
{
    public function handle(Request $request, Closure $next): Response
    {
        if (! $request->hasSession()) {
            return $next($request);
        }

        $user = Auth::guard('web')->user();
        if (! $user instanceof User) {
            return $next($request);
        }

        $session = $request->session();
        if (! $session->has('ecopa.app_role') && $user->main_tier_user_id !== null && PlatformOwner::ecopaMode()) {
            return $this->end($request, 'Sesi Anda sudah berakhir. Silakan masuk kembali.');
        }
        if (! $session->has('ecopa.platform_admin')) {
            return $next($request);
        }

        $impersonatorId = $session->get('impersonator_id');
        $signedInUser = is_string($impersonatorId) && $impersonatorId !== ''
            ? User::query()->find($impersonatorId)
            : $user;

        $claimed = $session->get('ecopa.platform_admin') === true;
        $current = $signedInUser?->ecopa_platform_admin === true;

        if ($signedInUser !== null && $claimed === $current) {
            return $next($request);
        }

        return $this->end($request, 'Status Platform Owner Anda di Ecopa berubah. Silakan masuk kembali.');
    }

    private function end(Request $request, string $message): Response
    {
        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return $request->expectsJson()
            ? response()->json(['error' => 'session_expired', 'message' => $message], 401)
            : redirect()->guest(route('login'));
    }
}
