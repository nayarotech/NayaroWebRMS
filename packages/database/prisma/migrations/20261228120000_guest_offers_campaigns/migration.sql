-- Guest CRM part B: offers at billing, a configurable regulars rule, campaigns.

-- AlterTable
ALTER TABLE "GuestMessage" ADD COLUMN     "campaignId" TEXT;

-- AlterTable
ALTER TABLE "GuestSettings" ADD COLUMN     "birthdayOfferBp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "regularOfferBp" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "regularVisits" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "regularWindowDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "welcomeOfferBp" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "GuestOfferRedemption" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "discountBp" INTEGER NOT NULL,
    "staffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestOfferRedemption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuestCampaign" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GuestOfferRedemption_orderId_key" ON "GuestOfferRedemption"("orderId");

-- CreateIndex
CREATE INDEX "GuestOfferRedemption_restaurantId_createdAt_idx" ON "GuestOfferRedemption"("restaurantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "GuestOfferRedemption_customerId_periodKey_key" ON "GuestOfferRedemption"("customerId", "periodKey");

-- CreateIndex
CREATE INDEX "GuestCampaign_restaurantId_createdAt_idx" ON "GuestCampaign"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX "GuestMessage_campaignId_customerId_idx" ON "GuestMessage"("campaignId", "customerId");

-- AddForeignKey
ALTER TABLE "GuestOfferRedemption" ADD CONSTRAINT "GuestOfferRedemption_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestOfferRedemption" ADD CONSTRAINT "GuestOfferRedemption_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestOfferRedemption" ADD CONSTRAINT "GuestOfferRedemption_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestOfferRedemption" ADD CONSTRAINT "GuestOfferRedemption_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestCampaign" ADD CONSTRAINT "GuestCampaign_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestCampaign" ADD CONSTRAINT "GuestCampaign_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestMessage" ADD CONSTRAINT "GuestMessage_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "GuestCampaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Offers are percentages: 0 (off) to 100%. A regular needs at least 2 visits in 7-365 days.
ALTER TABLE "GuestSettings" ADD CONSTRAINT "chk_guest_offer_rates" CHECK (
        "welcomeOfferBp" BETWEEN 0 AND 10000 AND "birthdayOfferBp" BETWEEN 0 AND 10000
        AND "regularOfferBp" BETWEEN 0 AND 10000
        AND "regularVisits" BETWEEN 2 AND 50 AND "regularWindowDays" BETWEEN 7 AND 365
    );
ALTER TABLE "GuestOfferRedemption" ADD CONSTRAINT "chk_guest_offer_kind" CHECK (
        "kind" IN ('WELCOME','BIRTHDAY','REGULAR') AND "discountBp" BETWEEN 1 AND 10000
    );
