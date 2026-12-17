<?php

declare(strict_types=1);

use Akunta\Audit\Models\AuditLog;
use Akunta\Rbac\Models\App as RbacApp;
use Akunta\Rbac\Models\Entity;
use Akunta\Rbac\Models\Permission;
use Akunta\Rbac\Models\Role;
use Akunta\Rbac\Models\Tenant;
use Akunta\Rbac\Models\User;
use App\Models\Account;
use App\Models\Attachment;
use App\Models\Journal;
use App\Models\JournalEntry;
use App\Models\Period;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

beforeEach(function () {
    Gate::define('journal.post', fn (?Authenticatable $u = null) => true);
    Gate::define('journal.reverse', fn (?Authenticatable $u = null) => true);

    $tenant = Tenant::create(['name' => 'SPA Tenant', 'slug' => 'spa-'.uniqid()]);
    $this->entity = Entity::create([
        'tenant_id' => $tenant->id,
        'name' => 'SPA Co',
        'workspace_settings' => [
            'bookkeeping_mode' => 'independent_books',
            'journal_number_format' => 'JU-{thn}{bln}-{incremented_number}',
        ],
    ]);

    $this->period = Period::create([
        'entity_id' => $this->entity->id,
        'name' => 'May 2026',
        'start_date' => '2026-05-01',
        'end_date' => '2026-05-31',
    ]);

    $this->cash = Account::create([
        'entity_id' => $this->entity->id,
        'code' => '1101',
        'name' => 'Kas',
        'type' => 'asset',
        'normal_balance' => 'debit',
        'is_postable' => true,
        'availability' => 'both',
    ]);
    $this->revenue = Account::create([
        'entity_id' => $this->entity->id,
        'code' => '4101',
        'name' => 'Penjualan',
        'type' => 'revenue',
        'normal_balance' => 'credit',
        'is_postable' => true,
        'availability' => 'both',
    ]);

    $this->user = User::create([
        'name' => 'SPA User',
        'email' => 'spa-'.uniqid().'@example.test',
        'password_hash' => bcrypt('secret'),
    ]);

    $app = RbacApp::create([
        'code' => 'accounting',
        'name' => 'Accounting',
        'version' => '0.1',
        'enabled' => true,
    ]);
    $role = Role::create([
        'code' => 'admin',
        'name' => 'Admin',
        'is_preset' => false,
    ]);
    $permissionIds = collect([
        'journal.read',
        'journal.create',
        'journal.update',
        'journal.delete',
        'journal.post',
        'journal.submit',
        'journal.review',
        'journal.reverse',
    ])->map(fn (string $code) => Permission::create([
        'app_id' => $app->id,
        'code' => $code,
    ])->id);
    $role->permissions()->attach($permissionIds);

    $this->user->assignments()->create([
        'entity_id' => $this->entity->id,
        'app_id' => $app->id,
        'role_id' => $role->id,
    ]);
});

it('rejects unauthenticated /api/v1/spa/journals', function () {
    $this->getJson('/api/v1/spa/journals')->assertStatus(401);
});

it('approves only selected submitted journals atomically with per-journal audit', function () {
    $make = function (string $number, string $mode = Journal::MODE_INTERNAL): Journal {
        $journal = Journal::create([
            'entity_id' => $this->entity->id,
            'period_id' => $this->period->id,
            'type' => Journal::TYPE_GENERAL,
            'journal_mode' => $mode,
            'number' => $number,
            'date' => '2026-05-04',
            'status' => Journal::STATUS_SUBMITTED,
        ]);
        JournalEntry::create(['journal_id' => $journal->id, 'line_no' => 1, 'account_id' => $this->cash->id, 'debit' => 100, 'credit' => 0]);
        JournalEntry::create(['journal_id' => $journal->id, 'line_no' => 2, 'account_id' => $this->revenue->id, 'debit' => 0, 'credit' => 100]);

        return $journal;
    };
    $intern = $make('JU-BULK-INTERN');
    $fiscal = $make('JU-BULK-FISKAL', Journal::MODE_FISCAL);
    $untouched = $make('JU-BULK-UNTOUCHED');

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals?status=submitted&for_bulk_approval=1')
        ->assertOk()
        ->assertJsonPath('meta.selected_count', 3);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/journals/approve-batch', ['journal_ids' => [$intern->id, $fiscal->id]])
        ->assertOk()
        ->assertJsonPath('data.approved_count', 2);

    expect($intern->refresh()->status)->toBe(Journal::STATUS_POSTED)
        ->and($fiscal->refresh()->status)->toBe(Journal::STATUS_POSTED)
        ->and($untouched->refresh()->status)->toBe(Journal::STATUS_SUBMITTED)
        ->and(AuditLog::query()->where('action', 'journal.post')->whereIn('resource_id', [$intern->id, $fiscal->id])->count())->toBe(2);
});

it('rejects an invalid approval batch without posting valid journals', function () {
    $valid = Journal::create([
        'entity_id' => $this->entity->id, 'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL, 'number' => 'JU-BULK-VALID',
        'date' => '2026-05-04', 'status' => Journal::STATUS_SUBMITTED,
    ]);
    $invalid = Journal::create([
        'entity_id' => $this->entity->id, 'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL, 'number' => 'JU-BULK-INVALID',
        'date' => '2026-05-04', 'status' => Journal::STATUS_SUBMITTED,
    ]);
    foreach ([$valid, $invalid] as $journal) {
        JournalEntry::create(['journal_id' => $journal->id, 'line_no' => 1, 'account_id' => $this->cash->id, 'debit' => 100, 'credit' => 0]);
        JournalEntry::create(['journal_id' => $journal->id, 'line_no' => 2, 'account_id' => $this->revenue->id, 'debit' => 0, 'credit' => $journal->id === $valid->id ? 100 : 90]);
    }

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/journals/approve-batch', ['journal_ids' => [$valid->id, $invalid->id]])
        ->assertUnprocessable();

    expect($valid->refresh()->status)->toBe(Journal::STATUS_SUBMITTED)
        ->and($invalid->refresh()->status)->toBe(Journal::STATUS_SUBMITTED)
        ->and(AuditLog::query()->where('action', 'journal.post')->whereIn('resource_id', [$valid->id, $invalid->id])->count())->toBe(0);
});

it('enforces review and post permissions and rejects cross-workspace approval', function () {
    $journal = Journal::create([
        'entity_id' => $this->entity->id, 'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL, 'number' => 'JU-BULK-PERM',
        'date' => '2026-05-04', 'status' => Journal::STATUS_SUBMITTED,
    ]);
    $other = Entity::create(['tenant_id' => $this->entity->tenant_id, 'name' => 'Other workspace']);
    $otherPeriod = Period::create([
        'entity_id' => $other->id, 'name' => 'May 2026',
        'start_date' => '2026-05-01', 'end_date' => '2026-05-31',
    ]);
    $foreign = Journal::create([
        'entity_id' => $other->id, 'period_id' => $otherPeriod->id, 'type' => Journal::TYPE_GENERAL,
        'number' => 'JU-BULK-FOREIGN', 'date' => '2026-05-04',
        'status' => Journal::STATUS_SUBMITTED,
    ]);
    $url = '/api/v1/spa/journals/approve-batch';

    $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson($url, ['journal_ids' => [$journal->id, $foreign->id]])->assertUnprocessable();

    $role = $this->user->assignments()->first()->role;
    $role->update(['code' => 'journal-reviewer']);
    $reviewPermission = Permission::query()->where('code', 'journal.review')->firstOrFail();
    $role->permissions()->detach($reviewPermission->id);
    $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson($url, ['journal_ids' => [$journal->id]])->assertForbidden();
    $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals?status=submitted&for_bulk_approval=1')->assertForbidden();

    expect($journal->refresh()->status)->toBe(Journal::STATUS_SUBMITTED);
});

it('denies bulk approval to a fiscal inspector even with legacy post grants', function () {
    $this->user->assignments()->first()->role->update(['code' => 'inspector']);
    $journal = Journal::create([
        'entity_id' => $this->entity->id, 'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL, 'journal_mode' => Journal::MODE_FISCAL,
        'number' => 'JU-BULK-INSPECTOR', 'date' => '2026-05-04',
        'status' => Journal::STATUS_SUBMITTED,
    ]);

    $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals?journal_mode=fiscal&status=submitted&for_bulk_approval=1')
        ->assertForbidden();
    $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/journals/approve-batch', ['journal_ids' => [$journal->id]])
        ->assertForbidden();
});

it('summarizes one image, one document, and multiple journal attachments without exposing them to unauthorized roles', function () {
    Storage::fake('local');
    Storage::disk('local')->put('attachments/receipt.webp', 'image');
    Storage::disk('local')->put('attachments/thumb.webp', 'thumbnail');
    $journals = collect(['IMAGE', 'DOCUMENT', 'MULTIPLE'])->mapWithKeys(function (string $suffix): array {
        $journal = Journal::create([
            'entity_id' => $this->entity->id, 'period_id' => $this->period->id,
            'type' => Journal::TYPE_GENERAL, 'number' => 'JU-ATTACH-'.$suffix,
            'date' => '2026-05-04', 'status' => Journal::STATUS_DRAFT,
        ]);

        return [$suffix => $journal];
    });
    foreach ([['IMAGE', 'receipt.webp', 'image/webp', 'attachments/receipt.webp'], ['DOCUMENT', 'invoice.pdf', 'application/pdf', 'attachments/invoice.pdf'], ['MULTIPLE', 'first.pdf', 'application/pdf', 'attachments/first.pdf'], ['MULTIPLE', 'second.pdf', 'application/pdf', 'attachments/second.pdf']] as [$key, $filename, $mime, $path]) {
        Attachment::create([
            'entity_id' => $this->entity->id, 'attachable_type' => Journal::class,
            'attachable_id' => $journals[$key]->id, 'filename' => $filename,
            'mime_type' => $mime, 'size_bytes' => 10, 'disk' => 'local', 'path' => $path,
            'metadata' => $key === 'IMAGE' ? ['thumbnail' => ['path' => 'attachments/thumb.webp']] : null,
        ]);
    }

    $result = $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals')->assertOk()->json('data');
    $byId = collect($result)->keyBy('id');
    expect($byId[$journals['IMAGE']->id]['attachment_count'])->toBe(1)
        ->and($byId[$journals['IMAGE']->id]['attachment_thumbnail_url'])->toBeString()
        ->and($byId[$journals['DOCUMENT']->id]['attachment_count'])->toBe(1)
        ->and($byId[$journals['DOCUMENT']->id]['attachment_thumbnail_url'])->toBeNull()
        ->and($byId[$journals['MULTIPLE']->id]['attachment_count'])->toBe(2)
        ->and($byId[$journals['MULTIPLE']->id]['attachment_thumbnail_url'])->toBeNull();

    $this->user->assignments()->first()->role->update(['code' => 'journal-reader']);
    $restricted = $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals')->assertOk()->json('data');
    expect(collect($restricted)->pluck('attachment_count')->unique()->all())->toBe([0]);
});

it('lists journals scoped to the tenant', function () {
    Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'number' => 'JU-2026-05-001',
        'date' => '2026-05-04',
        'memo' => 'List test',
        'status' => Journal::STATUS_DRAFT,
    ]);

    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals');

    $res->assertOk()
        ->assertJsonPath('data.0.number', 'JU-2026-05-001')
        ->assertJsonPath('data.0.journal_mode', 'internal')
        ->assertJsonPath('meta.total', 1)
        ->assertJsonPath('meta.status_counts.draft', 1)
        ->assertJsonPath('meta.status_counts.submitted', 0);
});

it('sorts the scoped journal list before paginating and falls back for invalid sort input', function () {
    $otherTenant = Tenant::create(['name' => 'Other Tenant', 'slug' => 'other-'.uniqid()]);
    $otherEntity = Entity::create(['tenant_id' => $otherTenant->id, 'name' => 'Other Workspace']);
    $otherPeriod = Period::create([
        'entity_id' => $otherEntity->id,
        'name' => 'May 2026',
        'start_date' => '2026-05-01',
        'end_date' => '2026-05-31',
    ]);

    Journal::create([
        'entity_id' => $otherEntity->id,
        'period_id' => $otherPeriod->id,
        'type' => Journal::TYPE_GENERAL,
        'number' => 'JU-OTHER-TENANT',
        'date' => '2026-05-07',
        'status' => Journal::STATUS_DRAFT,
    ]);

    foreach ([20, 9, 100, 3, 11, 200] as $index => $amount) {
        $journal = Journal::create([
            'entity_id' => $this->entity->id,
            'period_id' => $this->period->id,
            'type' => Journal::TYPE_GENERAL,
            'number' => "JU-SORT-{$amount}",
            'date' => '2026-05-0'.($index + 1),
            'status' => Journal::STATUS_DRAFT,
        ]);
        JournalEntry::create([
            'journal_id' => $journal->id,
            'line_no' => 1,
            'account_id' => $this->cash->id,
            'debit' => $amount,
            'credit' => 0,
        ]);
        JournalEntry::create([
            'journal_id' => $journal->id,
            'line_no' => 2,
            'account_id' => $this->revenue->id,
            'debit' => 0,
            'credit' => $amount,
        ]);
    }

    $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id);
    $url = '/api/v1/spa/journals?per_page=5';
    $numbers = fn (string $query) => array_column(
        $this->getJson($url.$query)->assertOk()->assertJsonPath('meta.total', 6)->json('data'),
        'number',
    );

    expect($numbers('&sort=total&direction=asc'))
        ->toBe(['JU-SORT-3', 'JU-SORT-9', 'JU-SORT-11', 'JU-SORT-20', 'JU-SORT-100'])
        ->and($numbers('&sort=total&direction=asc&page=2'))->toBe(['JU-SORT-200'])
        ->and($numbers('&sort=total&direction=desc'))
        ->toBe(['JU-SORT-200', 'JU-SORT-100', 'JU-SORT-20', 'JU-SORT-11', 'JU-SORT-9']);

    $default = ['JU-SORT-200', 'JU-SORT-11', 'JU-SORT-3', 'JU-SORT-100', 'JU-SORT-9'];
    expect($numbers(''))->toBe($default)
        ->and($numbers('&sort=unknown&direction=asc'))->toBe($default)
        ->and($numbers('&sort=total&direction=unknown'))->toBe($default)
        ->and($numbers('&sort[]=total&direction[]=asc'))->toBe($default);
});

it('filters journals by period, account, type, and date range', function () {
    $createJournal = function (string $number, string $date, string $type, Account $account): Journal {
        $journal = Journal::create([
            'entity_id' => $this->entity->id,
            'period_id' => $this->period->id,
            'type' => $type,
            'journal_mode' => Journal::MODE_INTERNAL,
            'number' => $number,
            'date' => $date,
            'memo' => 'Filter test',
            'status' => Journal::STATUS_DRAFT,
        ]);
        JournalEntry::create([
            'journal_id' => $journal->id,
            'line_no' => 1,
            'account_id' => $account->id,
            'debit' => 100,
            'credit' => 0,
        ]);

        return $journal;
    };

    $match = $createJournal('JU-FILTER-MATCH', '2026-05-12', Journal::TYPE_GENERAL, $this->cash);
    $createJournal('JU-FILTER-ACCOUNT', '2026-05-12', Journal::TYPE_GENERAL, $this->revenue);
    $createJournal('JU-FILTER-DATE', '2026-05-29', Journal::TYPE_GENERAL, $this->cash);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals?journal_mode=internal&period_id='.$this->period->id
            .'&account_id='.$this->cash->id.'&type='.Journal::TYPE_GENERAL
            .'&date_from=2026-05-10&date_to=2026-05-20')
        ->assertOk()
        ->assertJsonPath('meta.total', 1)
        ->assertJsonPath('data.0.id', $match->id);
});

it('previews the next journal number for the selected date and mode', function () {
    Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-202605-4',
        'date' => '2026-05-04',
        'memo' => 'Existing journal',
        'status' => Journal::STATUS_DRAFT,
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals/next-number?date=2026-05-04&journal_mode=internal')
        ->assertOk()
        ->assertJsonPath('data.number', 'JU-202605-5');
});

it('uses the configured number formats for the workspace', function () {
    $this->entity->update([
        'workspace_settings' => [
            'journal_number_format' => 'JP/{thn}{bln}/{incremented_number}',
            'transaction_number_format' => 'JR-{thn}{bln}-{incremented_number}',
        ],
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals/next-number?date=2026-05-04&journal_mode=internal')
        ->assertOk()
        ->assertJsonPath('data.number', 'JP/202605/1');

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals/next-transaction-code?date=2026-05-04')
        ->assertOk()
        ->assertJsonPath('data.transaction_code', 'JR-202605-1');
});

it('uses entity-scoped increment starts without moving backward from existing numbers', function () {
    $this->entity->update([
        'workspace_settings' => [
            'journal_number_formats' => ['general' => 'J/{numbering}'],
            'journal_number_starts' => ['general' => 500],
            'transaction_number_format' => 'T/{numbering}',
            'transaction_number_start' => 900,
        ],
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals/next-number?date=2026-05-04&journal_mode=internal')
        ->assertOk()
        ->assertJsonPath('data.number', 'J/500');

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals/next-transaction-code?date=2026-05-04')
        ->assertOk()
        ->assertJsonPath('data.transaction_code', 'T/900');

    Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'J/700',
        'date' => '2026-05-04',
        'memo' => 'Existing higher sequence',
        'status' => Journal::STATUS_DRAFT,
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals/next-number?date=2026-05-04&journal_mode=internal')
        ->assertOk()
        ->assertJsonPath('data.number', 'J/701');
});

it('creates a balanced draft journal via SPA endpoint', function () {
    $payload = [
        'transaction_code' => 'TRX-2026-05-010',
        'reference' => 'INV-2026-05-010',
        'date' => '2026-05-04',
        'memo' => 'Pembelian persediaan',
        'entries_debit' => [
            ['account_id' => $this->cash->id, 'amount' => '100000', 'memo' => 'Kas masuk'],
        ],
        'entries_credit' => [
            ['account_id' => $this->revenue->id, 'amount' => '100000', 'memo' => 'Penjualan'],
        ],
    ];

    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/journals', $payload);

    $res->assertCreated()
        ->assertJsonPath('data.number', 'JU-202605-1')
        ->assertJsonPath('data.transaction_code', 'TRX-2026-05-010')
        ->assertJsonPath('data.reference', 'INV-2026-05-010')
        ->assertJsonPath('data.journal_mode', 'internal')
        ->assertJsonPath('data.status', 'draft')
        ->assertJsonPath('data.audit_trail.0.action', 'journal.created')
        ->assertJsonPath('data.audit_trail.0.actor_name', 'SPA User')
        ->assertJsonCount(1, 'data.entries_debit')
        ->assertJsonCount(1, 'data.entries_credit');

    expect(Journal::where('number', 'JU-202605-1')
        ->where('reference', 'INV-2026-05-010')
        ->exists())->toBeTrue()
        ->and(AuditLog::query()
            ->where('action', 'journal.created')
            ->where('resource_type', Journal::class)
            ->where('actor_user_id', $this->user->id)
            ->exists())->toBeTrue();
});

it('generates a fiscal journal number with the fiscal prefix', function () {
    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/journals', [
            'transaction_code' => 'TRX-2026-05-011',
            'journal_mode' => Journal::MODE_FISCAL,
            'date' => '2026-05-05',
            'memo' => 'Jurnal fiskal',
            'entries_debit' => [
                ['account_id' => $this->cash->id, 'amount' => '25000', 'memo' => null],
            ],
            'entries_credit' => [
                ['account_id' => $this->revenue->id, 'amount' => '25000', 'memo' => null],
            ],
        ]);

    $res->assertCreated()
        ->assertJsonPath('data.number', 'JU-202605-1')
        ->assertJsonPath('data.journal_mode', 'fiscal');
    expect(Journal::where('number', 'JU-202605-1')->value('journal_mode'))
        ->toBe(Journal::MODE_FISCAL);
});

it('creates paired intern and fiscal drafts for the combined input mode', function () {
    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/journals', [
            'journal_mode' => 'both',
            'date' => '2026-05-12',
            'memo' => 'Pembelian dicatat untuk kedua buku',
            'transaction_code' => 'TRX-DUAL-001',
            'entries_debit' => [['account_id' => $this->cash->id, 'amount' => '100']],
            'entries_credit' => [['account_id' => $this->revenue->id, 'amount' => '100']],
        ])
        ->assertCreated()
        ->assertJsonPath('data.journal_mode', Journal::MODE_INTERNAL)
        ->assertJsonPath('data.transaction_code', 'TRX-DUAL-001')
        ->assertJsonPath('data.paired_journal.journal_mode', Journal::MODE_FISCAL)
        ->assertJsonPath('data.paired_journal.transaction_code', 'TRX-DUAL-001');

    $groupId = $res->json('data.input_group_id');
    expect($groupId)->not->toBeNull()
        ->and(Journal::where('input_group_id', $groupId)->count())->toBe(2)
        ->and(Journal::where('input_group_id', $groupId)->pluck('journal_mode')->sort()->values()->all())
        ->toBe([Journal::MODE_FISCAL, Journal::MODE_INTERNAL]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/journals/'.$res->json('data.id'))
        ->assertOk()
        ->assertJsonPath('data.journal_mode', Journal::MODE_INTERNAL)
        ->assertJsonPath('data.combined_input', true);
});

it('maps existing attachment records to a newly created fiscal pair using the same stored object', function () {
    $journal = Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-202605-060',
        'date' => '2026-05-16',
        'memo' => 'Jurnal dengan bukti',
        'status' => Journal::STATUS_DRAFT,
    ]);
    JournalEntry::create([
        'journal_id' => $journal->id, 'line_no' => 1,
        'account_id' => $this->cash->id, 'debit' => 100, 'credit' => 0,
    ]);
    JournalEntry::create([
        'journal_id' => $journal->id, 'line_no' => 2,
        'account_id' => $this->revenue->id, 'debit' => 0, 'credit' => 100,
    ]);
    $attachment = Attachment::create([
        'attachable_type' => Journal::class,
        'attachable_id' => $journal->id,
        'entity_id' => $this->entity->id,
        'filename' => 'bukti.pdf',
        'mime_type' => 'application/pdf',
        'size_bytes' => 123,
        'disk' => 'local',
        'path' => 'attachments/shared/bukti.pdf',
        'checksum_sha256' => str_repeat('a', 64),
        'uploaded_by' => $this->user->id,
    ]);

    $updated = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->patchJson("/api/v1/spa/journals/{$journal->id}", [
            'journal_mode' => 'both',
            'type' => Journal::TYPE_GENERAL,
            'date' => '2026-05-16',
            'memo' => 'Jurnal dengan bukti',
            'entries_debit' => [['account_id' => $this->cash->id, 'amount' => '100']],
            'entries_credit' => [['account_id' => $this->revenue->id, 'amount' => '100']],
        ])
        ->assertOk()
        ->assertJsonPath('data.paired_journal.journal_mode', Journal::MODE_FISCAL);

    $pairedAttachment = Attachment::query()
        ->where('attachable_type', Journal::class)
        ->where('attachable_id', $updated->json('data.paired_journal.id'))
        ->sole();

    expect($pairedAttachment->id)->not->toBe($attachment->id)
        ->and($pairedAttachment->filename)->toBe($attachment->filename)
        ->and($pairedAttachment->path)->toBe($attachment->path)
        ->and(Attachment::where('attachable_id', $journal->id)->count())->toBe(1);
});

it('allows an admin to edit a submitted journal mode and send it for revision', function () {
    $journal = Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-202605-050',
        'date' => '2026-05-14',
        'memo' => 'Review journal',
        'status' => Journal::STATUS_SUBMITTED,
    ]);
    JournalEntry::create([
        'journal_id' => $journal->id, 'line_no' => 1,
        'account_id' => $this->cash->id, 'debit' => 100, 'credit' => 0,
    ]);
    JournalEntry::create([
        'journal_id' => $journal->id, 'line_no' => 2,
        'account_id' => $this->revenue->id, 'debit' => 0, 'credit' => 100,
    ]);

    $payload = [
        'journal_mode' => 'both',
        'type' => Journal::TYPE_GENERAL,
        'date' => '2026-05-14',
        'memo' => 'Review journal diperbarui',
        'entries_debit' => [['account_id' => $this->cash->id, 'amount' => '100']],
        'entries_credit' => [['account_id' => $this->revenue->id, 'amount' => '100']],
    ];

    $updated = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->patchJson("/api/v1/spa/journals/{$journal->id}", $payload)
        ->assertOk()
        ->assertJsonPath('data.journal_mode', Journal::MODE_INTERNAL)
        ->assertJsonPath('data.paired_journal.journal_mode', Journal::MODE_FISCAL);

    expect($updated->json('data.paired_journal.status'))->toBe(Journal::STATUS_SUBMITTED)
        ->and(Journal::where('input_group_id', $updated->json('data.input_group_id'))->count())->toBe(2);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/journals/{$journal->id}/reject", ['note' => 'Lengkapi bukti transaksi.'])
        ->assertOk()
        ->assertJsonPath('data.status', Journal::STATUS_REJECTED)
        ->assertJsonPath('data.review_note', 'Lengkapi bukti transaksi.');
});

function createJournalForSpaRevision(Entity $entity, Period $period, string $mode, string $status = Journal::STATUS_SUBMITTED): Journal
{
    return Journal::create([
        'entity_id' => $entity->id, 'period_id' => $period->id,
        'journal_mode' => $mode, 'number' => 'JU-REVISION-'.uniqid(),
        'date' => '2026-05-14', 'memo' => 'Memo saat review', 'status' => $status,
    ]);
}

it('lets an operator resubmit after changing journal content or attachments', function (string $change, string $mode) {
    Storage::fake(config('filesystems.default'));
    $journal = createJournalForSpaRevision($this->entity, $this->period, $mode);
    $group = (string) Str::ulid();
    $journal->update(['input_group_id' => $group]);
    $otherMode = $mode === Journal::MODE_INTERNAL ? Journal::MODE_FISCAL : Journal::MODE_INTERNAL;
    $paired = createJournalForSpaRevision($this->entity, $this->period, $otherMode, Journal::STATUS_REJECTED);
    $paired->update(['input_group_id' => $group]);
    $journal->entries()->createMany([
        ['line_no' => 1, 'account_id' => $this->cash->id, 'debit' => 100, 'credit' => 0],
        ['line_no' => 2, 'account_id' => $this->revenue->id, 'debit' => 0, 'credit' => 100],
    ]);
    $url = "/api/v1/spa/journals/{$journal->id}";
    $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id);
    $upload = fn () => $this->post('/api/v1/spa/attachments', [
        'attachable_type' => Journal::class,
        'attachable_id' => $journal->id,
        'file' => UploadedFile::fake()->create('bukti.pdf', 1, 'application/pdf'),
    ], ['Accept' => 'application/json'])->assertCreated();
    $remove = $change === 'remove attachment' ? $upload()->json('data.id') : null;

    $this->postJson("{$url}/reject", ['note' => 'Mohon perbarui data.'])->assertOk();
    $this->postJson("{$url}/post")->assertUnprocessable()->assertJsonValidationErrors('post');
    $this->user->assignments()->first()->role->update(['code' => 'operator']);
    $this->postJson("{$url}/submit")->assertUnprocessable()->assertJsonValidationErrors('submit');

    $payload = [
        'date' => '2026-05-14', 'memo' => 'Memo saat review',
        'entries_debit' => [['account_id' => $this->cash->id, 'amount' => '100.00']],
        'entries_credit' => [['account_id' => $this->revenue->id, 'amount' => 100]],
    ];
    $this->patchJson($url, $payload)->assertOk()->assertJsonPath('data.status', Journal::STATUS_REJECTED);
    $this->postJson("{$url}/submit")->assertUnprocessable()->assertJsonValidationErrors('submit');

    if ($change === 'metadata') {
        $this->patchJson($url, [...$payload, 'reference' => 'INV-REVISI'])->assertOk();
        $this->patchJson($url, $payload)->assertOk();
        $this->postJson("{$url}/submit")->assertUnprocessable()->assertJsonValidationErrors('submit');
        $this->patchJson($url, [...$payload, 'reference' => 'INV-REVISI'])->assertOk();
    } elseif ($change === 'debit' || $change === 'credit') {
        $account = $this->cash->replicate()->fill(['code' => '1202']);
        $account->save();
        $payload['entries_'.$change][0]['account_id'] = $account->id;
        $this->patchJson($url, $payload)->assertOk();
    } elseif ($remove) {
        $this->deleteJson("/api/v1/spa/attachments/{$remove}")->assertNoContent();
    } else {
        $temporary = $upload()->json('data.id');
        $this->deleteJson("/api/v1/spa/attachments/{$temporary}")->assertNoContent();
        $this->postJson("{$url}/submit")->assertUnprocessable()->assertJsonValidationErrors('submit');
        $upload();
    }

    $this->postJson("{$url}/submit")->assertOk()
        ->assertJsonPath('data.status', Journal::STATUS_SUBMITTED)
        ->assertJsonPath('data.review_note', null)
        ->assertJsonPath('data.posted_at', null);
    $this->postJson("{$url}/submit")->assertUnprocessable();
    expect($journal->refresh()->reviewed_at)->toBeNull()
        ->and($paired->refresh()->status)->toBe(Journal::STATUS_REJECTED)
        ->and(AuditLog::where('action', 'journal.submit')->where('resource_id', $journal->id)->sole()->metadata['status_from'])
        ->toBe(Journal::STATUS_REJECTED);
})->with([
    ['metadata', Journal::MODE_INTERNAL],
    ['debit', Journal::MODE_FISCAL],
    ['credit', Journal::MODE_INTERNAL],
    ['upload attachment', Journal::MODE_FISCAL],
    ['remove attachment', Journal::MODE_INTERNAL],
]);

it('recognizes real edits saved after a legacy revision request', function () {
    $journal = createJournalForSpaRevision($this->entity, $this->period, Journal::MODE_INTERNAL, Journal::STATUS_REJECTED);
    $journal->update(['reviewed_at' => now()->subDay(), 'review_note' => 'Perbarui memo.']);
    AuditLog::create([
        'entity_id' => $this->entity->id, 'resource_type' => Journal::class, 'resource_id' => $journal->id,
        'action' => 'journal.reject', 'metadata' => ['note' => 'Perbarui memo.'], 'created_at' => $journal->reviewed_at,
    ]);
    $journal->entries()->createMany([
        ['line_no' => 1, 'account_id' => $this->cash->id, 'debit' => 100, 'credit' => 0],
        ['line_no' => 2, 'account_id' => $this->revenue->id, 'debit' => 0, 'credit' => 100],
    ]);
    $url = "/api/v1/spa/journals/{$journal->id}";
    $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id);
    $payload = [
        'date' => '2026-05-14', 'memo' => 'Memo saat review',
        'entries_debit' => [['account_id' => $this->cash->id, 'amount' => '100']],
        'entries_credit' => [['account_id' => $this->revenue->id, 'amount' => '100']],
    ];
    $this->patchJson($url, $payload)->assertOk();
    $this->postJson("{$url}/submit")->assertUnprocessable()->assertJsonValidationErrors('submit');
    $this->patchJson($url, [...$payload, 'memo' => 'Memo sudah diperbaiki'])->assertOk();
    $this->postJson("{$url}/submit")->assertOk()->assertJsonPath('data.status', Journal::STATUS_SUBMITTED);

    $this->postJson("{$url}/reject", ['note' => 'Revisi kedua.'])->assertOk();
    $this->postJson("{$url}/submit")->assertUnprocessable()->assertJsonValidationErrors('submit');
    $this->postJson("{$url}/cancel-review")->assertUnprocessable();
});

it('enforces workspace, role grants and open periods on revision actions', function () {
    $journal = createJournalForSpaRevision($this->entity, $this->period, Journal::MODE_FISCAL, Journal::STATUS_REJECTED);
    $url = "/api/v1/spa/journals/{$journal->id}";
    $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id);
    $role = $this->user->assignments()->first()->role;
    $role->update(['code' => 'revision-editor']);
    $permissions = Permission::whereIn('code', ['journal.submit', 'journal.delete'])->pluck('id');

    $role->permissions()->detach($permissions);
    $this->postJson("{$url}/submit")->assertForbidden();
    $this->deleteJson($url)->assertForbidden();

    $role->permissions()->attach($permissions);
    $this->period->update(['status' => Period::STATUS_CLOSED]);
    $this->postJson("{$url}/submit")->assertUnprocessable()->assertJsonValidationErrors('period');
    $this->deleteJson($url)->assertUnprocessable()->assertJsonValidationErrors('period');
    $this->period->update(['status' => Period::STATUS_OPEN]);
    $this->postJson("{$url}/submit")->assertUnprocessable()->assertJsonValidationErrors('submit');

    $other = Entity::create(['tenant_id' => $this->entity->tenant_id, 'name' => 'Other workspace']);
    $this->user->assignments()->create([
        'entity_id' => $other->id,
        'app_id' => $this->user->assignments()->first()->app_id,
        'role_id' => $role->id,
    ]);
    $this->withHeader('X-Tenant-Slug', $other->id);
    $this->postJson("{$url}/submit")->assertNotFound();
    $this->deleteJson($url)->assertNotFound();

    $this->withHeader('X-Tenant-Slug', $this->entity->id);
    $role->update(['code' => 'inspector']);
    $this->getJson($url)->assertOk();
    $this->postJson("{$url}/submit")->assertForbidden();
    $this->deleteJson($url)->assertForbidden();

    $role->update(['code' => 'revision-editor']);
    $this->deleteJson($url)->assertNoContent();
});

it('allows a submitter to cancel review and records the status transition', function () {
    $journal = Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-202605-051',
        'date' => '2026-05-15',
        'memo' => 'Cancel review test',
        'status' => Journal::STATUS_SUBMITTED,
    ]);
    JournalEntry::create([
        'journal_id' => $journal->id, 'line_no' => 1,
        'account_id' => $this->cash->id, 'debit' => 100, 'credit' => 0,
    ]);
    JournalEntry::create([
        'journal_id' => $journal->id, 'line_no' => 2,
        'account_id' => $this->revenue->id, 'debit' => 0, 'credit' => 100,
    ]);

    $response = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/journals/{$journal->id}/cancel-review");

    $response->assertOk()
        ->assertJsonPath('data.status', Journal::STATUS_DRAFT)
        ->assertJsonPath('data.audit_trail.0.action', 'journal.cancel_review')
        ->assertJsonPath('data.audit_trail.0.status_from', Journal::STATUS_SUBMITTED)
        ->assertJsonPath('data.audit_trail.0.status_to', Journal::STATUS_DRAFT);

    $audit = AuditLog::query()
        ->where('resource_id', $journal->id)
        ->where('action', 'journal.cancel_review')
        ->firstOrFail();

    expect($audit->metadata['status_from'])->toBe(Journal::STATUS_SUBMITTED);
});

it('lets an operator trash draft or rejected journals and restore them as draft', function (string $status) {
    $this->user->assignments()->first()->role->update(['code' => 'operator']);
    $submitted = Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-202605-051',
        'date' => '2026-05-15',
        'memo' => 'Active submitted journal',
        'status' => Journal::STATUS_SUBMITTED,
    ]);

    $journal = Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-202605-052',
        'date' => '2026-05-16',
        'memo' => 'Trash workflow test',
        'status' => $status,
    ]);

    $request = fn (string $method, string $url) => $this->actingAs($this->user)
        ->withHeaders(['X-Tenant-Slug' => $this->entity->id, 'Accept' => 'application/json'])
        ->{$method}($url);

    $request('delete', "/api/v1/spa/journals/{$journal->id}")->assertNoContent();
    $request('delete', "/api/v1/spa/journals/{$submitted->id}")->assertUnprocessable();

    expect(Journal::find($journal->id))->toBeNull()
        ->and(Journal::withTrashed()->find($journal->id)?->trashed())->toBeTrue();

    $request('get', '/api/v1/spa/journals?status=draft')
        ->assertOk()
        ->assertJsonPath('meta.total', 0);

    $request('get', '/api/v1/spa/journals?status=trashed')
        ->assertOk()
        ->assertJsonPath('meta.total', 1)
        ->assertJsonPath('meta.status_counts.submitted', 1)
        ->assertJsonPath('meta.status_counts.draft', 0)
        ->assertJsonPath('data.0.number', 'JU-202605-052')
        ->assertJsonPath('data.0.status', $status);

    $request('post', "/api/v1/spa/journals/{$journal->id}/restore")
        ->assertOk()
        ->assertJsonPath('data.status', Journal::STATUS_DRAFT);

    expect(Journal::find($journal->id))->not->toBeNull()
        ->and(Journal::find($journal->id)?->status)->toBe(Journal::STATUS_DRAFT)
        ->and(AuditLog::where('action', 'journal.trash')->where('resource_id', $journal->id)->sole()->metadata['status_from'])->toBe($status)
        ->and(AuditLog::where('action', 'journal.restore')->where('resource_id', $journal->id)->sole()->metadata['status_from'])->toBe($status);
})->with([Journal::STATUS_DRAFT, Journal::STATUS_REJECTED]);

it('skips numbers still held by trashed journals when creating a new journal', function () {
    foreach ([3, 4] as $sequence) {
        Journal::create([
            'entity_id' => $this->entity->id,
            'period_id' => $this->period->id,
            'type' => Journal::TYPE_GENERAL,
            'journal_mode' => Journal::MODE_INTERNAL,
            'number' => "JU-202605-{$sequence}",
            'transaction_code' => "TRX/26/5/{$sequence}",
            'date' => '2026-05-04',
            'memo' => "Journal {$sequence}",
            'status' => Journal::STATUS_DRAFT,
        ]);
    }
    Journal::where('number', 'JU-202605-4')->firstOrFail()->delete();

    $request = fn (string $method, string $url, array $data = []) => $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->{$method}($url, $data);

    $request('getJson', '/api/v1/spa/journals/next-number?date=2026-05-04&journal_mode=internal')
        ->assertOk()
        ->assertJsonPath('data.number', 'JU-202605-5');

    $this->entity->update(['workspace_settings' => array_merge($this->entity->workspace_settings, [
        'transaction_number_format' => 'TRX/{tahun}/{bulan}/{numbering}',
    ])]);

    $request('postJson', '/api/v1/spa/journals', [
        'date' => '2026-05-04',
        'memo' => 'After trashing the latest journal',
        'entries_debit' => [['account_id' => $this->cash->id, 'amount' => '1000']],
        'entries_credit' => [['account_id' => $this->revenue->id, 'amount' => '1000']],
    ])
        ->assertCreated()
        ->assertJsonPath('data.number', 'JU-202605-5')
        ->assertJsonPath('data.transaction_code', 'TRX/26/5/5');
});

it('returns a validation error instead of a server error for a duplicate journal number', function () {
    Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-202605-7',
        'date' => '2026-05-04',
        'memo' => 'Trashed journal',
        'status' => Journal::STATUS_DRAFT,
    ])->delete();

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/journals', [
            'number' => 'JU-202605-7',
            'date' => '2026-05-04',
            'memo' => 'Manual duplicate number',
            'entries_debit' => [['account_id' => $this->cash->id, 'amount' => '1000']],
            'entries_credit' => [['account_id' => $this->revenue->id, 'amount' => '1000']],
        ])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['number']);

    expect(Journal::withTrashed()->where('number', 'JU-202605-7')->count())->toBe(1);
});

it('allows a supervisor to trash a saved journal and records the audit trail', function () {
    $this->user->assignments()->first()->role->update(['code' => 'supervisor']);
    $journal = Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-202605-053',
        'date' => '2026-05-17',
        'memo' => 'Saved journal for supervisor trash',
        'status' => Journal::STATUS_POSTED,
        'posted_at' => now(),
        'posted_by' => $this->user->id,
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->deleteJson("/api/v1/spa/journals/{$journal->id}")
        ->assertNoContent();

    expect(Journal::find($journal->id))->toBeNull()
        ->and(Journal::withTrashed()->find($journal->id)?->trashed())->toBeTrue()
        ->and(AuditLog::query()
            ->where('action', 'journal.trash')
            ->where('resource_id', $journal->id)
            ->first()?->metadata['status_from'])->toBe(Journal::STATUS_POSTED);
});

it('rejects an operator from trashing a saved journal', function () {
    $this->user->assignments()->first()->role->update(['code' => 'operator']);
    $journal = Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-202605-054',
        'date' => '2026-05-18',
        'memo' => 'Saved journal for operator restriction',
        'status' => Journal::STATUS_POSTED,
        'posted_at' => now(),
        'posted_by' => $this->user->id,
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->deleteJson("/api/v1/spa/journals/{$journal->id}")
        ->assertForbidden();

    expect(Journal::find($journal->id))->not->toBeNull()
        ->and(AuditLog::query()
            ->where('action', 'journal.trash')
            ->where('resource_id', $journal->id)
            ->exists())->toBeFalse();
});

it('rejects unbalanced journal create with 422', function () {
    $payload = [
        'number' => 'JU-X',
        'date' => '2026-05-04',
        'memo' => 'Unbalanced',
        'entries_debit' => [
            ['account_id' => $this->cash->id, 'amount' => '100000', 'memo' => null],
        ],
        'entries_credit' => [
            ['account_id' => $this->revenue->id, 'amount' => '50000', 'memo' => null],
        ],
    ];

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/journals', $payload)
        ->assertStatus(422);
});

it('rejects an inactive journal account even when it is visible in suggestions', function (string $mode) {
    $this->cash->update(['is_active' => false]);

    $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/journals', [
            'journal_mode' => $mode, 'date' => '2026-05-04', 'memo' => 'Inactive account attempt',
            'entries_debit' => [['account_id' => $this->cash->id, 'amount' => '100']],
            'entries_credit' => [['account_id' => $this->revenue->id, 'amount' => '100']],
        ])->assertUnprocessable();

    expect(Journal::where('memo', 'Inactive account attempt')->exists())->toBeFalse();
})->with(['internal', 'fiscal']);

it('allows an active child account when its parent is inactive', function (string $mode) {
    $parent = Account::create([
        'entity_id' => $this->entity->id, 'code' => '1000', 'name' => 'Bank',
        'type' => 'asset', 'normal_balance' => 'debit', 'is_postable' => false,
        'is_active' => false, 'availability' => 'both',
    ]);
    $this->cash->update(['parent_account_id' => $parent->id]);

    $this->actingAs($this->user)->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/journals', [
            'journal_mode' => $mode, 'date' => '2026-05-04', 'memo' => 'Active child account',
            'entries_debit' => [['account_id' => $this->cash->id, 'amount' => '100']],
            'entries_credit' => [['account_id' => $this->revenue->id, 'amount' => '100']],
        ])->assertCreated()->assertJsonPath('data.journal_mode', $mode);
})->with(['internal', 'fiscal']);

it('rejects an account unavailable for the selected journal mode', function () {
    $this->cash->update(['availability' => 'intern']);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/journals', [
            'journal_mode' => Journal::MODE_FISCAL,
            'date' => '2026-05-04',
            'memo' => 'Fiscal journal',
            'entries_debit' => [['account_id' => $this->cash->id, 'amount' => '100']],
            'entries_credit' => [['account_id' => $this->revenue->id, 'amount' => '100']],
        ])
        ->assertStatus(422);
});

it('reverses a posted journal via SPA endpoint', function () {
    $journal = Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'number' => 'JU-2026-05-200',
        'date' => '2026-05-04',
        'memo' => 'To reverse',
        'status' => Journal::STATUS_DRAFT,
    ]);

    JournalEntry::create([
        'journal_id' => $journal->id, 'line_no' => 1,
        'account_id' => $this->cash->id, 'debit' => 50000, 'credit' => 0,
    ]);
    JournalEntry::create([
        'journal_id' => $journal->id, 'line_no' => 2,
        'account_id' => $this->revenue->id, 'debit' => 0, 'credit' => 50000,
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/journals/{$journal->id}/post", [])
        ->assertOk();

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/journals/{$journal->id}/reverse", ['reason' => 'wrong amount'])
        ->assertOk();

    expect(Journal::where('id', $journal->id)->value('status'))->toBe(Journal::STATUS_REVERSED);
    $reversalId = Journal::where('id', $journal->id)->value('reversed_by_journal_id');
    expect($reversalId)->not->toBeNull();
    expect(Journal::where('id', $reversalId)->value('type'))->toBe(Journal::TYPE_REVERSING);
});

it('replicates a journal as a fresh draft via SPA endpoint', function () {
    $source = Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'number' => 'JU-2026-05-300',
        'date' => '2026-05-04',
        'memo' => 'Source for clone',
        'reference' => 'INV-001',
        'status' => Journal::STATUS_POSTED,
        'posted_at' => now(),
        'posted_by' => $this->user->id,
    ]);
    JournalEntry::create([
        'journal_id' => $source->id, 'line_no' => 1,
        'account_id' => $this->cash->id, 'debit' => 75000, 'credit' => 0, 'memo' => 'd',
    ]);
    JournalEntry::create([
        'journal_id' => $source->id, 'line_no' => 2,
        'account_id' => $this->revenue->id, 'debit' => 0, 'credit' => 75000, 'memo' => 'c',
    ]);

    $res = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/journals/{$source->id}/replicate", []);

    $res->assertCreated()
        ->assertJsonPath('data.status', 'draft')
        ->assertJsonPath('data.memo', 'Source for clone')
        ->assertJsonPath('data.reference', 'INV-001')
        ->assertJsonCount(1, 'data.entries_debit')
        ->assertJsonCount(1, 'data.entries_credit');

    $copyId = $res->json('data.id');
    expect($copyId)->not->toBe($source->id);
    expect(Journal::find($copyId)->status)->toBe(Journal::STATUS_DRAFT);
});

it('updates and posts a draft journal', function () {
    $journal = Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL,
        'number' => 'JU-2026-05-100',
        'date' => '2026-05-04',
        'memo' => 'Pre-update',
        'status' => Journal::STATUS_DRAFT,
    ]);

    $update = [
        'number' => 'JU-2026-05-100',
        'date' => '2026-05-04',
        'memo' => 'Updated',
        'entries_debit' => [
            ['account_id' => $this->cash->id, 'amount' => '50000', 'memo' => null],
        ],
        'entries_credit' => [
            ['account_id' => $this->revenue->id, 'amount' => '50000', 'memo' => null],
        ],
    ];

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->patchJson("/api/v1/spa/journals/{$journal->id}", $update)
        ->assertOk()
        ->assertJsonPath('data.memo', 'Updated');

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/journals/{$journal->id}/post", [])
        ->assertOk()
        ->assertJsonPath('data.status', 'posted');

    expect(AuditLog::query()
        ->where('action', 'journal.updated')
        ->where('resource_id', $journal->id)
        ->first()?->metadata['snapshot']['memo'])->toBe('Updated');
});

it('allows an admin to update a posted journal and exposes its snapshot trail', function () {
    $this->user->assignments()->first()->role->update(['code' => 'admin']);
    $journal = Journal::create([
        'entity_id' => $this->entity->id, 'period_id' => $this->period->id,
        'type' => Journal::TYPE_GENERAL, 'number' => 'JU-ADMIN-1', 'date' => '2026-05-04',
        'memo' => 'Before admin edit', 'status' => Journal::STATUS_POSTED,
        'posted_at' => now(), 'posted_by' => $this->user->id,
    ]);
    JournalEntry::create(['journal_id' => $journal->id, 'line_no' => 1, 'account_id' => $this->cash->id, 'debit' => 100, 'credit' => 0]);
    JournalEntry::create(['journal_id' => $journal->id, 'line_no' => 2, 'account_id' => $this->revenue->id, 'debit' => 0, 'credit' => 100]);

    $response = $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->patchJson("/api/v1/spa/journals/{$journal->id}", [
            'date' => '2026-05-04', 'memo' => 'After admin edit',
            'entries_debit' => [['account_id' => $this->cash->id, 'amount' => '100']],
            'entries_credit' => [['account_id' => $this->revenue->id, 'amount' => '100']],
        ]);

    $response->assertOk()
        ->assertJsonPath('data.status', Journal::STATUS_POSTED)
        ->assertJsonPath('data.audit_trail.0.snapshot.memo', 'After admin edit');
    expect(AuditLog::where('action', 'journal.updated')->where('resource_id', $journal->id)->exists())->toBeTrue();
});
