<?php

declare(strict_types=1);

use Akunta\EcopaClient\EcopaClient;
use Akunta\EcopaClient\Exceptions\EcopaException;
use Akunta\Rbac\Models\App as RbacApp;
use Akunta\Rbac\Models\Entity;
use Akunta\Rbac\Models\Role;
use Akunta\Rbac\Models\Tenant;
use Akunta\Rbac\Models\User;
use App\Models\Account;
use App\Models\Journal;
use App\Models\JournalEntry;
use App\Models\Period;

beforeEach(function () {
    $tenant = Tenant::create(['name' => 'WG', 'slug' => 'wg-'.uniqid()]);
    $this->entity = Entity::create(['tenant_id' => $tenant->id, 'name' => 'WG Co']);
    $this->user = User::create([
        'name' => 'WG', 'email' => 'wg-'.uniqid().'@x.test',
        'password_hash' => bcrypt('x'),
    ]);
    $app = RbacApp::create(['code' => 'accounting', 'name' => 'A', 'version' => '0.1', 'enabled' => true]);
    $role = Role::create(['code' => 'wg-r-'.uniqid(), 'name' => 'R', 'is_preset' => false]);
    grantSpaPermissionsForTest($role, $app, ['dashboard.read', 'journal.read']);
    $this->user->assignments()->create([
        'entity_id' => $this->entity->id, 'app_id' => $app->id, 'role_id' => $role->id,
    ]);

    $monthStart = now()->startOfMonth()->toDateString();
    $monthEnd = now()->endOfMonth()->toDateString();

    $this->period = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Curr',
        'start_date' => $monthStart, 'end_date' => $monthEnd,
    ]);

    $this->cash = Account::create([
        'entity_id' => $this->entity->id, 'code' => '1101', 'name' => 'Kas',
        'type' => 'asset', 'normal_balance' => 'debit', 'is_postable' => true,
    ]);
    $this->revenue = Account::create([
        'entity_id' => $this->entity->id, 'code' => '4101', 'name' => 'Penjualan',
        'type' => 'revenue', 'normal_balance' => 'credit', 'is_postable' => true,
    ]);

    $journal = Journal::create([
        'entity_id' => $this->entity->id, 'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL, 'number' => 'J-WG-1',
        'date' => $monthStart, 'status' => Journal::STATUS_POSTED,
        'posted_at' => now(), 'posted_by' => $this->user->id,
    ]);
    JournalEntry::create([
        'journal_id' => $journal->id, 'line_no' => 1, 'account_id' => $this->cash->id,
        'debit' => 500000, 'credit' => 0,
    ]);
    JournalEntry::create([
        'journal_id' => $journal->id, 'line_no' => 2, 'account_id' => $this->revenue->id,
        'debit' => 0, 'credit' => 500000,
    ]);
});

it('rejects unauthenticated widget endpoints', function () {
    $this->getJson('/api/v1/spa/widgets/financial-pulse')->assertStatus(401);
    $this->getJson('/api/v1/spa/widgets/recent-journals')->assertStatus(401);
    $this->getJson('/api/v1/spa/widgets/ecosystem')->assertStatus(401);
});

it('returns empty ecosystem list when user has no main_tier_user_id', function () {
    $this->user->main_tier_user_id = null;
    $this->user->save();

    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/ecosystem');

    $res->assertOk()
        ->assertJsonPath('data', [])
        ->assertJsonPath('meta.source', 'no-sso');
});

it('returns ecosystem apps from Ecopa filtering self_slug and tagging icon_key', function () {
    config()->set('ecopa.self_slug', 'akunta-accounting');

    $this->user->main_tier_user_id = 'ecopa-uuid-123';
    $this->user->save();

    $fake = new class extends EcopaClient
    {
        public function __construct() {}

        public function fetchUserApps(string $userId): array
        {
            return [
                ['slug' => 'akunta-accounting', 'name' => 'Akunta', 'url' => 'https://acc.x', 'logo_url' => null, 'app_role' => 'admin', 'scopes' => null, 'granted_at' => null],
                ['slug' => 'poso-pos', 'name' => 'POSO Penjualan', 'url' => 'https://poso.x', 'logo_url' => null, 'app_role' => 'operator', 'scopes' => null, 'granted_at' => null],
                ['slug' => 'pay-roll', 'name' => 'Payroll HR', 'url' => 'https://pay.x', 'logo_url' => null, 'app_role' => 'admin', 'scopes' => null, 'granted_at' => null],
            ];
        }
    };
    $this->app->instance(EcopaClient::class, $fake);

    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/ecosystem');

    $res->assertOk()
        ->assertJsonCount(2, 'data')
        ->assertJsonPath('data.0.slug', 'poso-pos')
        ->assertJsonPath('data.0.icon_key', 'sales')
        ->assertJsonPath('data.0.status', 'ok')
        ->assertJsonPath('data.1.slug', 'pay-roll')
        ->assertJsonPath('data.1.icon_key', 'payroll')
        ->assertJsonPath('meta.source', 'ecopa');
});

it('returns empty data with error meta when Ecopa is unreachable', function () {
    $this->user->main_tier_user_id = 'ecopa-uuid-123';
    $this->user->save();

    $fake = new class extends EcopaClient
    {
        public function __construct() {}

        public function fetchUserApps(string $userId): array
        {
            throw new EcopaException('boom');
        }
    };
    $this->app->instance(EcopaClient::class, $fake);

    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/ecosystem');

    $res->assertOk()
        ->assertJsonPath('data', [])
        ->assertJsonPath('meta.error', 'unreachable');
});

it('returns financial pulse for the active entity period', function () {
    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/financial-pulse?period_id='.$this->period->id);

    $res->assertOk()
        ->assertJsonPath('data.entity_id', $this->entity->id)
        ->assertJsonPath('data.period.id', $this->period->id)
        ->assertJsonPath('data.revenue.current', '500000.00')
        ->assertJsonPath('data.cash_balance.current', '500000.00')
        ->assertJsonPath('data.journals.posted_count', 1)
        ->assertJsonPath('data.revenue_composition.0.amount', '500000.00');
});

it('returns recent journals limited and ordered', function () {
    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/recent-journals?limit=5&period_id='.$this->period->id);

    $res->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.number', 'J-WG-1')
        ->assertJsonPath('data.0.status', 'posted');
});

it('rejects an active period that belongs to another entity', function () {
    $otherTenant = Tenant::create(['name' => 'Other', 'slug' => 'other-'.uniqid()]);
    $otherEntity = Entity::create(['tenant_id' => $otherTenant->id, 'name' => 'Other Co']);
    $otherPeriod = Period::create([
        'entity_id' => $otherEntity->id,
        'name' => 'Other Period',
        'start_date' => now()->startOfMonth()->toDateString(),
        'end_date' => now()->endOfMonth()->toDateString(),
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/financial-pulse?period_id='.$otherPeriod->id)
        ->assertUnprocessable()
        ->assertJsonValidationErrors('period_id');

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/recent-journals?period_id='.$otherPeriod->id)
        ->assertUnprocessable();
});

it('rejects dashboard data for an inactive entity', function () {
    $this->entity->update(['is_active' => false]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/financial-pulse?period_id='.$this->period->id)
        ->assertUnprocessable();

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/recent-journals?period_id='.$this->period->id)
        ->assertUnprocessable();
});

/** A second posted sale in another month of the current year. */
function postSaleInOtherMonth(object $test, int $amount): Carbon\Carbon
{
    $month = now()->month === 1 ? now()->addMonthNoOverflow()->startOfMonth() : now()->startOfYear();
    $period = Period::create([
        'entity_id' => $test->entity->id, 'name' => 'Other month',
        'start_date' => $month->toDateString(), 'end_date' => $month->copy()->endOfMonth()->toDateString(),
    ]);
    $journal = Journal::create([
        'entity_id' => $test->entity->id, 'period_id' => $period->id,
        'type' => Journal::TYPE_GENERAL, 'number' => 'J-WG-2',
        'date' => $month->toDateString(), 'status' => Journal::STATUS_POSTED,
        'posted_at' => now(), 'posted_by' => $test->user->id,
    ]);
    JournalEntry::create(['journal_id' => $journal->id, 'line_no' => 1, 'account_id' => $test->cash->id, 'debit' => $amount, 'credit' => 0]);
    JournalEntry::create(['journal_id' => $journal->id, 'line_no' => 2, 'account_id' => $test->revenue->id, 'debit' => 0, 'credit' => $amount]);

    return $month;
}

it('summarises a whole year across periods, one point per month', function () {
    postSaleInOtherMonth($this, 300000);

    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/financial-pulse?year='.now()->year);

    $res->assertOk()
        ->assertJsonPath('data.range.from', now()->startOfYear()->toDateString())
        ->assertJsonPath('data.range.to', now()->endOfYear()->toDateString())
        ->assertJsonPath('data.range.month', null)
        ->assertJsonPath('data.previous_range.from', now()->subYear()->startOfYear()->toDateString())
        ->assertJsonPath('data.revenue.current', '800000.00')
        ->assertJsonPath('data.journals.posted_count', 2)
        ->assertJsonCount(12, 'data.trend');
    expect($res->json('data.available_years'))->toContain(now()->year);
});

it('narrows the summary to one month of the year', function () {
    $other = postSaleInOtherMonth($this, 300000);

    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/financial-pulse?year='.$other->year.'&month='.$other->month);

    $res->assertOk()
        ->assertJsonPath('data.range.from', $other->toDateString())
        ->assertJsonPath('data.range.month', $other->month)
        ->assertJsonPath('data.revenue.current', '300000.00')
        ->assertJsonPath('data.cash_balance.current', '300000.00')
        ->assertJsonCount($other->daysInMonth, 'data.trend');
});

it('requires a year when a month is chosen', function () {
    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/financial-pulse?month=3')
        ->assertUnprocessable()
        ->assertJsonValidationErrors('year');
});

it('downloads the dashboard summary as a workbook with a revenue pivot per month', function () {
    postSaleInOtherMonth($this, 300000);

    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->get('/api/v1/spa/widgets/financial-pulse/export?year='.now()->year);

    $res->assertOk();
    expect($res->headers->get('Content-Type'))->toContain('spreadsheetml');
    $sheets = readXlsxResponse($res);

    expect(array_keys($sheets))->toBe(['Ringkasan', 'Tren Pendapatan & Beban', 'Komposisi Pendapatan']);
    $kpis = collect($sheets['Ringkasan'])->keyBy(0);
    expect($kpis['Pendapatan'][1])->toEqual(800000)
        ->and($kpis['Saldo Kas & Bank'][1])->toEqual(800000)
        ->and($kpis['Laba Bersih'][1])->toEqual(800000);
    $trend = $sheets['Tren Pendapatan & Beban'];
    $trendHeader = array_search(['Periode', 'Pendapatan', 'Beban', 'Laba Bersih'], $trend, true);
    expect(array_slice($trend, $trendHeader + 1))->toHaveCount(12);

    $pivot = $sheets['Komposisi Pendapatan'];
    $headerIndex = collect($pivot)->search(fn (array $row): bool => end($row) === 'Grand Total');
    expect($pivot[$headerIndex])->toHaveCount(2 + 12 + 1);
    $account = $pivot[$headerIndex + 1];
    expect($account[0])->toBe('4101')->and(end($account))->toEqual(800000)
        ->and(array_sum(array_slice($account, 2, 12)))->toEqual(800000);
    $total = end($pivot);
    expect($total[1])->toBe('Grand Total')->and(end($total))->toEqual(800000);
});

it('returns every revenue account by month for the dashboard PDF', function () {
    $other = postSaleInOtherMonth($this, 300000);

    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/financial-pulse?year='.now()->year);

    $res->assertOk()
        ->assertJsonCount(12, 'data.revenue_by_month.months')
        ->assertJsonCount(1, 'data.revenue_by_month.rows')
        ->assertJsonPath('data.revenue_by_month.rows.0.code', '4101')
        ->assertJsonPath('data.revenue_by_month.rows.0.total', '800000.00')
        ->assertJsonPath('data.revenue_by_month.rows.0.amounts.'.($other->month - 1), '300000.00');
});

it('has no server-side dashboard PDF that would bypass report.export_pdf', function () {
    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/widgets/financial-pulse/export?format=pdf&year='.now()->year)
        ->assertUnprocessable()
        ->assertJsonValidationErrors('format');
});

it('refuses the summary download without dashboard access', function () {
    $other = User::create(['name' => 'No dash', 'email' => 'nodash-'.uniqid().'@x.test', 'password_hash' => bcrypt('x')]);
    $app = RbacApp::query()->where('code', 'accounting')->firstOrFail();
    $role = Role::create(['code' => 'wg-nodash-'.uniqid(), 'name' => 'No dash', 'is_preset' => false]);
    grantSpaPermissionsForTest($role, $app, ['journal.read']);
    $other->assignments()->create(['entity_id' => $this->entity->id, 'app_id' => $app->id, 'role_id' => $role->id]);

    $this->actingAs($other)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->get('/api/v1/spa/widgets/financial-pulse/export?year='.now()->year, ['Accept' => 'application/json'])
        ->assertForbidden();

    $this->actingAs($other)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->get('/api/v1/spa/widgets/financial-pulse/export?format=pdf&year='.now()->year, ['Accept' => 'application/json'])
        ->assertForbidden();
});
