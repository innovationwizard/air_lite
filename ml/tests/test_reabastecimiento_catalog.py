"""Unit tests for the catalog planner of ml/odoo_sync_reabastecimiento.py
(plan_catalog_rows) — the step that decides which Odoo products become new
Supabase rows.

Regression anchor (2026-08-20, measured in production): products without a
``default_code`` were falling into the "genuinely new" branch on EVERY hourly
run, because SKU-only matching (the 2026-08-06 identity fix) can never match a
row that has no SKU. Result: 50 inserts/hour, ``products`` at 13,806 rows for
1,614 real Odoo products, and two code-less rows ('Descuento', '88001005')
reaching the reabastecimiento table with sales velocity.

Odoo XML-RPC convention: empty fields come back as ``False``, not '' or None.
"""
from odoo_sync_reabastecimiento import (
    apply_template_names, odoo_read_all, plan_catalog_rows, plan_name_repairs,
)


def _odoo(**over):
    base = {
        'id': 9001,
        'default_code': 'SKU-1',
        'name': 'Bandeja 2P',
        'standard_price': 1.5,
        'list_price': 2.5,
        'uom_id': [1, 'Unidades'],
        'categ_id': [7, 'Bandejas'],
    }
    base.update(over)
    return base


# ── SKU matching ──────────────────────────────────────────────────────────────

def test_existing_sku_maps_and_is_not_reinserted():
    by_odoo_id, repairs, new_rows, no_sku = plan_catalog_rows(
        [_odoo()], {'SKU-1': 42}, {42: '9001'})
    assert by_odoo_id == {'9001': 42}
    assert (repairs, new_rows, no_sku) == ([], [], [])


def test_stale_stored_odoo_id_is_repaired_not_duplicated():
    by_odoo_id, repairs, new_rows, _ = plan_catalog_rows(
        [_odoo()], {'SKU-1': 42}, {42: '1234'})
    assert by_odoo_id == {'9001': 42}
    assert repairs == [(42, '9001')]
    assert new_rows == []


def test_unknown_sku_becomes_a_new_row():
    _, _, new_rows, no_sku = plan_catalog_rows([_odoo()], {}, {})
    assert no_sku == []
    assert len(new_rows) == 1
    assert new_rows[0]['sku'] == 'SKU-1'
    assert new_rows[0]['odoo_id'] == '9001'
    assert new_rows[0]['name'] == 'Bandeja 2P'


# ── The bug: code-less products ───────────────────────────────────────────────

def test_product_without_default_code_is_never_inserted():
    """Odoo returns False for an empty default_code."""
    _, _, new_rows, no_sku = plan_catalog_rows([_odoo(default_code=False)], {}, {})
    assert new_rows == []
    assert [p['id'] for p in no_sku] == [9001]


def test_empty_string_and_missing_default_code_are_also_skipped():
    records = [_odoo(id=1, default_code=''), _odoo(id=2)]
    del records[1]['default_code']
    _, _, new_rows, no_sku = plan_catalog_rows(records, {}, {})
    assert new_rows == []
    assert [p['id'] for p in no_sku] == [1, 2]


def test_second_run_over_the_same_catalog_inserts_nothing():
    """The regression itself: run 1 inserts the coded product, run 2 must be a
    no-op — including the code-less one, which is skipped both times."""
    catalog = [_odoo(id=9001, default_code='SKU-1'),
               _odoo(id=2364, default_code=False, name='Descuento ')]

    _, _, first_run, skipped = plan_catalog_rows(catalog, {}, {})
    assert [r['sku'] for r in first_run] == ['SKU-1']
    assert [p['id'] for p in skipped] == [2364]

    # after run 1, the inserted row exists with its SKU and current odoo_id
    by_sku, stored = {'SKU-1': 77}, {77: '9001'}
    by_odoo_id, repairs, second_run, skipped_again = plan_catalog_rows(catalog, by_sku, stored)
    assert second_run == []
    assert repairs == []
    assert by_odoo_id == {'9001': 77}
    assert [p['id'] for p in skipped_again] == [2364]


def test_code_less_product_never_enters_the_product_map():
    """Nothing downstream (inputs, supplier links) can reference it — that is
    what keeps 'Descuento' off Wilmer's table."""
    by_odoo_id, _, _, _ = plan_catalog_rows([_odoo(id=2364, default_code=False)], {}, {})
    assert by_odoo_id == {}


def test_template_name_replaces_the_variant_name():
    """The stored field is product.template.name. 77202024, template 9194."""
    products = [{
        'id': 6520, 'default_code': '77202024',
        'name': 'Molde P/Pie 5" Plástico ¨1/2000 Hfa',
        'product_tmpl_id': [9194, '[77202024] Molde P/Pie 5" Plástico ¨1/2000 Hfa'],
    }]
    templates = [{'id': 9194, 'name': 'MOLD  5" PIE 1/2000 (306-25)'}]
    apply_template_names(products, templates)
    assert products[0]['name'] == 'MOLD  5" PIE 1/2000 (306-25)'


def test_template_name_blank_or_missing_does_not_keep_the_variant_name():
    products = [
        {'id': 1, 'product_tmpl_id': [10, 'x'], 'name': 'from the variant'},
        {'id': 2, 'product_tmpl_id': False, 'name': 'from the variant'},
    ]
    apply_template_names(products, [{'id': 10, 'name': False}])
    assert products[0]['name'] is False
    assert products[1]['name'] is False


def test_a_read_without_a_language_does_not_send_one():
    calls = []

    def execute(model, method, *args, **kwargs):
        calls.append(kwargs)
        return []

    odoo_read_all(execute, 'stock.quant', [], ['quantity'])
    assert 'context' not in calls[0]


def test_name_repair_copies_the_ficha_title_onto_the_stored_row():
    """Wilmer, 2026-12-09: Descripción is Nombre del producto. 77202249 stayed
    BANDEJA VERDULERA after the ficha was renamed."""
    odoo = [_odoo(default_code='77202249', name='BANDEJA No. 31 NEGRA MC 10/100')]
    repairs = plan_name_repairs(odoo, {'77202249': 172}, {172: 'BANDEJA VERDULERA 5x7 GP 1/1000 NEGRA'})
    assert repairs == [(172, 'BANDEJA No. 31 NEGRA MC 10/100')]


def test_name_repair_skips_a_title_that_already_matches():
    odoo = [_odoo(default_code='77205001', name='BANDEJA 2P TERMO FOM BIO 10/50')]
    assert plan_name_repairs(
        odoo, {'77205001': 4}, {4: 'BANDEJA 2P TERMO FOM BIO 10/50'}) == []


def test_name_repair_keeps_the_stored_title_when_odoo_name_is_blank():
    """XML-RPC uses False for an empty char. That is not a rename."""
    odoo = [_odoo(default_code='77205001', name=False)]
    assert plan_name_repairs(odoo, {'77205001': 4}, {4: 'BANDEJA 2P TERMO FOM BIO 10/50'}) == []


def test_name_repair_ignores_a_sku_we_do_not_store_and_truncates():
    long_name = 'N' * 300
    odoo = [_odoo(id=1, default_code='NEW', name=long_name),
            _odoo(id=2, default_code='OLD', name='  ' + long_name + '  ')]
    repairs = plan_name_repairs(odoo, {'OLD': 9}, {9: 'corto'})
    assert repairs == [(9, 'N' * 255)]


def test_mixed_catalog_partitions_every_record():
    """Nothing is dropped: every input record lands in exactly one bucket."""
    catalog = [_odoo(id=1, default_code='A'), _odoo(id=2, default_code='B'),
               _odoo(id=3, default_code=False), _odoo(id=4, default_code='C')]
    by_odoo_id, _, new_rows, no_sku = plan_catalog_rows(catalog, {'A': 10}, {10: '1'})
    accounted = len(by_odoo_id) + len(new_rows) + len(no_sku)
    assert accounted == len(catalog)
    assert sorted(r['sku'] for r in new_rows) == ['B', 'C']
