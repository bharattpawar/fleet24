import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as dotenv from 'dotenv';
import { eq, and } from 'drizzle-orm';
import * as schema from './schema';

dotenv.config();

/**
 * Deterministic UUIDs for idempotent seeding of mock data into PostgreSQL.
 * Format: Standard RFC 4122 v4-shaped strings.
 */
export const SEED_DATA = {
  restaurants: [
    {
      id: 'a1000000-0000-4000-8000-000000000001',
      name: 'Amritsari Kulcha & Chaap Hub',
      slug: 'amritsari-kulcha-kp3',
      description: 'Authentic Amritsari street food, stuffed chur-chur naans, and rich gravies.',
      logoUrl: 'https://images.unsplash.com/photo-1601050690597-df0568f70950?w=1000&auto=format&fit=crop&q=80',
      isActive: true,
      outlet: {
        id: 'b1000000-0000-4000-8000-000000000001',
        name: 'Knowledge Park III Main Branch',
        phone: '+919811122001',
        address: 'Commercial Belt, Near Sharda University, Knowledge Park III',
        latitude: '28.4744000',
        longitude: '77.5040000',
        deliveryRadiusKm: '6.50',
        isAcceptingOrders: true,
        isActive: true,
      },
      categories: [
        { id: 'c1000000-0000-4000-8000-000000000001', name: 'Thalis & Combos', displayOrder: 1 },
        { id: 'c1000000-0000-4000-8000-000000000002', name: 'Starters', displayOrder: 2 },
        { id: 'c1000000-0000-4000-8000-000000000003', name: 'Main Course', displayOrder: 3 },
        { id: 'c1000000-0000-4000-8000-000000000004', name: 'Beverages', displayOrder: 4 },
        { id: 'c1000000-0000-4000-8000-000000000005', name: 'Breads', displayOrder: 5 },
      ],
      items: [
        {
          id: 'd1000000-0000-4000-8000-000000000101',
          categoryId: 'c1000000-0000-4000-8000-000000000001',
          name: 'Amritsari Chur Chur Naan Thali',
          description: 'Layered butter naan stuffed with paneer and spiced potatoes, served with dal makhani, chole, raita & mint chutney.',
          basePrice: '210.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1626074353765-517a681e40be?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
          override: { customPrice: '190.00', isAvailable: true },
        },
        {
          id: 'd1000000-0000-4000-8000-000000000102',
          categoryId: 'c1000000-0000-4000-8000-000000000002',
          name: 'Tandoori Malai Soya Chaap',
          description: 'Tender soya chunks marinated in rich cashew paste, cardamom, fresh cream and cooked crisp in clay tandoor.',
          basePrice: '180.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1567188040759-fb8a883dc6d8?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
        },
        {
          id: 'd1000000-0000-4000-8000-000000000103',
          categoryId: 'c1000000-0000-4000-8000-000000000003',
          name: 'Dal Makhani Slow Cooked',
          description: 'Slow-simmered black lentils finished with fresh white butter and rich cream overnight on coal.',
          basePrice: '160.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
          override: { customPrice: '150.00', isAvailable: true },
        },
        {
          id: 'd1000000-0000-4000-8000-000000000104',
          categoryId: 'c1000000-0000-4000-8000-000000000003',
          name: 'Paneer Butter Masala',
          description: 'Fresh cottage cheese cubes in velvety tomato satin gravy with crushed fenugreek leaves.',
          basePrice: '220.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
        },
        {
          id: 'd1000000-0000-4000-8000-000000000105',
          categoryId: 'c1000000-0000-4000-8000-000000000004',
          name: 'Patiala Sweet Lassi (Clay Kulhad)',
          description: 'Thick chilled Punjabi sweet curd topped with a dollop of fresh malai and crushed pistachios.',
          basePrice: '80.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
          override: { customPrice: '70.00', isAvailable: true },
        },
        {
          id: 'd1000000-0000-4000-8000-000000000106',
          categoryId: 'c1000000-0000-4000-8000-000000000005',
          name: 'Tandoori Butter Roti (Whole Wheat)',
          description: 'Traditional crisp tandoori roti made from whole wheat flour and brushed with desi ghee.',
          basePrice: '20.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
        },
      ],
    },
    {
      id: 'a1000000-0000-4000-8000-000000000002',
      name: 'Chowringhee Kathi Junction',
      slug: 'chowringhee-pari-chowk',
      description: 'Signature Calcutta style kathi rolls, egg parathas, and fast evening bites.',
      logoUrl: 'https://images.unsplash.com/photo-1626777552726-4a6b54c97e46?w=1000&auto=format&fit=crop&q=80',
      isActive: true,
      outlet: {
        id: 'b1000000-0000-4000-8000-000000000002',
        name: 'Pari Chowk Express',
        phone: '+919811122002',
        address: 'Metro Station Plaza, Near Alpha 1 Commercial Complex',
        latitude: '28.4682000',
        longitude: '77.5135000',
        deliveryRadiusKm: '8.00',
        isAcceptingOrders: true,
        isActive: true,
      },
      categories: [
        { id: 'c1000000-0000-4000-8000-000000000006', name: 'Kathi Rolls', displayOrder: 1 },
        { id: 'c1000000-0000-4000-8000-000000000007', name: 'Sides', displayOrder: 2 },
      ],
      items: [
        {
          id: 'd1000000-0000-4000-8000-000000000201',
          categoryId: 'c1000000-0000-4000-8000-000000000006',
          name: 'Double Egg Double Chicken Roll',
          description: 'Flaky layered laccha paratha with double farm egg wrap, spicy roasted chicken chunks, sliced onions & tangy lime sauce.',
          basePrice: '170.00',
          isVeg: false,
          imageUrl: 'https://images.unsplash.com/photo-1626777552726-4a6b54c97e46?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
          override: { customPrice: '160.00', isAvailable: true },
        },
        {
          id: 'd1000000-0000-4000-8000-000000000202',
          categoryId: 'c1000000-0000-4000-8000-000000000006',
          name: 'Paneer Tikka Roll',
          description: 'Char-grilled cottage cheese tossed in Kolkata spice blend, fresh coriander, green chillies & crisp onions.',
          basePrice: '130.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1627308595229-7830a5c91f9f?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
        },
        {
          id: 'd1000000-0000-4000-8000-000000000203',
          categoryId: 'c1000000-0000-4000-8000-000000000006',
          name: 'Crispy Soya Masala Roll',
          description: 'Spiced textured soya granules roasted with bell peppers, rolling inside golden crisp handmade paratha.',
          basePrice: '110.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1606491956689-2ea866880c84?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
        },
        {
          id: 'd1000000-0000-4000-8000-000000000204',
          categoryId: 'c1000000-0000-4000-8000-000000000007',
          name: 'Masala Fries with Peri Peri Dip',
          description: 'Golden potato fries seasoned with in-house chatpata masala and served hot.',
          basePrice: '90.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1576107232684-1279f3908594?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
          override: { customPrice: '85.00', isAvailable: true },
        },
      ],
    },
    {
      id: 'a1000000-0000-4000-8000-000000000003',
      name: 'Awadh Dum Biryani & Kebabs',
      slug: 'awadh-dum-biryani-jaghat',
      description: 'Slow-cooked royal Awadhi dum biryanis, succulent kebabs and aromatic gravies.',
      logoUrl: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=1000&auto=format&fit=crop&q=80',
      isActive: true,
      outlet: {
        id: 'b1000000-0000-4000-8000-000000000003',
        name: 'Jaghat Farm Outlet',
        phone: '+919811122003',
        address: 'Shop 14, Jaghat Farm Market, Gamma 1',
        latitude: '28.4821000',
        longitude: '77.5180000',
        deliveryRadiusKm: '5.00',
        isAcceptingOrders: true,
        isActive: true,
      },
      categories: [
        { id: 'c1000000-0000-4000-8000-000000000008', name: 'Biryani', displayOrder: 1 },
        { id: 'c1000000-0000-4000-8000-000000000009', name: 'Kebabs', displayOrder: 2 },
      ],
      items: [
        {
          id: 'd1000000-0000-4000-8000-000000000301',
          categoryId: 'c1000000-0000-4000-8000-000000000008',
          name: 'Lucknowi Chicken Dum Biryani',
          description: 'Long grain fragrant basmati rice cooked on slow dum with marinated chicken cuts, served with creamy burani raita.',
          basePrice: '260.00',
          isVeg: false,
          imageUrl: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
          override: { customPrice: '240.00', isAvailable: true },
        },
        {
          id: 'd1000000-0000-4000-8000-000000000302',
          categoryId: 'c1000000-0000-4000-8000-000000000008',
          name: 'Subz Shahi Paneer Biryani',
          description: 'Dum-cooked basmati rice layered with spiced paneer tikka, carrots, French beans and saffron milk.',
          basePrice: '210.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1645177628172-a94c1f96e6db?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
          override: { customPrice: '200.00', isAvailable: true },
        },
        {
          id: 'd1000000-0000-4000-8000-000000000303',
          categoryId: 'c1000000-0000-4000-8000-000000000009',
          name: 'Galouti Kebab Melt (4 Pcs)',
          description: 'Melt-in-mouth smoked vegetarian yam & lentil patties infused with 16 royal spices and rose water.',
          basePrice: '160.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1544025162-d76694265947?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
        },
      ],
    },
    {
      id: 'a1000000-0000-4000-8000-000000000004',
      name: 'Dakshin Tiffins & Filter Coffee',
      slug: 'dakshin-tiffins-galgotias',
      description: 'Crisp ghee podi dosas, steamed idlis, vada sambar, and authentic degree filter coffee.',
      logoUrl: 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?w=1000&auto=format&fit=crop&q=80',
      isActive: true,
      outlet: {
        id: 'b1000000-0000-4000-8000-000000000004',
        name: 'Galgotias Student Hub',
        phone: '+919811122004',
        address: 'Food Street, Opposite Galgotias Campus, Knowledge Park II',
        latitude: '28.4610000',
        longitude: '77.4980000',
        deliveryRadiusKm: '4.50',
        isAcceptingOrders: false, // Closed showcase per mock
        isActive: true,
      },
      categories: [
        { id: 'c1000000-0000-4000-8000-000000000010', name: 'Tiffins & Dosas', displayOrder: 1 },
        { id: 'c1000000-0000-4000-8000-000000000011', name: 'Hot Beverages', displayOrder: 2 },
      ],
      items: [
        {
          id: 'd1000000-0000-4000-8000-000000000401',
          categoryId: 'c1000000-0000-4000-8000-000000000010',
          name: 'Crisp Ghee Roast Masala Dosa',
          description: 'Golden fermented rice-lentil crepe smeared with spiced red chutney, potato masala and pure desi ghee.',
          basePrice: '140.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
        },
        {
          id: 'd1000000-0000-4000-8000-000000000402',
          categoryId: 'c1000000-0000-4000-8000-000000000010',
          name: 'Steamed Thatte Idli Duo with Podi',
          description: 'Puffy soft Karnataka style plate idlis drenched in gunpowder podi and warm sambar.',
          basePrice: '90.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1589301760014-d929f3979dbc?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
        },
        {
          id: 'd1000000-0000-4000-8000-000000000403',
          categoryId: 'c1000000-0000-4000-8000-000000000011',
          name: 'South Indian Degree Filter Coffee',
          description: 'Fresh decoction brewed with chicory and frothed hot in traditional brass dabarah and tumbler.',
          basePrice: '55.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
        },
      ],
    },
    {
      id: 'a1000000-0000-4000-8000-000000000005',
      name: 'Campus Chai & Bun Maska Co.',
      slug: 'campus-chai-gbu',
      description: 'Kadak ginger elaichi chai, Irani bun maska, samosas, and late-night study bites.',
      logoUrl: 'https://images.unsplash.com/photo-1571997478779-2adcbbe9ab2f?w=1000&auto=format&fit=crop&q=80',
      isActive: true,
      outlet: {
        id: 'b1000000-0000-4000-8000-000000000005',
        name: 'Gautam Buddha University Gate 2',
        phone: '+919811122005',
        address: 'GBU Main Boulevard, Sector Chi V',
        latitude: '28.4410000',
        longitude: '77.5310000',
        deliveryRadiusKm: '7.00',
        isAcceptingOrders: true,
        isActive: true,
      },
      categories: [
        { id: 'c1000000-0000-4000-8000-000000000012', name: 'Chai & Snacks', displayOrder: 1 },
      ],
      items: [
        {
          id: 'd1000000-0000-4000-8000-000000000501',
          categoryId: 'c1000000-0000-4000-8000-000000000012',
          name: 'Adrak Elaichi Cutting Chai Flask (500ml)',
          description: 'Strong full-cream milk tea boiled with fresh crushed ginger and green cardamom, serves 3-4.',
          basePrice: '120.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1571997478779-2adcbbe9ab2f?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
        },
        {
          id: 'd1000000-0000-4000-8000-000000000502',
          categoryId: 'c1000000-0000-4000-8000-000000000012',
          name: 'Classic Irani Bun Maska',
          description: 'Warm pillowy sweet pav bun sliced and generously slathered with salted Amul butter.',
          basePrice: '45.00',
          isVeg: true,
          imageUrl: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=600&auto=format&fit=crop&q=80',
          isAvailable: true,
        },
      ],
    },
  ],
};

/**
 * Grocery vertical sample data (SAMPLE ONLY - not a real catalogue; prices and stock are made up).
 * One Fleet24 Mart brand, one dark store (an outlet with vertical = 'grocery') and a small catalogue.
 */
const SAMPLE_NOTE = 'SAMPLE DATA for development - not a real product listing.';

type SeedProduct = [name: string, brand: string, packSize: string, packUnit: string, mrp: string, price: string, gst: string, isVeg: boolean, stock: number];

export const SEED_GROCERY = {
  brand: {
    id: 'a2000000-0000-4000-8000-000000000001',
    name: 'Fleet24 Mart',
    slug: 'fleet24-mart',
    description: 'Fleet24 grocery dark stores. ' + SAMPLE_NOTE,
  },
  store: {
    id: 'b2000000-0000-4000-8000-000000000001',
    name: 'Fleet24 Mart - Knowledge Park II',
    phone: '+919811122100',
    address: 'Dark store (sample), Knowledge Park II, Greater Noida',
    latitude: '28.4625000',
    longitude: '77.4950000',
    deliveryRadiusKm: '3.00',
  },
  categories: [
    { id: 'd2000000-0000-4000-8000-000000000001', parent: null, name: 'Fruits & Vegetables', slug: 'fruits-vegetables', sortOrder: 1 },
    { id: 'd2000000-0000-4000-8000-000000000002', parent: 'd2000000-0000-4000-8000-000000000001', name: 'Fresh Fruits', slug: 'fresh-fruits', sortOrder: 1 },
    { id: 'd2000000-0000-4000-8000-000000000003', parent: 'd2000000-0000-4000-8000-000000000001', name: 'Fresh Vegetables', slug: 'fresh-vegetables', sortOrder: 2 },
    { id: 'd2000000-0000-4000-8000-000000000004', parent: null, name: 'Dairy, Bread & Eggs', slug: 'dairy-bread-eggs', sortOrder: 2 },
    { id: 'd2000000-0000-4000-8000-000000000005', parent: null, name: 'Atta, Rice & Dal', slug: 'atta-rice-dal', sortOrder: 3 },
    { id: 'd2000000-0000-4000-8000-000000000006', parent: null, name: 'Snacks & Drinks', slug: 'snacks-drinks', sortOrder: 4 },
  ],
  /** Keyed by category id. Brand names are generic on purpose. */
  products: {
    'd2000000-0000-4000-8000-000000000002': [
      ['Banana (Robusta)', 'Fresh', '6', 'pcs', '60.00', '48.00', '0.00', true, 80],
      ['Apple (Shimla)', 'Fresh', '1', 'kg', '220.00', '189.00', '0.00', true, 40],
      ['Pomegranate', 'Fresh', '500', 'g', '140.00', '119.00', '0.00', true, 30],
    ],
    'd2000000-0000-4000-8000-000000000003': [
      ['Onion', 'Fresh', '1', 'kg', '50.00', '39.00', '0.00', true, 120],
      ['Tomato (Hybrid)', 'Fresh', '500', 'g', '30.00', '24.00', '0.00', true, 90],
      ['Potato', 'Fresh', '1', 'kg', '40.00', '32.00', '0.00', true, 150],
      ['Coriander Leaves', 'Fresh', '100', 'g', '20.00', '15.00', '0.00', true, 4],
    ],
    'd2000000-0000-4000-8000-000000000004': [
      ['Toned Milk', 'Sample Dairy', '500', 'ml', '28.00', '28.00', '0.00', true, 60],
      ['Paneer', 'Sample Dairy', '200', 'g', '95.00', '89.00', '5.00', true, 25],
      ['Brown Bread', 'Sample Bakery', '400', 'g', '55.00', '50.00', '0.00', true, 20],
      ['Farm Eggs', 'Sample Farms', '6', 'pcs', '60.00', '54.00', '0.00', false, 35],
      ['Curd', 'Sample Dairy', '400', 'g', '50.00', '47.00', '5.00', true, 0],
    ],
    'd2000000-0000-4000-8000-000000000005': [
      ['Whole Wheat Atta', 'Sample Mills', '5', 'kg', '285.00', '249.00', '0.00', true, 30],
      ['Basmati Rice', 'Sample Mills', '1', 'kg', '160.00', '135.00', '5.00', true, 40],
      ['Toor Dal', 'Sample Mills', '1', 'kg', '180.00', '159.00', '0.00', true, 35],
      ['Sugar', 'Sample Mills', '1', 'kg', '55.00', '48.00', '5.00', true, 50],
    ],
    'd2000000-0000-4000-8000-000000000006': [
      ['Salted Potato Chips', 'Sample Snacks', '52', 'g', '20.00', '20.00', '12.00', true, 100],
      ['Masala Namkeen', 'Sample Snacks', '200', 'g', '55.00', '49.00', '12.00', true, 45],
      ['Cola Soft Drink', 'Sample Drinks', '750', 'ml', '45.00', '40.00', '28.00', true, 60],
      ['Packaged Drinking Water', 'Sample Drinks', '1', 'L', '20.00', '20.00', '18.00', true, 200],
    ],
  } as Record<string, SeedProduct[]>,
};

async function seedGrocery(db: ReturnType<typeof drizzle<typeof schema>>) {
  const { brand, store } = SEED_GROCERY;
  await db
    .insert(schema.restaurants)
    .values({ ...brand, vertical: 'grocery', isActive: true })
    .onConflictDoUpdate({
      target: schema.restaurants.id,
      set: { name: brand.name, description: brand.description, vertical: 'grocery', updatedAt: new Date() },
    });

  await db
    .insert(schema.restaurantOutlets)
    .values({ ...store, restaurantId: brand.id, vertical: 'grocery', isAcceptingOrders: true, isActive: true })
    .onConflictDoUpdate({
      target: schema.restaurantOutlets.id,
      set: { ...store, vertical: 'grocery', updatedAt: new Date() },
    });

  for (let day = 0; day <= 6; day++) {
    const existing = await db.query.outletOperatingHours.findFirst({
      where: and(eq(schema.outletOperatingHours.outletId, store.id), eq(schema.outletOperatingHours.dayOfWeek, day)),
    });
    if (!existing) {
      await db.insert(schema.outletOperatingHours).values({
        outletId: store.id,
        dayOfWeek: day,
        openTime: '06:00:00',
        closeTime: '23:59:00',
        isClosed: false,
      });
    }
  }

  // Parents come first in the list, so the self-reference is always satisfied.
  for (const cat of SEED_GROCERY.categories) {
    await db
      .insert(schema.productCategories)
      .values({ id: cat.id, parentId: cat.parent, name: cat.name, slug: cat.slug, sortOrder: cat.sortOrder })
      .onConflictDoUpdate({
        target: schema.productCategories.id,
        set: { parentId: cat.parent, name: cat.name, slug: cat.slug, sortOrder: cat.sortOrder, updatedAt: new Date() },
      });
  }

  let productCount = 0;
  for (const [categoryId, list] of Object.entries(SEED_GROCERY.products)) {
    for (const [name, brandName, packSize, packUnit, mrp, sellingPrice, gstRate, isVeg, stock] of list) {
      productCount++;
      const id = `e2000000-0000-4000-8000-${String(productCount).padStart(12, '0')}`;
      const product = { categoryId, name, brand: brandName, description: SAMPLE_NOTE, packSize, packUnit, mrp, sellingPrice, gstRate, isVeg };
      await db
        .insert(schema.products)
        .values({ id, ...product })
        .onConflictDoUpdate({ target: schema.products.id, set: { ...product, updatedAt: new Date() } });

      // Stock is only set on first insert so re-running the seed does not wipe real test movements.
      const inserted = await db
        .insert(schema.storeInventory)
        .values({ outletId: store.id, productId: id, onHand: stock, lowStockThreshold: 5 })
        .onConflictDoNothing()
        .returning({ id: schema.storeInventory.id });
      if (inserted.length && stock > 0) {
        await db.insert(schema.inventoryMovements).values({
          outletId: store.id,
          productId: id,
          type: 'restock',
          quantity: stock,
          reason: 'Initial sample stock (seed)',
        });
      }
    }
  }
  return productCount;
}

async function seedDatabase() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    console.error('[Seed Error] DATABASE_URL is not set.');
    process.exit(1);
  }

  // Safety Check: Never allow seeding production
  if (process.env.NODE_ENV === 'production') {
    console.error('[Seed Safety Violation] Seeding is strictly forbidden in production mode.');
    process.exit(1);
  }

  // Verify connection target is localhost/5434/fleet24_dev or Supabase
  const parsed = new URL(connectionString);
  const isDevTarget =
    ((parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
      parsed.pathname.includes('fleet24_dev')) ||
    parsed.hostname.includes('supabase.com');

  if (!isDevTarget) {
    console.error(
      `[Seed Safety Violation] Target database '${parsed.hostname}:${parsed.port}${parsed.pathname}' does not match expected development database.`,
    );
    process.exit(1);
  }

  console.log(`[Seed] Connecting to PostgreSQL database at ${parsed.hostname}:${parsed.port || 5432}${parsed.pathname}...`);

  const pool = new Pool({
    connectionString,
    ssl: parsed.hostname.includes('supabase.com') ? { rejectUnauthorized: false } : undefined,
    max: 1,
    connectionTimeoutMillis: 10000,
  });

  const db = drizzle(pool, { schema });

  let restaurantsCount = 0;
  let outletsCount = 0;
  let operatingHoursCount = 0;
  let categoriesCount = 0;
  let menuItemsCount = 0;
  let overridesCount = 0;

  try {
    for (const rData of SEED_DATA.restaurants) {
      // 1. Upsert Restaurant
      const existingRestaurant = await db.query.restaurants.findFirst({
        where: eq(schema.restaurants.slug, rData.slug),
      });

      let restaurantId = rData.id;
      if (existingRestaurant) {
        restaurantId = existingRestaurant.id;
        await db
          .update(schema.restaurants)
          .set({
            name: rData.name,
            description: rData.description,
            logoUrl: rData.logoUrl,
            isActive: rData.isActive,
            updatedAt: new Date(),
          })
          .where(eq(schema.restaurants.id, restaurantId));
      } else {
        await db.insert(schema.restaurants).values({
          id: restaurantId,
          name: rData.name,
          slug: rData.slug,
          description: rData.description,
          logoUrl: rData.logoUrl,
          isActive: rData.isActive,
        });
      }
      restaurantsCount++;

      // 2. Upsert Outlet
      const existingOutlet = await db.query.restaurantOutlets.findFirst({
        where: eq(schema.restaurantOutlets.id, rData.outlet.id),
      });

      if (existingOutlet) {
        await db
          .update(schema.restaurantOutlets)
          .set({
            name: rData.outlet.name,
            phone: rData.outlet.phone,
            address: rData.outlet.address,
            latitude: rData.outlet.latitude,
            longitude: rData.outlet.longitude,
            deliveryRadiusKm: rData.outlet.deliveryRadiusKm,
            isAcceptingOrders: rData.outlet.isAcceptingOrders,
            isActive: rData.outlet.isActive,
            updatedAt: new Date(),
          })
          .where(eq(schema.restaurantOutlets.id, rData.outlet.id));
      } else {
        await db.insert(schema.restaurantOutlets).values({
          id: rData.outlet.id,
          restaurantId,
          name: rData.outlet.name,
          phone: rData.outlet.phone,
          address: rData.outlet.address,
          latitude: rData.outlet.latitude,
          longitude: rData.outlet.longitude,
          deliveryRadiusKm: rData.outlet.deliveryRadiusKm,
          isAcceptingOrders: rData.outlet.isAcceptingOrders,
          isActive: rData.outlet.isActive,
        });
      }
      outletsCount++;

      // 3. Operating Hours (Sunday = 0 through Saturday = 6)
      for (let day = 0; day <= 6; day++) {
        const existingHour = await db.query.outletOperatingHours.findFirst({
          where: and(
            eq(schema.outletOperatingHours.outletId, rData.outlet.id),
            eq(schema.outletOperatingHours.dayOfWeek, day),
          ),
        });

        if (!existingHour) {
          await db.insert(schema.outletOperatingHours).values({
            outletId: rData.outlet.id,
            dayOfWeek: day,
            openTime: '08:00:00',
            closeTime: '23:30:00',
            isClosed: false,
          });
        }
        operatingHoursCount++;
      }

      // 4. Menu Categories
      const categoryMap = new Map<string, string>(); // categoryId -> DB UUID
      for (const cat of rData.categories) {
        const existingCategory = await db.query.menuCategories.findFirst({
          where: and(
            eq(schema.menuCategories.restaurantId, restaurantId),
            eq(schema.menuCategories.name, cat.name),
          ),
        });

        let catId = cat.id;
        if (existingCategory) {
          catId = existingCategory.id;
          await db
            .update(schema.menuCategories)
            .set({
              displayOrder: cat.displayOrder,
              isActive: true,
            })
            .where(eq(schema.menuCategories.id, catId));
        } else {
          await db.insert(schema.menuCategories).values({
            id: catId,
            restaurantId,
            name: cat.name,
            displayOrder: cat.displayOrder,
            isActive: true,
          });
        }
        categoryMap.set(cat.id, catId);
        categoriesCount++;
      }

      // 5. Menu Items & Overrides
      for (const item of rData.items) {
        const mappedCatId = categoryMap.get(item.categoryId) || item.categoryId;

        const existingItem = await db.query.menuItems.findFirst({
          where: eq(schema.menuItems.id, item.id),
        });

        if (existingItem) {
          await db
            .update(schema.menuItems)
            .set({
              name: item.name,
              description: item.description,
              basePrice: item.basePrice,
              isVeg: item.isVeg,
              imageUrl: item.imageUrl,
              isAvailable: item.isAvailable,
              categoryId: mappedCatId,
              updatedAt: new Date(),
            })
            .where(eq(schema.menuItems.id, item.id));
        } else {
          await db.insert(schema.menuItems).values({
            id: item.id,
            restaurantId,
            categoryId: mappedCatId,
            name: item.name,
            description: item.description,
            basePrice: item.basePrice,
            isVeg: item.isVeg,
            imageUrl: item.imageUrl,
            isAvailable: item.isAvailable,
          });
        }
        menuItemsCount++;

        // Outlet Override if custom price or availability is present
        if (item.override) {
          const existingOverride = await db.query.outletMenuItemOverrides.findFirst({
            where: and(
              eq(schema.outletMenuItemOverrides.outletId, rData.outlet.id),
              eq(schema.outletMenuItemOverrides.menuItemId, item.id),
            ),
          });

          if (existingOverride) {
            await db
              .update(schema.outletMenuItemOverrides)
              .set({
                customPrice: item.override.customPrice,
                isAvailable: item.override.isAvailable,
                updatedAt: new Date(),
              })
              .where(eq(schema.outletMenuItemOverrides.id, existingOverride.id));
          } else {
            await db.insert(schema.outletMenuItemOverrides).values({
              outletId: rData.outlet.id,
              menuItemId: item.id,
              customPrice: item.override.customPrice,
              isAvailable: item.override.isAvailable,
            });
          }
          overridesCount++;
        }
      }
    }

    const groceryProducts = await seedGrocery(db);

    console.log('[Seed Completed Successfully]');
    console.log(`- Restaurants seeded/updated: ${restaurantsCount}`);
    console.log(`- Restaurant Outlets seeded/updated: ${outletsCount}`);
    console.log(`- Operating Hours records seeded: ${operatingHoursCount}`);
    console.log(`- Menu Categories seeded/updated: ${categoriesCount}`);
    console.log(`- Menu Items seeded/updated: ${menuItemsCount}`);
    console.log(`- Outlet Item Overrides seeded/updated: ${overridesCount}`);
    console.log(`- Grocery: 1 dark store, ${SEED_GROCERY.categories.length} categories, ${groceryProducts} sample products`);
  } catch (error) {
    console.error('[Seed Error Occurred]', error);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

seedDatabase().catch((err) => {
  console.error('[Seed Unhandled Failure]', err);
  process.exit(1);
});
