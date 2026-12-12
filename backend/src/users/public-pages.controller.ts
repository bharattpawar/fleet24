import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { randomBytes } from 'crypto';
import { Request, Response } from 'express';
import { AuthService } from '../auth/auth.service';
import { VerifyOtpDto } from '../auth/dto/auth.dto';
import { escapeHtml } from '../payments/payment-return-url.util';

@Controller('public')
export class PublicPagesController {
  constructor(private readonly config: ConfigService, private readonly auth: AuthService) {}

  private contact() {
    const email = this.config.get<string>('SUPPORT_EMAIL', '').trim();
    return email ? `<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>`
      : 'Support contact is not configured in this development environment.';
  }

  private page(res: Response, title: string, body: string, script = '') {
    const nonce = randomBytes(18).toString('base64');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
    return res.type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} | Fleet24</title>
      <style nonce="${nonce}">body{font:17px/1.65 system-ui,sans-serif;color:#193b2c;background:#f8faf7;margin:0}main{max-width:760px;margin:auto;padding:32px 22px}nav{display:flex;flex-wrap:wrap;gap:18px}a{color:#176546}h1{line-height:1.2}section{margin:28px 0}label{display:block;margin:16px 0 5px}input{box-sizing:border-box;width:100%;padding:12px;font:inherit;border:1px solid #789180;border-radius:8px}button{font:inherit;margin:14px 10px 0 0;padding:10px 18px;background:#193b2c;color:white;border:0;border-radius:8px;cursor:pointer}button:disabled{opacity:.5}#status{white-space:pre-wrap}input[type=checkbox]{width:auto}footer{border-top:1px solid #ccd8ce;margin-top:36px;padding-top:20px}</style></head><body><main>
      <nav><a href="/api/v1/public/privacy">Privacy</a><a href="/api/v1/public/terms">Terms</a><a href="/api/v1/public/support">Support</a><a href="/api/v1/public/account-deletion">Delete account</a></nav>
      <h1>${escapeHtml(title)}</h1>${body}<footer>Fleet24 · ${escapeHtml(this.config.get<string>('BUSINESS_NAME', 'Fleet24'))}</footer>
      </main>${script ? `<script nonce="${nonce}">${script}</script>` : ''}</body></html>`);
  }

  @Get('privacy')
  privacy(@Res() res: Response) {
    return this.page(res, 'Fleet24 Privacy Policy', `
      <p>Effective date: 12 December 2026. This policy covers the Fleet24 customer app and its account services, operated by ${escapeHtml(this.config.get<string>('BUSINESS_NAME', 'Fleet24'))}.</p>
      <section><h2>Data we use</h2><p>We process your name, phone number, email when provided, saved delivery addresses, orders, payment and refund references, saved restaurants and Eat List items, feedback, device notification tokens and session information. Android/web Google sign-in supplies your verified account identity when you choose it. iPhone sign-in uses phone verification.</p></section>
      <section><h2>Location and permissions</h2><p>The customer app uses device location while you use it to help choose a delivery address and find nearby restaurants. You can deny location permission and choose a location manually. The customer app does not need background location. Notifications are optional and can be changed in device settings.</p></section>
      <section><h2>Purpose and sharing</h2><p>We use data to authenticate you, deliver orders, calculate serviceability and routes, process payments and refunds, send order updates, resolve support issues and protect accounts. Relevant delivery details are shared with the restaurant and assigned rider. Razorpay processes payments, MSG91 delivers verification SMS, Google services support maps, routes and optional Google sign-in, and Expo services deliver push notifications. These providers process data under their own applicable terms. Do not send us card details or OTPs through support.</p></section>
      <section><h2>Deletion and retained records</h2><p>You can initiate deletion in Profile → Delete account or on our <a href="/api/v1/public/account-deletion">account deletion page</a>. We remove personal profile details, saved addresses, cart, saved restaurants, Eat List items, feedback and active sessions. Historical delivery addresses and coordinates are removed when deletion completes. Transaction references and amounts may be retained for accounting, refunds, fraud prevention and disputes, and provider records remain subject to their retention rules. Active orders, unresolved payments/refunds and partner obligations may delay completion; the request stays recorded for processing. Contact us about retention or a pending request.</p></section>
      <section><h2>Your choices and contact</h2><p>You can edit your profile and addresses, revoke device permissions, sign out, or request deletion. For access, correction, privacy questions or complaints contact ${this.contact()}.</p></section>`);
  }

  @Get('terms')
  terms(@Res() res: Response) {
    return this.page(res, 'Fleet24 Terms of Service', `
      <p>Fleet24 helps you order food from available restaurants for delivery within supported areas.</p>
      <h2>Accounts and orders</h2><p>Provide accurate contact and delivery information and keep your OTPs private. Restaurant availability, serviceability, delivery estimates and menu prices can change. Review the item total, taxes and fees before paying. Payment alone does not guarantee restaurant acceptance; the app shows the current order status.</p>
      <h2>Payments, cancellation and refunds</h2><p>Payments are handled by Razorpay. Cancellation availability depends on order status. If an order cannot be fulfilled, any applicable refund is processed through the original payment method; bank and provider processing times can vary. Contact support for missing items, quality concerns, payment disputes or refund status.</p>
      <h2>Support and privacy</h2><p>Contact ${this.contact()}. Our <a href="/api/v1/public/privacy">Privacy Policy</a> explains data handling and account deletion. These terms do not limit any statutory consumer rights.</p>`);
  }

  @Get('support')
  support(@Res() res: Response) {
    return this.page(res, 'Fleet24 Help & Support', `<p>For order, payment, refund, account or privacy help, contact ${this.contact()}.</p><p>Include your order number when relevant. Never include an OTP, card security code or password.</p><p>You can <a href="/api/v1/public/account-deletion">request account deletion online</a> without installing the app.</p>`);
  }

  @Get('account-deletion')
  deletion(@Res() res: Response) {
    return this.page(res, 'Delete your Fleet24 account', `
      <p>Verify the phone number linked to your account. This deletes your profile and saved personal data and signs out all sessions. Required transaction records are retained as described in our <a href="/api/v1/public/privacy">Privacy Policy</a>. Outstanding orders/payments or partner obligations can delay completion; your request remains saved.</p>
      <form id="delete-form"><label for="phone">Registered Indian mobile number</label><input id="phone" type="tel" autocomplete="tel" inputmode="tel" required pattern="(?:\\+91)?[6-9][0-9]{9}" placeholder="10-digit mobile number">
      <button id="send" type="button">Send verification code</button>
      <label for="otp">6-digit verification code</label><input id="otp" type="text" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required>
      <label><input id="confirm" type="checkbox" required> I understand and want to delete my account.</label>
      <button id="delete" type="submit">Permanently delete account</button></form>
      <p id="status" role="status" aria-live="polite"></p><p>Cannot access your registered phone or used Google without linking a phone? Contact ${this.contact()} to verify ownership and request deletion.</p>`, `
      const form=document.getElementById('delete-form'), status=document.getElementById('status'), send=document.getElementById('send'), remove=document.getElementById('delete');
      async function call(path,body,token,method='POST'){
        const res=await fetch('/api/v1/'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
        const json=await res.json();if(!res.ok)throw new Error(Array.isArray(json.message)?json.message.join(', '):json.message||'Request failed. Please try again.');return json.data||json;
      }
      send.addEventListener('click',async()=>{const phone=document.getElementById('phone');if(!phone.reportValidity())return;send.disabled=true;try{await call('auth/otp/request',{phone:phone.value.trim()});status.textContent='Verification code sent. Enter it to confirm deletion.';setTimeout(()=>send.disabled=false,60000);}catch(e){status.textContent=e.message;send.disabled=false;}});
      form.addEventListener('submit',async(e)=>{e.preventDefault();remove.disabled=true;send.disabled=true;try{
        const auth=await call('public/account-deletion/verify',{phone:document.getElementById('phone').value.trim(),otp:document.getElementById('otp').value});
        const result=await call('users/me',null,auth.tokens.accessToken,'DELETE');status.textContent=result.message;form.reset();form.hidden=true;
      }catch(e){status.textContent=e.message;remove.disabled=false;send.disabled=false;}});`);
  }

  @Post('account-deletion/verify')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  verifyForDeletion(@Body() dto: VerifyOtpDto, @Req() req: Request) {
    return this.auth.verifyOtp(dto.phone, dto.otp, req.headers['user-agent'], req.ip, true);
  }
}
