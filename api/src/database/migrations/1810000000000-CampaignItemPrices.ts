import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Kampanyalara ürün / varyant bazlı sabit indirimli fiyat.
 */
export class CampaignItemPrices1810000000000 implements MigrationInterface {
  name = 'CampaignItemPrices1810000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "campaigns"
      ADD COLUMN IF NOT EXISTS "item_prices" jsonb NOT NULL DEFAULT '[]'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "campaigns" DROP COLUMN IF EXISTS "item_prices"
    `);
  }
}
