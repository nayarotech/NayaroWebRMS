-- Official Nepal catalogue. Append dated prices; never rewrite a payment,
-- subscription period, negotiated price lock, or the earlier catalogue.
UPDATE "PlanPrice"
SET "effectiveTo" = CURRENT_TIMESTAMP
WHERE "effectiveTo" IS NULL
  AND "effectiveFrom" <= CURRENT_TIMESTAMP
  AND NOT "isPromotional"
  AND "planCode" IN ('STARTER', 'STANDARD', 'PRO');

INSERT INTO "PlanPrice" ("id", "planCode", "interval", "amountPaisa", "currencyCode", "effectiveFrom", "label") VALUES
  ('price_starter_month_np_v2',  'STARTER',  'MONTH',   99900, 'NPR', CURRENT_TIMESTAMP, 'Nepal catalogue'),
  ('price_starter_year_np_v2',   'STARTER',  'YEAR',   999900, 'NPR', CURRENT_TIMESTAMP, 'Nepal catalogue'),
  ('price_standard_month_np_v2', 'STANDARD', 'MONTH',  149900, 'NPR', CURRENT_TIMESTAMP, 'Nepal catalogue'),
  ('price_standard_year_np_v2',  'STANDARD', 'YEAR',  1499900, 'NPR', CURRENT_TIMESTAMP, 'Nepal catalogue'),
  ('price_pro_month_np_v2',      'PRO',      'MONTH',  199900, 'NPR', CURRENT_TIMESTAMP, 'Nepal catalogue'),
  ('price_pro_year_np_v2',       'PRO',      'YEAR',  1999900, 'NPR', CURRENT_TIMESTAMP, 'Nepal catalogue');
