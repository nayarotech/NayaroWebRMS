-- VAT-inclusive menu prices.
--
-- Existing restaurants keep adding VAT on top (false) until the owner switches
-- in Settings: switching lowers every bill total, so it is never done for
-- them. Restaurants created from now on start VAT-inclusive (default true).
ALTER TABLE "RestaurantSettings" ADD COLUMN "pricesIncludeVat" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RestaurantSettings" ALTER COLUMN "pricesIncludeVat" SET DEFAULT true;

-- The VAT that was inside the prices, so an inclusive invoice still adds up.
ALTER TABLE "Invoice" ADD COLUMN "vatIncludedPaisa" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Invoice" DROP CONSTRAINT "chk_invoice_totals";
ALTER TABLE "Invoice" ADD CONSTRAINT "chk_invoice_totals" CHECK (
        "subtotalPaisa" - "discountPaisa" + "serviceChargePaisa" + "vatPaisa" - "vatIncludedPaisa"
        + "roundingAdjustmentPaisa" = "grandTotalPaisa"
    );
ALTER TABLE "Invoice" ADD CONSTRAINT "chk_invoice_vat_included" CHECK (
        "vatIncludedPaisa" >= 0 AND "vatIncludedPaisa" <= "vatPaisa"
    );
