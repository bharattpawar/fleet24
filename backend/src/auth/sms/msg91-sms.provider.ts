import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ISmsProvider } from './sms-provider.interface';

const MSG91_FLOW_API_URL = 'https://control.msg91.com/api/v5/flow';
const MSG91_SENDOTP_API_URL = 'https://control.msg91.com/api/v5/otp';

export interface Msg91FlowResponse {
  type?: string;
  message?: string;
  request_id?: string;
}

const DISPATCH_FAILED_MESSAGE = 'Unable to send verification code right now. Please try again.';

/**
 * Formats an Indian mobile number for MSG91 (`91XXXXXXXXXX` without leading `+`).
 * Rejects numbers that do not resolve to a valid 10-digit Indian mobile starting with 6-9.
 */
export function formatMsg91IndianMobile(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return digits;
  }
  throw new Error('Invalid Indian mobile number for MSG91 dispatch.');
}

/** Masks a mobile number for safe operational logging without exposing PII. */
function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length >= 10) {
    const local = digits.slice(-10);
    return `+91 ${local.slice(0, 2)}******${local.slice(-2)}`;
  }
  return '***';
}

/**
 * MSG91 provider. Fleet24's AuthService owns OTP generation, hashing, expiry, cooldown, attempt
 * limits and verification; MSG91 only delivers the code Fleet24 generated. Two delivery APIs:
 *  - MSG91_API_MODE=sendotp (default): SendOTP API v5 with a SendOTP template (MSG91_OTP_TEMPLATE_ID).
 *    We pass our own OTP and its validity, and never call MSG91's verify endpoints.
 *  - MSG91_API_MODE=flow: Flow API v5 with an approved DLT Flow template (MSG91_FLOW_ID).
 */
@Injectable()
export class Msg91SmsProvider implements ISmsProvider {
  private readonly logger = new Logger(Msg91SmsProvider.name);

  constructor(private readonly configService: ConfigService) {}

  async sendOtp(phone: string, otp: string): Promise<boolean> {
    const mode = (this.configService.get<string>('MSG91_API_MODE', 'sendotp') || 'sendotp').trim();
    return mode === 'flow' ? this.sendViaFlow(phone, otp) : this.sendViaSendOtp(phone, otp);
  }

  /** SendOTP API v5: delivers the OTP Fleet24 generated using a SendOTP template. */
  private async sendViaSendOtp(phone: string, otp: string): Promise<boolean> {
    const authKey = (this.configService.get<string>('MSG91_AUTH_KEY', '') || '').trim();
    const templateId = (this.configService.get<string>('MSG91_OTP_TEMPLATE_ID', '') || '').trim();
    const timeoutMs = Number(this.configService.get<number>('MSG91_TIMEOUT_MS', 8000)) || 8000;
    const expirySeconds = Number(this.configService.get<number>('OTP_EXPIRY_SECONDS', 300)) || 300;
    // MSG91 takes whole minutes; round up so the SMS never claims a shorter validity than ours.
    const expiryMinutes = Math.max(1, Math.ceil(expirySeconds / 60));

    if (!authKey || !templateId) {
      this.logger.error('[MSG91] Missing MSG91_AUTH_KEY or MSG91_OTP_TEMPLATE_ID configuration.');
      throw new ServiceUnavailableException('SMS service is not configured. Please contact support.');
    }

    let mobile: string;
    try {
      mobile = formatMsg91IndianMobile(phone);
    } catch {
      throw new ServiceUnavailableException('Invalid mobile number format for SMS delivery.');
    }

    const query = new URLSearchParams({
      template_id: templateId,
      mobile,
      otp,
      otp_length: String(otp.length),
      otp_expiry: String(expiryMinutes),
    });
    const masked = maskPhone(mobile);

    try {
      // The auth key travels in a header (not the URL) so it never lands in URL logs.
      const response = await fetch(`${MSG91_SENDOTP_API_URL}?${query.toString()}`, {
        method: 'POST',
        headers: {
          authkey: authKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: '{}',
        signal: AbortSignal.timeout(timeoutMs),
      });

      const rawText = await response.text();
      let parsed: Msg91FlowResponse | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as Msg91FlowResponse) : null;
      } catch {
        parsed = null;
      }

      // Only an explicit success counts: an HTTP 200 with type 'error' means nothing was sent.
      if (!response.ok || parsed?.type !== 'success') {
        const reason = parsed?.message || `HTTP ${response.status}`;
        this.logger.error(`[MSG91] SendOTP failed for ${masked}: ${reason}`);
        throw new ServiceUnavailableException(DISPATCH_FAILED_MESSAGE);
      }

      this.logger.log(`[MSG91] SendOTP dispatched to ${masked}`);
      return true;
    } catch (err: unknown) {
      if (err instanceof ServiceUnavailableException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Network error';
      this.logger.error(`[MSG91] Transport error sending OTP to ${masked}: ${message}`);
      throw new ServiceUnavailableException(DISPATCH_FAILED_MESSAGE);
    }
  }

  /** Flow API v5: delivers the OTP through an approved DLT Flow template. */
  private async sendViaFlow(phone: string, otp: string): Promise<boolean> {
    const authKey = this.configService.get<string>('MSG91_AUTH_KEY', '').trim();
    const flowId = this.configService.get<string>('MSG91_FLOW_ID', '').trim();
    const senderId = this.configService.get<string>('MSG91_SENDER_ID', '').trim();
    const dltTeId = this.configService.get<string>('MSG91_DLT_TE_ID', '').trim();
    const otpVariable = (this.configService.get<string>('MSG91_OTP_VARIABLE', 'otp') || 'otp').trim();
    const timeoutMs = Number(this.configService.get<number>('MSG91_TIMEOUT_MS', 8000)) || 8000;

    if (!authKey || !flowId) {
      this.logger.error('[MSG91] Missing MSG91_AUTH_KEY or MSG91_FLOW_ID configuration.');
      throw new ServiceUnavailableException('SMS service is not configured. Please contact support.');
    }

    let mobiles: string;
    try {
      mobiles = formatMsg91IndianMobile(phone);
    } catch {
      throw new ServiceUnavailableException('Invalid mobile number format for SMS delivery.');
    }

    const payload: Record<string, unknown> = {
      template_id: flowId,
      ...(senderId ? { sender: senderId } : {}),
      ...(dltTeId ? { DLT_TE_ID: dltTeId } : {}),
      recipients: [
        {
          mobiles,
          [otpVariable]: otp,
        },
      ],
    };

    const masked = maskPhone(mobiles);

    try {
      const response = await fetch(MSG91_FLOW_API_URL, {
        method: 'POST',
        headers: {
          authkey: authKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const rawText = await response.text();
      let parsed: Msg91FlowResponse | null = null;
      try {
        parsed = rawText ? (JSON.parse(rawText) as Msg91FlowResponse) : null;
      } catch {
        parsed = null;
      }

      if (!response.ok || parsed?.type !== 'success') {
        const reason = parsed?.message || `HTTP ${response.status}`;
        this.logger.error(`[MSG91] Failed to dispatch OTP to ${masked}: ${reason}`);
        throw new ServiceUnavailableException('Unable to send verification code right now. Please try again.');
      }

      this.logger.log(
        `[MSG91] Dispatched OTP to ${masked}${parsed.request_id ? ` (request_id=${parsed.request_id})` : ''}`,
      );
      return true;
    } catch (err: unknown) {
      if (err instanceof ServiceUnavailableException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Network error';
      this.logger.error(`[MSG91] Transport error sending OTP to ${masked}: ${message}`);
      throw new ServiceUnavailableException('Unable to send verification code right now. Please try again.');
    }
  }
}
