/*
  Guest CRM (Pro): QR sign-up, table check-ins, visits and WhatsApp messages.
*/

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "birthdayCalendar" TEXT,
ADD COLUMN     "dateOfBirth" TEXT,
ADD COLUMN     "gender" TEXT,
ADD COLUMN     "marketingOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "marketingOptInAt" TIMESTAMP(3),
ADD COLUMN     "phoneKey" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'STAFF';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "guestCustomerId" TEXT;

-- AlterTable: every existing table gets its own random QR token, UUID-shaped like the
-- ones the API mints. md5(...)::uuid instead of gen_random_uuid(), which needs
-- PostgreSQL 13+ or pgcrypto and is missing on some shared hosts.
ALTER TABLE "RestaurantTable" ADD COLUMN     "qrToken" TEXT;
UPDATE "RestaurantTable"
  SET "qrToken" = md5(random()::text || clock_timestamp()::text || "id")::uuid::text
  WHERE "qrToken" IS NULL;
ALTER TABLE "RestaurantTable" ALTER COLUMN "qrToken" SET NOT NULL;

-- CreateTable
CREATE TABLE "GuestSettings" (
    "restaurantId" TEXT NOT NULL,
    "signupEnabled" BOOLEAN NOT NULL DEFAULT false,
    "bannerTitle" TEXT NOT NULL DEFAULT 'Join our guest list',
    "bannerBody" TEXT NOT NULL DEFAULT 'Get birthday treats and offers on WhatsApp.',
    "templates" TEXT NOT NULL DEFAULT '{}',
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuestSettings_pkey" PRIMARY KEY ("restaurantId")
);

-- CreateTable
CREATE TABLE "GuestDevice" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuestCheckIn" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestCheckIn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuestMessage" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'WHATSAPP_LINK',
    "body" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GuestDevice_tokenHash_key" ON "GuestDevice"("tokenHash");

-- CreateIndex
CREATE INDEX "GuestDevice_restaurantId_customerId_idx" ON "GuestDevice"("restaurantId", "customerId");

-- CreateIndex
CREATE INDEX "GuestCheckIn_restaurantId_tableId_createdAt_idx" ON "GuestCheckIn"("restaurantId", "tableId", "createdAt");

-- CreateIndex
CREATE INDEX "GuestCheckIn_restaurantId_customerId_idx" ON "GuestCheckIn"("restaurantId", "customerId");

-- CreateIndex
CREATE INDEX "GuestMessage_restaurantId_customerId_createdAt_idx" ON "GuestMessage"("restaurantId", "customerId", "createdAt");

-- CreateIndex
CREATE INDEX "GuestMessage_restaurantId_kind_createdAt_idx" ON "GuestMessage"("restaurantId", "kind", "createdAt");

-- Backfill: existing customers whose phone is a Nepali mobile get its
-- 10-digit key, unless another customer of the same restaurant shares it
-- (those stay NULL rather than guessing which one is the guest).
WITH normalised AS (
  SELECT "id", "restaurantId",
         CASE
           WHEN d ~ '^9[78][0-9]{8}$' THEN d
           WHEN d ~ '^9779[78][0-9]{8}$' THEN substr(d, 4)
         END AS k
  FROM (SELECT "id", "restaurantId", regexp_replace(COALESCE("phone", ''), '[^0-9]', '', 'g') AS d FROM "Customer") raw
),
unique_keys AS (
  SELECT "id", k, count(*) OVER (PARTITION BY "restaurantId", k) AS n
  FROM normalised WHERE k IS NOT NULL
)
UPDATE "Customer" c SET "phoneKey" = u.k FROM unique_keys u WHERE c."id" = u."id" AND u.n = 1;

-- CreateIndex
CREATE UNIQUE INDEX "Customer_restaurantId_phoneKey_key" ON "Customer"("restaurantId", "phoneKey");

-- CreateIndex
CREATE INDEX "Order_restaurantId_guestCustomerId_idx" ON "Order"("restaurantId", "guestCustomerId");

-- CreateIndex
CREATE UNIQUE INDEX "RestaurantTable_qrToken_key" ON "RestaurantTable"("qrToken");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_guestCustomerId_fkey" FOREIGN KEY ("guestCustomerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestSettings" ADD CONSTRAINT "GuestSettings_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestDevice" ADD CONSTRAINT "GuestDevice_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestDevice" ADD CONSTRAINT "GuestDevice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestCheckIn" ADD CONSTRAINT "GuestCheckIn_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestCheckIn" ADD CONSTRAINT "GuestCheckIn_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestCheckIn" ADD CONSTRAINT "GuestCheckIn_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "RestaurantTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestMessage" ADD CONSTRAINT "GuestMessage_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestMessage" ADD CONSTRAINT "GuestMessage_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestMessage" ADD CONSTRAINT "GuestMessage_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "Staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Plan catalogue: the Guest CRM is a Pro feature.
INSERT INTO "PlanFeature" ("planCode", "featureKey") VALUES ('PRO', 'guests.marketing')
ON CONFLICT DO NOTHING;
