-- Dodo Payments migration: a checkout attempt can end as cancelled (customer or bank cancelled)
-- or expired (abandoned checkout). Additive only; existing rows and Razorpay history are unchanged.
ALTER TYPE "public"."payment_status" ADD VALUE IF NOT EXISTS 'cancelled';
--> statement-breakpoint
ALTER TYPE "public"."payment_status" ADD VALUE IF NOT EXISTS 'expired';
