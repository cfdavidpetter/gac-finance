-- Deposits keep their wallet as the destination; transfers also have a source.
ALTER TABLE "operations" RENAME COLUMN "wallet_id" TO "destination_wallet_id";
ALTER TABLE "operations" RENAME CONSTRAINT "operations_wallet_id_fkey" TO "operations_destination_wallet_id_fkey";
ALTER INDEX "operations_wallet_id_created_at_idx" RENAME TO "operations_destination_wallet_id_created_at_idx";

ALTER TABLE "operations" ADD COLUMN "source_wallet_id" UUID,
ADD COLUMN "description" TEXT;

ALTER TABLE "operations" ADD CONSTRAINT "operations_source_wallet_id_fkey" FOREIGN KEY ("source_wallet_id") REFERENCES "wallets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "operations_initiated_by_created_at_idx" ON "operations"("initiated_by", "created_at");

-- Recipient search: name and email lower-cased and without accents, matched with LIKE through a trigram index.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE "users" ADD COLUMN "search_text" TEXT;
UPDATE "users" SET "search_text" = translate(
  lower("first_name" || ' ' || "last_name" || ' ' || "email"),
  'áàâãäéèêëíìîïóòôõöúùûüçñ',
  'aaaaaeeeeiiiiooooouuuucn'
);
ALTER TABLE "users" ALTER COLUMN "search_text" SET NOT NULL;

CREATE INDEX "users_search_text_trgm_idx" ON "users" USING GIN ("search_text" gin_trgm_ops);
