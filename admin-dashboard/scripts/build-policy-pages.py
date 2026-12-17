"""Regenerates the public policy pages in public/legal/. Edit the CONFIG block, then run:
   python scripts/build-policy-pages.py"""
import html, pathlib

CONFIG = {
    "name": "Fleet24",
    "email": "ADD-SUPPORT-EMAIL",     # e.g. support@yourdomain.com
    "phone": "ADD-SUPPORT-PHONE",
    "address": "ADD-BUSINESS-ADDRESS, Greater Noida, Uttar Pradesh, India",
    "updated": "17 December 2026",
}
c = {k: html.escape(v) for k, v in CONFIG.items()}

PAGES = {
"privacy": ("Privacy Policy", f"""
<p>{c['name']} ("we", "us") runs a food delivery platform that connects customers, restaurants and delivery riders. This policy explains what information we collect and how we use it.</p>
<h2>Information we collect</h2>
<ul><li><b>Account details:</b> name, mobile number and email address.</li>
<li><b>Delivery details:</b> saved addresses and the location you pick or share to place an order.</li>
<li><b>Orders:</b> items ordered, amounts, delivery status and support conversations.</li>
<li><b>Riders and restaurants:</b> identity, vehicle, business and bank details needed to verify and pay them.</li>
<li><b>Device data:</b> device type, app version and, for riders on duty, live location.</li></ul>
<h2>How we use it</h2>
<ul><li>To create your account, take orders, assign riders and deliver food.</li>
<li>To process payments and refunds through our payment partner, Razorpay. We do not store your card, UPI or bank credentials.</li>
<li>To send order updates and one-time passwords by SMS, email or app notification.</li>
<li>To prevent fraud, resolve complaints and meet legal duties.</li></ul>
<h2>Sharing</h2>
<p>We share only what is needed: your name, address and phone with the restaurant and rider fulfilling your order, and payment details with Razorpay. We do not sell personal information.</p>
<h2>Retention and your choices</h2>
<p>We keep data for as long as your account is active and as the law requires. You can ask us to correct or delete your account by writing to {c['email']}.</p>
<h2>Security</h2>
<p>Data is sent over encrypted connections and access is limited to authorised staff.</p>
<h2>Contact</h2><p>Questions about this policy: {c['email']}.</p>
"""),
"terms": ("Terms &amp; Conditions", f"""
<p>By using the {c['name']} apps or website you agree to these terms.</p>
<h2>The service</h2>
<p>{c['name']} is a platform that lets customers order food from independent restaurants and have it delivered by independent riders. Restaurants are responsible for food quality and preparation.</p>
<h2>Accounts</h2>
<p>You must give accurate details and keep your login secure. You are responsible for activity on your account.</p>
<h2>Orders and pricing</h2>
<ul><li>Prices, taxes, delivery and any other charges are shown before you pay. All prices are in Indian rupees.</li>
<li>An order is confirmed once the restaurant accepts it.</li>
<li>We serve only areas listed in the app. Orders outside them cannot be placed.</li></ul>
<h2>Payments</h2>
<p>Online payments are processed by Razorpay. Payment is taken at checkout and refunds follow our Refund &amp; Cancellation Policy.</p>
<h2>Acceptable use</h2>
<p>Do not misuse the service, place fake orders, abuse restaurants or riders, or try to disrupt the platform. We may suspend accounts that do.</p>
<h2>Liability</h2>
<p>We do our best to deliver on time, but delivery times are estimates. To the extent allowed by law, our liability is limited to the amount you paid for the affected order.</p>
<h2>Governing law</h2>
<p>These terms are governed by Indian law. Courts in Uttar Pradesh have jurisdiction.</p>
<h2>Contact</h2><p>{c['email']} | {c['phone']}</p>
"""),
"refund-policy": ("Refund &amp; Cancellation Policy", f"""
<h2>Cancelling an order</h2>
<ul><li>You can cancel before the restaurant accepts your order for a full refund.</li>
<li>After the restaurant starts preparing, the order cannot be cancelled, because the food is already being made.</li>
<li>If the restaurant or {c['name']} cancels your order, you get a full refund.</li></ul>
<h2>When you get a refund</h2>
<ul><li>The order did not arrive.</li>
<li>Items are missing or the wrong order was delivered.</li>
<li>The food was unsafe or spoilt. Please share a photo within 2 hours of delivery.</li>
<li>You were charged but the order was not placed.</li></ul>
<h2>When we may not refund</h2>
<p>Change of mind after preparation began, a wrong address entered by you, or you were unreachable at delivery.</p>
<h2>How refunds are paid</h2>
<p>Approved refunds go back to the original payment method through Razorpay and usually reach you in 5 to 7 working days, depending on your bank. For cash on delivery orders we refund to your bank account or UPI.</p>
<h2>How to ask</h2>
<p>Write to {c['email']} or call {c['phone']} with your order number.</p>
"""),
"contact": ("Contact Us", f"""
<p>We are happy to help with orders, payments, refunds or partnerships.</p>
<ul><li><b>Business name:</b> {c['name']}</li>
<li><b>Email:</b> {c['email']}</li>
<li><b>Phone:</b> {c['phone']}</li>
<li><b>Address:</b> {c['address']}</li></ul>
<p>Please include your order number so we can help faster.</p>
"""),
}

nav = " | ".join(f'<a href="/legal/{k}.html">{t}</a>' for k, (t, _) in PAGES.items())
out = pathlib.Path(__file__).resolve().parent.parent / "public" / "legal"
out.mkdir(parents=True, exist_ok=True)
for key, (title, body) in PAGES.items():
    (out / f"{key}.html").write_text(f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title} - {c['name']}</title>
<style>body{{font:16px/1.6 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:24px;color:#1a2b22}}
h1{{color:#24533f}}h2{{margin-top:1.6em;font-size:1.15em}}nav{{margin:0 0 24px;font-size:14px}}a{{color:#24533f}}
footer{{margin-top:40px;font-size:13px;color:#667}}</style></head><body>
<nav><b>{c['name']}</b> &middot; {nav}</nav>
<h1>{title}</h1><p><small>Last updated: {c['updated']}</small></p>{body}
<footer>&copy; {c['name']}. All rights reserved.</footer></body></html>
""", encoding="utf-8")
print("wrote", ", ".join(PAGES))
