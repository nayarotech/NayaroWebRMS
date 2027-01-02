-- IRD compliance: credit notes (sales returns), CBMS sync state and per-restaurant CBMS credentials.
-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "cbmsAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "cbmsLastAttemptAt" TIMESTAMP(3),
ADD COLUMN     "cbmsLastError" TEXT,
ADD COLUMN     "cbmsRealtime" BOOLEAN;

-- CreateTable
CREATE TABLE "CreditNote" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "creditNoteNumber" INTEGER NOT NULL,
    "fiscalYearStartBsYear" INTEGER NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "businessDate" TEXT NOT NULL,
    "issuedByStaffId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "taxablePaisa" INTEGER NOT NULL,
    "vatPaisa" INTEGER NOT NULL,
    "exemptPaisa" INTEGER NOT NULL,
    "grandTotalPaisa" INTEGER NOT NULL,
    "cbmsSyncedAt" TIMESTAMP(3),
    "cbmsAttempts" INTEGER NOT NULL DEFAULT 0,
    "cbmsLastAttemptAt" TIMESTAMP(3),
    "cbmsLastError" TEXT,
    "cbmsRealtime" BOOLEAN,

    CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CbmsSettings" (
    "restaurantId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "environment" TEXT NOT NULL DEFAULT 'TEST',
    "username" TEXT NOT NULL,
    "passwordCipher" TEXT NOT NULL,
    "sellerPan" TEXT NOT NULL,
    "enabledAt" TIMESTAMP(3),
    "updatedByStaffId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CbmsSettings_pkey" PRIMARY KEY ("restaurantId")
);

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_invoiceId_key" ON "CreditNote"("invoiceId");

-- CreateIndex
CREATE INDEX "CreditNote_restaurantId_businessDate_idx" ON "CreditNote"("restaurantId", "businessDate");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_restaurantId_fiscalYearStartBsYear_creditNoteNum_key" ON "CreditNote"("restaurantId", "fiscalYearStartBsYear", "creditNoteNumber");

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_issuedByStaffId_fkey" FOREIGN KEY ("issuedByStaffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CbmsSettings" ADD CONSTRAINT "CbmsSettings_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

