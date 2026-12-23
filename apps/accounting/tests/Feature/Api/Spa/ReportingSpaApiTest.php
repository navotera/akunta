<?php

declare(strict_types=1);

use Akunta\Rbac\Models\App as RbacApp;
use Akunta\Rbac\Models\Entity;
use Akunta\Rbac\Models\Role;
use Akunta\Rbac\Models\Tenant;
use Akunta\Rbac\Models\User;
use App\Models\Account;
use App\Models\Journal;
use App\Models\JournalEntry;
use App\Models\Period;
use App\Models\TaxCode;
use App\Services\Reporting\CashFlowService;
use App\Services\Reporting\TaxReportService;
use Database\Seeders\CoaTemplateSeeder;

beforeEach(function () {
    $tenant = Tenant::create(['name' => 'RPT Tenant', 'slug' => 'rpt-'.uniqid()]);
    $this->entity = Entity::create(['tenant_id' => $tenant->id, 'name' => 'RPT Co']);
    (new CoaTemplateSeeder)->run($this->entity->id);

    $this->period = Period::create([
        'entity_id' => $this->entity->id,
        'name' => 'Apr 2026',
        'start_date' => '2026-04-01',
        'end_date' => '2026-04-30',
    ]);

    $this->user = User::create([
        'name' => 'RPT User',
        'email' => 'rpt-'.uniqid().'@example.test',
        'password_hash' => bcrypt('x'),
    ]);
    $app = RbacApp::create(['code' => 'accounting', 'name' => 'A', 'version' => '0.1', 'enabled' => true]);
    $role = Role::create(['code' => 'rpt-r-'.uniqid(), 'name' => 'R', 'is_preset' => false]);
    grantSpaPermissionsForTest($role, $app, ['report.read']);
    $this->user->assignments()->create([
        'entity_id' => $this->entity->id, 'app_id' => $app->id, 'role_id' => $role->id,
    ]);

    $accountId = fn (string $code) => Account::where('entity_id', $this->entity->id)
        ->where('code', $code)->firstOrFail()->id;

    $post = function (string $date, array $lines, string $journalMode = Journal::MODE_INTERNAL) use ($accountId) {
        $j = Journal::create([
            'entity_id' => $this->entity->id,
            'period_id' => $this->period->id,
            'type' => Journal::TYPE_GENERAL,
            'journal_mode' => $journalMode,
            'number' => 'JRN-'.uniqid(),
            'date' => $date,
            'status' => Journal::STATUS_POSTED,
            'posted_at' => now(),
            'posted_by' => $this->user->id,
        ]);
        foreach ($lines as $i => [$code, $debit, $credit]) {
            JournalEntry::create([
                'journal_id' => $j->id,
                'line_no' => $i + 1,
                'account_id' => $accountId($code),
                'debit' => $debit,
                'credit' => $credit,
            ]);
        }
    };

    $post('2026-04-05', [['1101', '1000000', '0'], ['3101', '0', '1000000']]);
    $post('2026-04-10', [['1101', '500000', '0'], ['4101', '0', '500000']]);
    $post('2026-04-15', [['6101', '200000', '0'], ['1101', '0', '200000']]);
    $this->post = $post;

    $this->cashId = $accountId('1101');
});

it('rejects unauthenticated reporting endpoints', function () {
    $this->getJson('/api/v1/spa/reports/trial-balance?as_of=2026-04-30')->assertStatus(401);
    $this->getJson('/api/v1/spa/reports/balance-sheet?as_of=2026-04-30')->assertStatus(401);
    $this->getJson('/api/v1/spa/reports/income-statement?period_start=2026-04-01&period_end=2026-04-30')
        ->assertStatus(401);
});

it('returns trial balance via SPA endpoint', function () {
    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/reports/trial-balance?as_of=2026-04-30');

    $res->assertOk()
        ->assertJsonPath('data.total_debit', '1700000.00')
        ->assertJsonPath('data.total_credit', '1700000.00')
        ->assertJsonPath('meta.entity_id', $this->entity->id);
});

it('returns income statement via SPA endpoint', function () {
    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/reports/income-statement?period_start=2026-04-01&period_end=2026-04-30');

    $res->assertOk()
        ->assertJsonPath('meta.entity_id', $this->entity->id);
    expect($res->json('data'))->toBeArray();
});

it('returns balance sheet via SPA endpoint', function () {
    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/reports/balance-sheet?as_of=2026-04-30');

    $res->assertOk()
        ->assertJsonPath('meta.entity_id', $this->entity->id);
    expect($res->json('data'))->toBeArray();
});

it('excludes fiscal journals by default and returns a separate fiscal balance sheet when requested', function () {
    ($this->post)('2026-04-20', [['1101', '3000000', '0'], ['4101', '0', '3000000']], Journal::MODE_FISCAL);

    $internal = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/reports/trial-balance?as_of=2026-04-30');
    $internal->assertJsonPath('data.total_debit', '1700000.00')
        ->assertJsonMissingPath('data.fiscal');

    $withFiscal = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/reports/balance-sheet?as_of=2026-04-30&show_fiscal=1');
    $withFiscal->assertOk()
        ->assertJsonPath('data.fiscal.balanced', true)
        ->assertJsonPath('data.fiscal.assets.total', '3000000.00')
        ->assertJsonPath('data.fiscal.equity.net_income_ytd', '3000000.00');
});

it('returns general ledger drill-down via SPA endpoint', function () {
    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson(
            '/api/v1/spa/reports/general-ledger?account_id='.$this->cashId
            .'&period_start=2026-04-01&period_end=2026-04-30'
        );

    $res->assertOk()
        ->assertJsonPath('meta.entity_id', $this->entity->id);
    expect($res->json('data.lines'))->toBeArray();
});

it('rejects general ledger without required params with 422', function () {
    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/reports/general-ledger')
        ->assertStatus(422);
});

it('downloads the income statement for the chosen range as xlsx', function () {
    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->get('/api/v1/spa/reports/income-statement/export?period_start=2026-04-01&period_end=2026-04-30');

    $res->assertOk();
    expect($res->headers->get('Content-Type'))->toContain('spreadsheetml')
        ->and($res->headers->get('Content-Disposition'))->toContain('laba-rugi-internal-2026-04-01_2026-04-30.xlsx');
    $rows = readXlsxResponse($res)['Laba Rugi Intern'];
    expect(xlsxValueAfter($rows, 'Total Pendapatan'))->toEqual(500000)
        ->and(xlsxValueAfter($rows, 'Total Beban Operasional'))->toEqual(200000)
        ->and(xlsxValueAfter($rows, 'Laba Bersih'))->toEqual(300000);

    // A range that excludes the April journals exports zero.
    $empty = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->get('/api/v1/spa/reports/income-statement/export?period_start=2026-05-01&period_end=2026-05-31');
    expect(xlsxValueAfter(readXlsxResponse($empty)['Laba Rugi Intern'], 'Laba Bersih'))->toEqual(0);
});

it('downloads the income statement as pdf when format=pdf', function () {
    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->get('/api/v1/spa/reports/income-statement/export?period_start=2026-04-01&period_end=2026-04-30&format=pdf');

    $res->assertOk();
    expect($res->headers->get('Content-Type'))->toBe('application/pdf')
        ->and($res->headers->get('Content-Disposition'))->toContain('laba-rugi-internal-2026-04-01_2026-04-30.pdf')
        ->and(substr((string) $res->getContent(), 0, 5))->toBe('%PDF-');

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/reports/income-statement/export?period_start=2026-04-01&period_end=2026-04-30&format=csv')
        ->assertUnprocessable()
        ->assertJsonValidationErrors('format');
});

it('validates the range and permission for the income statement download', function () {
    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/reports/income-statement/export?period_start=2026-04-30&period_end=2026-04-01')
        ->assertUnprocessable()
        ->assertJsonValidationErrors('period_end');

    $other = User::create(['name' => 'No report', 'email' => 'norpt-'.uniqid().'@example.test', 'password_hash' => bcrypt('x')]);
    $app = RbacApp::query()->where('code', 'accounting')->firstOrFail();
    $role = Role::create(['code' => 'rpt-none-'.uniqid(), 'name' => 'None', 'is_preset' => false]);
    grantSpaPermissionsForTest($role, $app, ['journal.read']);
    $other->assignments()->create(['entity_id' => $this->entity->id, 'app_id' => $app->id, 'role_id' => $role->id]);

    $this->actingAs($other)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/reports/income-statement/export?period_start=2026-04-01&period_end=2026-04-30')
        ->assertForbidden();
});

it('downloads the trial balance, balance sheet and general ledger on screen as xlsx', function () {
    $as = fn (string $url) => $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->get($url);

    $tb = $as('/api/v1/spa/reports/trial-balance/export?as_of=2026-04-30');
    $tb->assertOk();
    expect($tb->headers->get('Content-Disposition'))->toContain('neraca-saldo-internal-2026-04-30.xlsx');
    $rows = readXlsxResponse($tb)['Neraca Saldo Intern'];
    expect(xlsxCell($rows, 1, 'Total', 2))->toEqual(1700000)
        ->and(xlsxCell($rows, 1, 'Total', 3))->toEqual(1700000);

    $bs = $as('/api/v1/spa/reports/balance-sheet/export?as_of=2026-04-30&period_start=2026-01-01');
    $bs->assertOk();
    expect($bs->headers->get('Content-Disposition'))->toContain('neraca-internal-2026-04-30.xlsx');
    $rows = readXlsxResponse($bs)['Neraca Intern'];
    expect(xlsxValueAfter($rows, 'Total Aset'))->toEqual(1300000)
        ->and(xlsxValueAfter($rows, 'Laba Bersih YTD'))->toEqual(300000)
        ->and(xlsxValueAfter($rows, 'Total Liabilitas + Ekuitas'))->toEqual(1300000);

    $gl = $as('/api/v1/spa/reports/general-ledger/export?account_id='.$this->cashId.'&period_start=2026-04-01&period_end=2026-04-30');
    $gl->assertOk();
    expect($gl->headers->get('Content-Disposition'))->toContain('buku-besar-1101-internal-2026-04-01_2026-04-30.xlsx');
    $rows = readXlsxResponse($gl)['Buku Besar Intern'];
    expect(xlsxCell($rows, 3, 'Total Periode', 4))->toEqual(1500000)
        ->and(xlsxCell($rows, 3, 'Total Periode', 5))->toEqual(200000)
        ->and(xlsxCell($rows, 3, 'Saldo Akhir', 6))->toEqual(1300000);
});

it('validates and authorizes the trial balance, balance sheet and general ledger downloads', function () {
    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/reports/trial-balance/export')
        ->assertUnprocessable()
        ->assertJsonValidationErrors('as_of');
    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/reports/balance-sheet/export?as_of=2026-04-30&format=pdf')
        ->assertUnprocessable()
        ->assertJsonValidationErrors('format');

    $other = User::create(['name' => 'No report', 'email' => 'norpt-'.uniqid().'@example.test', 'password_hash' => bcrypt('x')]);
    $app = RbacApp::query()->where('code', 'accounting')->firstOrFail();
    $role = Role::create(['code' => 'rpt-none-'.uniqid(), 'name' => 'None', 'is_preset' => false]);
    grantSpaPermissionsForTest($role, $app, ['journal.read']);
    $other->assignments()->create(['entity_id' => $this->entity->id, 'app_id' => $app->id, 'role_id' => $role->id]);

    foreach ([
        '/api/v1/spa/reports/trial-balance/export?as_of=2026-04-30',
        '/api/v1/spa/reports/balance-sheet/export?as_of=2026-04-30',
        '/api/v1/spa/reports/general-ledger/export?account_id='.$this->cashId.'&period_start=2026-04-01&period_end=2026-04-30',
        '/api/v1/spa/reports/by-source-ref/export?source_app=poso&ref_type=customer&period_start=2026-04-01&period_end=2026-04-30',
    ] as $url) {
        $this->actingAs($other)
            ->withHeader('X-Tenant-Slug', $this->entity->id)
            ->getJson($url)
            ->assertForbidden();
    }
});

it('leaves trashed posted journals out of every report', function () {
    grantSpaPermissionsForTest(
        $this->user->assignments()->first()->role,
        RbacApp::where('code', 'accounting')->firstOrFail(),
        ['dashboard.read'],
    );
    $range = 'period_start=2026-04-01&period_end=2026-04-30';
    $get = fn (string $url) => $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/'.$url)->assertOk()->json('data');
    $reports = fn (): array => [
        'trial balance' => $get('reports/trial-balance?as_of=2026-04-30'),
        'balance sheet' => $get('reports/balance-sheet?as_of=2026-04-30'),
        'income statement' => $get('reports/income-statement?'.$range),
        'general ledger lines' => $get("reports/general-ledger?account_id={$this->cashId}&{$range}"),
        'general ledger opening' => $get("reports/general-ledger?account_id={$this->cashId}&period_start=2026-05-01&period_end=2026-05-31"),
        'source ref' => $get("reports/by-source-ref?source_app=crm&ref_type=customer&{$range}"),
        'dashboard' => $get('widgets/financial-pulse?year=2026'),
        'cash flow' => json_decode(json_encode(app(CashFlowService::class)->compute($this->entity->id, '2026-04-01', '2026-04-30')), true),
        'tax' => json_decode(json_encode(app(TaxReportService::class)->compute($this->entity->id, '2026-04-01', '2026-04-30', null, Journal::MODE_INTERNAL)), true),
    ];
    $before = $reports();

    ($this->post)('2026-04-20', [['1101', '900000', '0'], ['4101', '0', '900000']]);
    $journal = Journal::where('entity_id', $this->entity->id)->whereDate('date', '2026-04-20')->firstOrFail();
    $tax = TaxCode::create([
        'entity_id' => $this->entity->id, 'code' => 'PPN-OUT', 'name' => 'PPN',
        'kind' => TaxCode::KIND_OUTPUT_VAT, 'rate' => 11,
    ]);
    $journal->entries()->update([
        'source_app' => 'crm', 'source_ref_type' => 'customer', 'source_ref_id' => 'C-1', 'tax_code_id' => $tax->id,
    ]);
    foreach ($reports() as $name => $data) {
        expect($data)->not->toEqual($before[$name], "{$name} should include the posted journal");
    }

    $journal->delete();

    foreach ($reports() as $name => $data) {
        expect($data)->toEqual($before[$name], "{$name} still counts the trashed journal");
    }
});
