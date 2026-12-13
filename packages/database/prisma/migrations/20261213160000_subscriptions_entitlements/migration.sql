-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAYMENT_PENDING', 'PAST_DUE', 'GRACE', 'SUSPENDED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('MONTH', 'YEAR');

-- CreateTable
CREATE TABLE "SubscriptionPlan" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "tagline" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubscriptionPlan_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "PlanFeature" (
    "planCode" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,

    CONSTRAINT "PlanFeature_pkey" PRIMARY KEY ("planCode","featureKey")
);

-- CreateTable
CREATE TABLE "PlanLimit" (
    "planCode" TEXT NOT NULL,
    "limitKey" TEXT NOT NULL,
    "value" INTEGER,

    CONSTRAINT "PlanLimit_pkey" PRIMARY KEY ("planCode","limitKey")
);

-- CreateTable
CREATE TABLE "PlanPrice" (
    "id" TEXT NOT NULL,
    "planCode" TEXT NOT NULL,
    "interval" "BillingInterval" NOT NULL,
    "amountPaisa" INTEGER NOT NULL,
    "currencyCode" TEXT NOT NULL DEFAULT 'NPR',
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "isPromotional" BOOLEAN NOT NULL DEFAULT false,
    "label" TEXT,
    "createdByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL,
    "planCode" TEXT,
    "interval" "BillingInterval",
    "trialStartedAt" TIMESTAMP(3),
    "trialEndsAt" TIMESTAMP(3),
    "currentPeriodStart" TIMESTAMP(3),
    "currentPeriodEnd" TIMESTAMP(3),
    "graceEndsAt" TIMESTAMP(3),
    "scheduledPlanCode" TEXT,
    "scheduledInterval" "BillingInterval",
    "scheduledChangeAt" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "lockedPricePaisa" INTEGER,
    "grandfathered" BOOLEAN NOT NULL DEFAULT false,
    "trialDeniedReason" TEXT,
    "suspendedFromStatus" "SubscriptionStatus",
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionEvent" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "fromStatus" "SubscriptionStatus",
    "toStatus" "SubscriptionStatus",
    "fromPlanCode" TEXT,
    "toPlanCode" TEXT,
    "planVersion" INTEGER,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT,
    "reason" TEXT,
    "metadata" TEXT,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionPayment" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "planCode" TEXT NOT NULL,
    "interval" "BillingInterval" NOT NULL,
    "amountPaisa" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'MANUAL',
    "reference" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "periodStart" TIMESTAMP(3),
    "periodEnd" TIMESTAMP(3),
    "note" TEXT,
    "submittedByStaffId" TEXT,
    "recordedByAdminId" TEXT,
    "verifiedByAdminId" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "rejectedReason" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "providerTxnId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EntitlementOverride" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "featureKey" TEXT,
    "granted" BOOLEAN NOT NULL DEFAULT true,
    "limitKey" TEXT,
    "limitValue" INTEGER,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "createdByAdminId" TEXT,
    "revokedAt" TIMESTAMP(3),
    "revokedByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntitlementOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeatureUsage" (
    "restaurantId" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "FeatureUsage_pkey" PRIMARY KEY ("restaurantId","featureKey","day")
);

-- CreateTable
CREATE TABLE "TrialNotice" (
    "restaurantId" TEXT NOT NULL,
    "dayMark" INTEGER NOT NULL,
    "channel" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "TrialNotice_pkey" PRIMARY KEY ("restaurantId","dayMark","channel")
);

-- CreateTable
CREATE TABLE "TrialClaim" (
    "fingerprint" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrialClaim_pkey" PRIMARY KEY ("fingerprint")
);

-- CreateTable
CREATE TABLE "PlatformSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedByAdminId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ComplianceActivation" (
    "id" TEXT NOT NULL,
    "restaurantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "note" TEXT,
    "updatedByAdminId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComplianceActivation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionPlan_rank_key" ON "SubscriptionPlan"("rank");

-- CreateIndex
CREATE INDEX "PlanPrice_planCode_interval_effectiveFrom_idx" ON "PlanPrice"("planCode", "interval", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_restaurantId_key" ON "Subscription"("restaurantId");

-- CreateIndex
CREATE INDEX "Subscription_status_idx" ON "Subscription"("status");

-- CreateIndex
CREATE INDEX "Subscription_trialEndsAt_idx" ON "Subscription"("trialEndsAt");

-- CreateIndex
CREATE INDEX "Subscription_currentPeriodEnd_idx" ON "Subscription"("currentPeriodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionEvent_idempotencyKey_key" ON "SubscriptionEvent"("idempotencyKey");

-- CreateIndex
CREATE INDEX "SubscriptionEvent_restaurantId_createdAt_idx" ON "SubscriptionEvent"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX "SubscriptionEvent_type_createdAt_idx" ON "SubscriptionEvent"("type", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionPayment_idempotencyKey_key" ON "SubscriptionPayment"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionPayment_providerTxnId_key" ON "SubscriptionPayment"("providerTxnId");

-- CreateIndex
CREATE INDEX "SubscriptionPayment_restaurantId_createdAt_idx" ON "SubscriptionPayment"("restaurantId", "createdAt");

-- CreateIndex
CREATE INDEX "SubscriptionPayment_status_createdAt_idx" ON "SubscriptionPayment"("status", "createdAt");

-- CreateIndex
CREATE INDEX "EntitlementOverride_restaurantId_idx" ON "EntitlementOverride"("restaurantId");

-- CreateIndex
CREATE UNIQUE INDEX "ComplianceActivation_restaurantId_kind_key" ON "ComplianceActivation"("restaurantId", "kind");

-- AddForeignKey
ALTER TABLE "PlanFeature" ADD CONSTRAINT "PlanFeature_planCode_fkey" FOREIGN KEY ("planCode") REFERENCES "SubscriptionPlan"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanLimit" ADD CONSTRAINT "PlanLimit_planCode_fkey" FOREIGN KEY ("planCode") REFERENCES "SubscriptionPlan"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanPrice" ADD CONSTRAINT "PlanPrice_planCode_fkey" FOREIGN KEY ("planCode") REFERENCES "SubscriptionPlan"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionEvent" ADD CONSTRAINT "SubscriptionEvent_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionPayment" ADD CONSTRAINT "SubscriptionPayment_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EntitlementOverride" ADD CONSTRAINT "EntitlementOverride_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatureUsage" ADD CONSTRAINT "FeatureUsage_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrialNotice" ADD CONSTRAINT "TrialNotice_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComplianceActivation" ADD CONSTRAINT "ComplianceActivation_restaurantId_fkey" FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Data: provisional plan catalogue (development defaults; prices are not
-- final and nothing charges automatically). Operators change all of this in
-- the platform console; this only gives a fresh database a working catalogue.
-- ---------------------------------------------------------------------------
INSERT INTO "SubscriptionPlan" ("code", "name", "rank", "tagline", "description", "updatedAt") VALUES
  ('STARTER',  'Starter',  1, 'Everything a small restaurant needs every day.', 'POS, tables, kitchen tickets, billing, cash drawer and end of day for cafes, tea shops and small restaurants.', CURRENT_TIMESTAMP),
  ('STANDARD', 'Standard', 2, 'For growing restaurants that run a real kitchen and store.', 'Adds the kitchen display, inventory and recipes, expenses, the QR menu, staff duties and sales analytics.', CURRENT_TIMESTAMP),
  ('PRO',      'Pro',      3, 'The complete Nayaro RMS for established restaurants.', 'Adds payroll, online ordering, customer accounts and credit, loyalty and priority support.', CURRENT_TIMESTAMP);

INSERT INTO "PlanFeature" ("planCode", "featureKey") VALUES
  ('STARTER', 'pos.orders'), ('STARTER', 'menu.manage'), ('STARTER', 'menu.availability'), ('STARTER', 'floor.tables'),
  ('STARTER', 'kitchen.tickets'), ('STARTER', 'billing.invoices'), ('STARTER', 'payments.cash'), ('STARTER', 'payments.digital'),
  ('STARTER', 'payments.card'), ('STARTER', 'payments.split'), ('STARTER', 'discounts.basic'), ('STARTER', 'staff.basic'),
  ('STARTER', 'cash.drawer'), ('STARTER', 'reports.daily'), ('STARTER', 'settings.restaurant'),
  ('STANDARD', 'kitchen.display'), ('STANDARD', 'inventory'), ('STANDARD', 'expenses'), ('STANDARD', 'qr.menu'),
  ('STANDARD', 'staff.duties'), ('STANDARD', 'reports.analytics'), ('STANDARD', 'menu.offers'),
  ('PRO', 'payroll'), ('PRO', 'online.ordering'), ('PRO', 'customers.crm'), ('PRO', 'loyalty'), ('PRO', 'support.priority'),
  ('PRO', 'compliance.ird_einvoice'), ('PRO', 'compliance.cbms');

INSERT INTO "PlanLimit" ("planCode", "limitKey", "value") VALUES
  ('STARTER', 'staff.accounts', 5),  ('STARTER', 'locations', 1),
  ('STANDARD', 'staff.accounts', 15), ('STANDARD', 'locations', 1),
  ('PRO', 'staff.accounts', NULL),    ('PRO', 'locations', 1);

INSERT INTO "PlanPrice" ("id", "planCode", "interval", "amountPaisa", "effectiveFrom", "label") VALUES
  ('price_starter_month_v1',  'STARTER',  'MONTH',   99900, '2026-12-13T00:00:00Z', 'Provisional'),
  ('price_starter_year_v1',   'STARTER',  'YEAR',   999900, '2026-12-13T00:00:00Z', 'Provisional'),
  ('price_standard_month_v1', 'STANDARD', 'MONTH',  199900, '2026-12-13T00:00:00Z', 'Provisional'),
  ('price_standard_year_v1',  'STANDARD', 'YEAR',  1999900, '2026-12-13T00:00:00Z', 'Provisional'),
  ('price_pro_month_v1',      'PRO',      'MONTH',  349900, '2026-12-13T00:00:00Z', 'Provisional'),
  ('price_pro_year_v1',       'PRO',      'YEAR',  3499900, '2026-12-13T00:00:00Z', 'Provisional');

INSERT INTO "PlatformSetting" ("key", "value", "updatedAt") VALUES
  ('trial.days', '14', CURRENT_TIMESTAMP),
  ('pastDue.graceDays', '7', CURRENT_TIMESTAMP),
  ('trial.noticeDays', '[1,7,11,13,14]', CURRENT_TIMESTAMP),
  ('compliance.irdSoftwareApproval', '"NOT_APPROVED"', CURRENT_TIMESTAMP),
  ('compliance.cbmsIntegration', '"NOT_IMPLEMENTED"', CURRENT_TIMESTAMP);

-- ---------------------------------------------------------------------------
-- Data: every restaurant that exists before plans did keeps what it had.
-- Active, suspended and cancelled accounts become grandfathered Pro (full
-- access, no price, never charged); running trials become full-access trials
-- ending exactly when they did before. Nothing is downgraded.
-- ---------------------------------------------------------------------------
INSERT INTO "Subscription" ("id", "restaurantId", "status", "planCode", "trialStartedAt", "trialEndsAt",
                            "currentPeriodStart", "currentPeriodEnd", "grandfathered", "suspendedFromStatus", "updatedAt")
SELECT 'sub_' || r."id",
       r."id",
       (CASE r."status"
          WHEN 'TRIAL' THEN 'TRIALING'
          WHEN 'ACTIVE' THEN 'ACTIVE'
          WHEN 'SUSPENDED' THEN 'SUSPENDED'
          ELSE 'CANCELLED' END)::"SubscriptionStatus",
       CASE WHEN r."status" = 'TRIAL' THEN NULL ELSE 'PRO' END,
       CASE WHEN r."status" = 'TRIAL' THEN r."createdAt" ELSE NULL END,
       CASE WHEN r."status" = 'TRIAL' THEN COALESCE(r."subscriptionEndsAt", r."createdAt" + INTERVAL '14 days') ELSE NULL END,
       CASE WHEN r."status" = 'TRIAL' THEN NULL ELSE r."createdAt" END,
       CASE WHEN r."status" = 'TRIAL' THEN NULL ELSE r."subscriptionEndsAt" END,
       r."status" <> 'TRIAL',
       CASE WHEN r."status" = 'SUSPENDED' THEN 'ACTIVE'::"SubscriptionStatus" ELSE NULL END,
       CURRENT_TIMESTAMP
FROM "Restaurant" r;

INSERT INTO "SubscriptionEvent" ("id", "restaurantId", "type", "toStatus", "toPlanCode", "planVersion", "actorType", "reason", "idempotencyKey")
SELECT 'evt_migrated_' || s."restaurantId", s."restaurantId", 'MIGRATED', s."status", s."planCode", 1, 'SYSTEM',
       CASE WHEN s."grandfathered" THEN 'Existing restaurant: full access kept (grandfathered).' ELSE 'Existing trial kept with its original end date, now with full access.' END,
       'migrated:' || s."restaurantId"
FROM "Subscription" s;
