/**
 * Creates the one Dodo Payments product Fleet24 charges every order against: a one-time INR
 * product with pay-what-you-want pricing, so the backend can set each order's exact amount.
 *
 *   DODO_PAYMENTS_API_KEY=... pnpm dodo:setup --tax-category <category>
 *
 * Runs against test mode unless DODO_PAYMENTS_ENVIRONMENT=live_mode. Prints the product id to
 * put in DODO_ORDER_PRODUCT_ID. Creates a new product each run; it never changes existing ones.
 *
 * Dodo only offers these tax categories: digital_products, saas, e_book, edtech, live_tutoring.
 * None describes restaurant food delivery. Pick one only after confirming with Dodo support
 * which category they want for Fleet24; the choice is deliberately not defaulted here.
 */
import 'dotenv/config';
import DodoPayments from 'dodopayments';

const TAX_CATEGORIES = ['digital_products', 'saas', 'e_book', 'edtech', 'live_tutoring'] as const;

async function main() {
  const apiKey = process.env.DODO_PAYMENTS_API_KEY;
  if (!apiKey) throw new Error('Set DODO_PAYMENTS_API_KEY first.');
  const environment = process.env.DODO_PAYMENTS_ENVIRONMENT === 'live_mode' ? 'live_mode' : 'test_mode';

  const flag = process.argv.indexOf('--tax-category');
  const taxCategory = flag > -1 ? process.argv[flag + 1] : undefined;
  if (!taxCategory || !(TAX_CATEGORIES as readonly string[]).includes(taxCategory)) {
    throw new Error(`Pass --tax-category with one of: ${TAX_CATEGORIES.join(', ')} (agree it with Dodo first).`);
  }

  const client = new DodoPayments({ bearerToken: apiKey, environment });
  const product = await client.products.create({
    name: 'Fleet24 order',
    description: 'Payment for a Fleet24 order. The amount is set per order by Fleet24.',
    tax_category: taxCategory as (typeof TAX_CATEGORIES)[number],
    price: {
      type: 'one_time_price',
      currency: 'INR',
      price: 100, // minimum: ₹1.00 (paise)
      pay_what_you_want: true,
      tax_inclusive: true,
      discount: 0,
      purchasing_power_parity: false,
    },
  });

  console.log(`Created Dodo product in ${environment}:`);
  console.log(`DODO_ORDER_PRODUCT_ID=${product.product_id}`);
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
