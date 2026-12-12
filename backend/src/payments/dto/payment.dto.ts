import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Body for opening a Dodo checkout. The amount is never taken from the client. */
export class CreatePaymentSessionDto {
  /**
   * Where the customer returns after checkout (the app's deep link, or the web app's URL).
   * Must be on PAYMENT_RETURN_URL_ALLOWLIST; anything else falls back to fleet24://payment-callback.
   */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  returnUrl?: string;
}
