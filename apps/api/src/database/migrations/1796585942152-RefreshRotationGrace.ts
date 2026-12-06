import { MigrationInterface, QueryRunner } from "typeorm";

export class RefreshRotationGrace1796585942152 implements MigrationInterface {
    name = 'RefreshRotationGrace1796585942152'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "refresh_tokens" ADD "rotated" boolean NOT NULL DEFAULT false`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "refresh_tokens" DROP COLUMN "rotated"`);
    }

}
