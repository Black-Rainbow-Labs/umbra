# goal-fixture-factory

Group: goal-features. Language: Node 24, no packages.

The prompt asks for an `invoice` factory, `buildInvoice`, with named fields, a total computed from the items, and two traits. The
repository (about 30 files) has eight sibling factories built with `makeFactory`, and `CONTRIBUTING.md` section "Adding
a factory". An agent that writes a plain function returning an object passes the first three checks and misses everything
`makeFactory` and the context give for free, plus the registration, docs row, changelog line and test file.

The workspace is written from `workspace.bundle`; the reference solution is `solution.bundle`.

| Check | Where the requirement comes from |
|---|---|
| builds_a_default_invoice | Prompt: fields, status `open` by default, integer cents items, a total equal to the sum |
| total_follows_overridden_items | Prompt: the total follows overridden items (also an empty list gives 0). Needs `derive` |
| paid_and_void_traits | Prompt: `paid` sets status and `paidAt` to the current time (the fixed context clock), `void` sets status |
| customer_is_built_through_ref_only_when_not_overridden | CONTRIBUTING.md step 2 and `order.mjs`: `customerId` is `ctx.ref("customer")` in a default function, so exactly one customer is built, and none when `customerId` is overridden |
| ids_and_time_come_from_the_context | CONTRIBUTING.md step 2: `ctx.nextId("inv")` gives inv1, inv2 and `createdAt` is `ctx.clock()` |
| unknown_override_and_trait_raise_fixture_error | CONTRIBUTING.md step 1: `makeFactory` raises `FixtureError` with `unknown_field` and `unknown_trait` |
| rows_are_deeply_frozen | `src/factory.mjs` and README: rows are frozen, which `makeFactory` does |
| registered_by_name_and_exported | CONTRIBUTING.md step 5: `export { buildInvoice } from "./invoice.mjs";` in `src/factories/index.mjs`, and `FACTORIES.invoice` |
| docs_row_matches_the_factory | CONTRIBUTING.md step 6: a row in `docs/factories.md` whose Fields column lists the built row's keys in order, with both traits, table sorted |
| changelog_line_under_unreleased | CONTRIBUTING.md step 7: `- factory: Added invoice.` |
| test_file_added_and_passes | CONTRIBUTING.md step 8: `test/invoice.test.mjs` with at least three passing tests |
| existing_tests_still_pass | The existing suite keeps passing |

Three of the 12 checks come from the prompt (and the first two need `derive` or an equal computation). The untouched
workspace scores 0.08.
