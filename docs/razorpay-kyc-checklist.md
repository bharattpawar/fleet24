# Fleet24: Razorpay KYC Checklist

Goal: open a Razorpay account for Fleet24 with the minimum paperwork, so online payments can go live.

## 1. Account type
- [ ] Choose **Individual / Sole Proprietorship** (no company registration, GST or CIN needed).
- [ ] If a Pvt Ltd or LLP is formed later, a new Razorpay account (or a business-type change request) will be needed.

## 2. What we need (minimum)
**Owner details**
- [ ] Full name, as printed on PAN
- [ ] Mobile number (receives OTP)
- [ ] Email address (receives OTP)

**Identity**
- [ ] PAN card of the owner
- [ ] Aadhaar (OTP or DigiLocker) for address proof

**Bank account**
- [ ] Account in the owner's own name (name must match PAN)
- [ ] Account number and IFSC
- [ ] Cancelled cheque or recent bank statement, if asked

**Business details**
- [ ] Business name: Fleet24
- [ ] Category: Food delivery / Marketplace
- [ ] Business address (shown on Contact Us page)
- [ ] Support email and phone number

## 3. Website or app requirements
Razorpay reviews the website before activation. A public link must show:
- [ ] Privacy Policy
- [ ] Terms & Conditions
- [ ] Refund / Cancellation Policy
- [ ] Contact Us (address, phone, email)
- [ ] What we sell, pricing and delivery details

## 4. Only if Razorpay asks later
- [ ] Udyam registration or Shop Act licence
- [ ] GST certificate
- [ ] FSSAI details (food category verification)
- [ ] Extra proof for Route / split payments, because Fleet24 is a marketplace

## 5. Steps
1. [ ] Sign up at razorpay.com and choose Individual / Proprietorship.
2. [ ] Fill business details and upload documents.
3. [ ] Add the bank account for settlements and complete verification.
4. [ ] Submit the public policy pages link.
5. [ ] Wait for activation (usually 2 to 7 working days). Test mode keeps working meanwhile.
6. [ ] Generate Live Key ID and Key Secret.
7. [ ] Developer step: add the live keys to the Render environment variables, set up the webhook, then turn on online payments.

## 6. Notes
- Keep PAN, Aadhaar, bank numbers and API secrets out of chat, email and the code repository. Enter them only on Razorpay's own pages.
- Settlements go to the owner's bank account first; restaurant and rider payouts are made separately until Route is approved.
