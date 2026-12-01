/**
 * One-time migration: ledger.category (string) -> ledger_categories table + ledger.category_id
 *
 *   npm run db:migrate:ledger-categories
 *
 * Safe to re-run: each step checks the current schema first.
 *  1. Create `ledger_categories` if missing.
 *  2. Add nullable `ledger.category_id` if missing.
 *  3. Turn every distinct old `ledger.category` string into a category row
 *     (Title Case name + slug) and link the entries to it.
 *  4. Drop the old `ledger.category` column.
 *  Also adds nullable `ledger.entry_date` (DATE, default NULL).
 */
import "reflect-metadata";
import "../../config/env";
import { QueryTypes } from "sequelize";
import { sequelize } from "../index";
import { LedgerCategory } from "../models/ledger/ledger-category.model";
import { toTitleCase, slugify } from "../../shared/utils/text";

async function run() {
  await sequelize.authenticate();
  const qi = sequelize.getQueryInterface();

  // 1. categories table
  await LedgerCategory.sync();
  console.log("✔ ledger_categories table ready");

  // 1b. slug must NOT be globally unique (deleted names can be re-created)
  const uniqueSlugIdx = await sequelize.query<{ Key_name: string }>(
    "SHOW INDEX FROM `ledger_categories` WHERE Column_name = 'slug' AND Non_unique = 0",
    { type: QueryTypes.SELECT }
  );
  for (const name of new Set(uniqueSlugIdx.map((i) => i.Key_name))) {
    await sequelize.query("ALTER TABLE `ledger_categories` DROP INDEX `" + name + "`");
    console.log(`✔ dropped unique index ${name} on slug`);
  }
  const slugIdx = await sequelize.query(
    "SHOW INDEX FROM `ledger_categories` WHERE Column_name = 'slug'",
    { type: QueryTypes.SELECT }
  );
  if (slugIdx.length === 0) {
    await sequelize.query("ALTER TABLE `ledger_categories` ADD INDEX `ledger_categories_slug` (`slug`)");
  }

  const ledgerCols = await qi.describeTable("ledger");

  // 2. category_id column
  if (!ledgerCols.category_id) {
    await sequelize.query("ALTER TABLE `ledger` ADD COLUMN `category_id` INT NULL AFTER `amount`");
    await sequelize.query("ALTER TABLE `ledger` ADD INDEX `ledger_category_id_idx` (`category_id`)");
    console.log("✔ added ledger.category_id");
  }

  // 2b. entry_date column (nullable, default NULL)
  if (!ledgerCols.entry_date) {
    await sequelize.query("ALTER TABLE `ledger` ADD COLUMN `entry_date` DATE NULL DEFAULT NULL AFTER `category_id`");
    console.log("✔ added ledger.entry_date");
  }

  // 3. migrate old string values
  if (ledgerCols.category) {
    const rows = await sequelize.query<{ category: string }>(
      "SELECT DISTINCT `category` FROM `ledger` WHERE `category` IS NOT NULL AND TRIM(`category`) <> ''",
      { type: QueryTypes.SELECT }
    );

    for (const { category: oldValue } of rows) {
      const name = toTitleCase(oldValue).slice(0, 100);
      const slug = slugify(name);
      if (!slug) continue;

      const [cat] = await LedgerCategory.findOrCreate({
        where: { slug },
        defaults: { name, slug, is_active: true, is_delete: false },
      });

      await sequelize.query(
        "UPDATE `ledger` SET `category_id` = ? WHERE `category` = ? AND `category_id` IS NULL",
        { replacements: [cat.id, oldValue] }
      );
      console.log(`  • "${oldValue}" -> #${cat.id} ${cat.name}`);
    }

    // 4. drop old column
    await sequelize.query("ALTER TABLE `ledger` DROP COLUMN `category`");
    console.log("✔ dropped ledger.category");
  }

  console.log("✅ Ledger category migration complete");
  await sequelize.close();
}

run().catch(async (err) => {
  console.error("❌ Migration failed", err);
  await sequelize.close().catch(() => {});
  process.exit(1);
});
