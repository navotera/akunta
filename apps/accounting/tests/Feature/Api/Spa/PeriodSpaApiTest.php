<?php

declare(strict_types=1);

use Akunta\Rbac\Models\App as RbacApp;
use Akunta\Rbac\Models\Entity;
use Akunta\Rbac\Models\Role;
use Akunta\Rbac\Models\Tenant;
use Akunta\Rbac\Models\User;
use App\Models\Journal;
use App\Models\Period;

beforeEach(function () {
    $tenant = Tenant::create(['name' => 'PR', 'slug' => 'pr-'.uniqid()]);
    $this->entity = Entity::create(['tenant_id' => $tenant->id, 'name' => 'PR Co']);
    $this->user = User::create([
        'name' => 'PR',
        'email' => 'pr-'.uniqid().'@example.test',
        'password_hash' => bcrypt('x'),
    ]);
    $app = RbacApp::create(['code' => 'accounting', 'name' => 'A', 'version' => '0.1', 'enabled' => true]);
    $role = Role::create(['code' => 'pr-r-'.uniqid(), 'name' => 'R', 'is_preset' => false]);
    grantSpaPermissionsForTest($role, $app, ['period.read', 'period.create', 'period.update', 'period.delete', 'period.close']);
    $this->user->assignments()->create([
        'entity_id' => $this->entity->id, 'app_id' => $app->id, 'role_id' => $role->id,
    ]);
});

it('rejects unauthenticated periods', function () {
    $this->getJson('/api/v1/spa/periods')->assertStatus(401);
});

it('returns period journal counts for the selected book', function () {
    $period = Period::create([
        'entity_id' => $this->entity->id,
        'name' => 'Tahun 2026',
        'start_date' => '2026-01-01',
        'end_date' => '2026-12-31',
    ]);
    Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-COUNT-INTERNAL',
        'date' => '2026-03-01',
    ]);
    Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_FISCAL,
        'number' => 'JU-COUNT-FISCAL',
        'date' => '2026-03-02',
    ]);

    $this->actingAs($this->user)
        ->withSession(['ecopa.app_role' => 'admin'])
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/periods?journal_mode=internal')
        ->assertOk()
        ->assertJsonPath('data.0.id', $period->id)
        ->assertJsonPath('data.0.journals_count', 1);

    $this->actingAs($this->user)
        ->withSession(['ecopa.app_role' => 'admin'])
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/periods?journal_mode=fiscal')
        ->assertOk()
        ->assertJsonPath('data.0.id', $period->id)
        ->assertJsonPath('data.0.journals_count', 1);
});

it('explains why a period that contains journals cannot be deleted', function () {
    $period = Period::create([
        'entity_id' => $this->entity->id,
        'name' => 'Tahun 2026',
        'start_date' => '2026-01-01',
        'end_date' => '2026-12-31',
    ]);
    Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-DELETE-PERIOD',
        'date' => '2026-03-01',
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->deleteJson("/api/v1/spa/periods/{$period->id}")
        ->assertStatus(422)
        ->assertJsonPath('message', 'Periode ini berisi jurnal sehingga tidak dapat dihapus.');

    expect(Period::find($period->id))->not->toBeNull();
});

it('forces period journal counts to the Fiscal book for inspectors', function () {
    $period = Period::create([
        'entity_id' => $this->entity->id,
        'name' => 'Tahun 2026',
        'start_date' => '2026-01-01',
        'end_date' => '2026-12-31',
    ]);
    Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_INTERNAL,
        'number' => 'JU-COUNT-PRIVATE',
        'date' => '2026-03-01',
    ]);
    Journal::create([
        'entity_id' => $this->entity->id,
        'period_id' => $period->id,
        'type' => Journal::TYPE_GENERAL,
        'journal_mode' => Journal::MODE_FISCAL,
        'number' => 'JU-COUNT-INSPECTOR',
        'date' => '2026-03-02',
    ]);
    $inspectorRole = Role::create([
        'code' => 'inspector',
        'name' => 'Inspector',
        'is_preset' => true,
    ]);
    $accountingApp = RbacApp::firstOrCreate(
        ['code' => 'accounting'],
        ['name' => 'Accounting', 'version' => '1.0', 'enabled' => true],
    );
    $this->user->assignments()->create([
        'entity_id' => $this->entity->id,
        'app_id' => $accountingApp->id,
        'role_id' => $inspectorRole->id,
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->getJson('/api/v1/spa/periods?journal_mode=internal')
        ->assertOk()
        ->assertJsonPath('data.0.id', $period->id)
        ->assertJsonPath('data.0.journals_count', 1);
});

it('creates a period and rejects overlap', function () {
    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/periods', [
            'name' => 'Apr 2026',
            'start_date' => '2026-04-01',
            'end_date' => '2026-04-30',
        ])
        ->assertCreated()
        ->assertJsonPath('data.status', 'open');

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/periods', [
            'name' => 'Overlap',
            'start_date' => '2026-04-15',
            'end_date' => '2026-05-15',
        ])
        ->assertStatus(422);
});

it('rejects a new period fully contained by an existing period', function () {
    Period::create([
        'entity_id' => $this->entity->id,
        'name' => 'Tahun 2025',
        'start_date' => '2025-01-01',
        'end_date' => '2025-12-31',
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/periods', [
            'name' => 'Juli-November 2025',
            'start_date' => '2025-07-04',
            'end_date' => '2025-11-04',
        ])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['start_date']);
});

it('closes a period without drafts and reopens it', function () {
    $period = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Apr',
        'start_date' => '2026-04-01', 'end_date' => '2026-04-30',
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/periods/{$period->id}/close", [])
        ->assertOk()
        ->assertJsonPath('data.status', 'closed');

    $this->actingAs($this->user)
        ->withSession(['ecopa.app_role' => 'admin'])
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/periods/{$period->id}/reopen", ['reason' => 'Koreksi periode fixture', 'confirmed' => true])
        ->assertOk()
        ->assertJsonPath('data.status', 'open');
});

it('creates a new period as inactive while another period is active', function () {
    Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Aktif',
        'start_date' => '2026-01-01', 'end_date' => '2026-01-31',
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson('/api/v1/spa/periods', [
            'name' => 'Periode Berikutnya',
            'start_date' => '2026-02-01',
            'end_date' => '2026-02-28',
        ])
        ->assertCreated()
        ->assertJsonPath('data.status', 'inactive');
});

it('allows an admin to activate another period while the previous period has drafts', function () {
    $current = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Lama',
        'start_date' => '2026-01-01', 'end_date' => '2026-01-31',
    ]);
    $next = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Baru',
        'start_date' => '2026-02-01', 'end_date' => '2026-02-28',
        'status' => Period::STATUS_CLOSED,
    ]);
    Journal::create([
        'entity_id' => $this->entity->id, 'period_id' => $current->id,
        'type' => Journal::TYPE_GENERAL, 'number' => 'J-SWITCH-DRAFT',
        'date' => '2026-01-10', 'status' => Journal::STATUS_DRAFT,
    ]);

    $this->actingAs($this->user)
        ->withSession(['ecopa.app_role' => 'admin'])
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/periods/{$next->id}/reopen", ['reason' => 'Koreksi periode fixture', 'confirmed' => true])
        ->assertOk()
        ->assertJsonPath('data.status', 'open');

    expect($current->refresh()->status)->toBe(Period::STATUS_OPEN)
        ->and($next->refresh()->status)->toBe(Period::STATUS_OPEN);
});

it('does not allow an accountant assigned to the entity to reactivate a period', function () {
    $accountant = Role::create([
        'code' => 'accountant',
        'name' => 'Accountant',
        'is_preset' => true,
    ]);
    $this->user->assignments()->firstOrFail()->update(['role_id' => $accountant->id]);

    $current = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Lama',
        'start_date' => '2026-01-01', 'end_date' => '2026-01-31',
    ]);
    $next = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Baru',
        'start_date' => '2026-02-01', 'end_date' => '2026-02-28',
        'status' => Period::STATUS_CLOSED,
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/periods/{$next->id}/reopen", ['reason' => 'Koreksi periode fixture', 'confirmed' => true])
        ->assertForbidden();

    expect($current->refresh()->status)->toBe(Period::STATUS_OPEN)
        ->and($next->refresh()->status)->toBe(Period::STATUS_CLOSED);
});

it('allows a local admin role to switch the active period', function (string $roleCode) {
    $role = Role::create([
        'code' => $roleCode,
        'name' => str_replace('_', ' ', ucfirst($roleCode)),
        'is_preset' => true,
    ]);
    $this->user->assignments()->firstOrFail()->update(['role_id' => $role->id]);

    $current = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Lama',
        'start_date' => '2026-01-01', 'end_date' => '2026-01-31',
    ]);
    $next = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Baru',
        'start_date' => '2026-02-01', 'end_date' => '2026-02-28',
        'status' => Period::STATUS_CLOSED,
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/periods/{$next->id}/reopen", ['reason' => 'Koreksi periode fixture', 'confirmed' => true])
        ->assertOk();

    expect($current->refresh()->status)->toBe(Period::STATUS_OPEN)
        ->and($next->refresh()->status)->toBe(Period::STATUS_OPEN);
})->with(['admin', 'super_admin']);

it('allows an admin to activate multiple periods without closing earlier ones', function () {
    $first = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Pertama',
        'start_date' => '2026-01-01', 'end_date' => '2026-01-31',
    ]);
    $second = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Kedua',
        'start_date' => '2026-02-01', 'end_date' => '2026-02-28',
        'status' => Period::STATUS_CLOSED,
    ]);
    $third = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Ketiga',
        'start_date' => '2026-03-01', 'end_date' => '2026-03-31',
        'status' => Period::STATUS_CLOSED,
    ]);

    $request = fn (string $periodId) => $this->actingAs($this->user)
        ->withSession(['ecopa.app_role' => 'admin'])
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/periods/{$periodId}/reopen", ['reason' => 'Koreksi periode fixture', 'confirmed' => true]);

    $request($second->id)->assertOk();
    $request($third->id)->assertOk();

    expect($first->refresh()->status)->toBe(Period::STATUS_OPEN)
        ->and($second->refresh()->status)->toBe(Period::STATUS_OPEN)
        ->and($third->refresh()->status)->toBe(Period::STATUS_OPEN);
});

it('does not let another role switch the active period', function () {
    $current = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Lama',
        'start_date' => '2026-01-01', 'end_date' => '2026-01-31',
    ]);
    $next = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'Periode Baru',
        'start_date' => '2026-02-01', 'end_date' => '2026-02-28',
        'status' => Period::STATUS_CLOSED,
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/periods/{$next->id}/reopen", ['reason' => 'Koreksi periode fixture', 'confirmed' => true])
        ->assertForbidden();

    expect($current->refresh()->status)->toBe(Period::STATUS_OPEN)
        ->and($next->refresh()->status)->toBe(Period::STATUS_CLOSED);
});

it('blocks closing when drafts exist', function () {
    $period = Period::create([
        'entity_id' => $this->entity->id, 'name' => 'M',
        'start_date' => '2026-05-01', 'end_date' => '2026-05-31',
    ]);
    Journal::create([
        'entity_id' => $this->entity->id, 'period_id' => $period->id,
        'type' => Journal::TYPE_GENERAL, 'number' => 'J-DRAFT',
        'date' => '2026-05-10', 'status' => Journal::STATUS_DRAFT,
    ]);

    $this->actingAs($this->user)
        ->withHeader('X-Tenant-Slug', $this->entity->id)
        ->postJson("/api/v1/spa/periods/{$period->id}/close", [])
        ->assertStatus(422);
});
