-- AlterTable
ALTER TABLE "operations" ADD COLUMN     "forced" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reverses_operation_id" UUID,
ALTER COLUMN "destination_wallet_id" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "operations_source_wallet_id_created_at_idx" ON "operations"("source_wallet_id", "created_at");

-- AddForeignKey
ALTER TABLE "operations" ADD CONSTRAINT "operations_reverses_operation_id_fkey" FOREIGN KEY ("reverses_operation_id") REFERENCES "operations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- At most one reversal that moved or may move money per operation. A FAILED one moved nothing and can be retried.
CREATE UNIQUE INDEX "operations_reverses_operation_id_active_key" ON "operations"("reverses_operation_id") WHERE "status" IN ('PENDING', 'POSTED');
