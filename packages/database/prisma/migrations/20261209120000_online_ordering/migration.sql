-- Online ordering: per-dish online flag, online settings, guest orders.
-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "onlineEnabled" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "OnlineSettings" (
    "restaurantId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "pickupEnabled" BOOLEAN NOT NULL DEFAULT true,
    "deliveryEnabled" BOOLEAN NOT NULL DEFAULT false,
    "pickupPrepMinutes" INTEGER NOT NULL DEFAULT 20,
    "deliveryPrepMinutes" INTEGER NOT NULL DEFAULT 40,
    "minOrderPaisa" INTEGER NOT NULL DEFAULT 0,
    "storeLat" DOUBLE PRECISION,
    "storeLng" DOUBLE PRECISION,
    "storeAddress" TEXT,
    "deliveryTiers" TEXT NOT NULL DEFAULT '[]',
    "hours" TEXT NOT NULL DEFAULT '[]',
    "checkoutNote" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OnlineSettings_pkey" PRIMARY KEY ("restaurantId")
);

-- CreateTable
CREATE TABLE "OnlineOrder" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "fulfilment" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "trackingToken" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "deliveryAddress" TEXT,
    "deliveryLat" DOUBLE PRECISION,
    "deliveryLng" DOUBLE PRECISION,
    "distanceMeters" INTEGER,
    "note" TEXT,
    "lines" TEXT NOT NULL,
    "subtotalPaisa" INTEGER NOT NULL,
    "deliveryFeePaisa" INTEGER NOT NULL DEFAULT 0,
    "totalPaisa" INTEGER NOT NULL,
    "orderId" TEXT,
    "declineReason" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnlineOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnlineOrder_trackingToken_key" ON "OnlineOrder"("trackingToken");

-- CreateIndex
CREATE INDEX "OnlineOrder_restaurantId_status_createdAt_idx" ON "OnlineOrder"("restaurantId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineOrder_restaurantId_number_key" ON "OnlineOrder"("restaurantId", "number");

-- AddForeignKey
ALTER TABLE "OnlineSettings" ADD CONSTRAINT "OnlineSettings_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineOrder" ADD CONSTRAINT "OnlineOrder_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

