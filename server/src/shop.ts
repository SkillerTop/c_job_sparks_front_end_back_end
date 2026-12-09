import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { AuthenticatedPrincipal, SpendableSparkType } from './domain.js';
import { canPurchase, canViewShop } from './domain.js';
import { badRequest, conflict, forbidden, notFound } from './errors.js';
import { employeeBalances, postLedgerOperation } from './ledger.js';
import { listFulfillmentContacts, listRewardFulfillments, type FulfillmentKind } from './fulfillment.js';
import { maybeOne, one, rows } from './sql.js';

export const SHOP_LOCATIONS = ['Ukraine', 'Poland', 'Bulgaria'] as const;
export type ShopLocation = typeof SHOP_LOCATIONS[number];
export interface SparkPriceComponent { sparkType: SpendableSparkType; amount: number }

export interface AdminProductInput {
  id?: string | undefined;
  name: string;
  description: string;
  availableLocations: ShopLocation[];
  imageUrl?: string | null | undefined;
  category: 'Merch' | 'Subscription' | 'Certificate' | 'Tool' | 'Service' | 'Other';
  rarity: 'Common' | 'Rare' | 'Epic' | 'Legendary';
  price: number;
  priceSparkType: SpendableSparkType;
  priceComponents?: SparkPriceComponent[] | undefined;
  productType: 'Consumable' | 'Activatable' | 'Permanent';
  durationHours: number | null;
  stock: number | null;
  isActive: boolean;
  isFeatured: boolean;
  isLimited: boolean;
  availableFrom: string | null;
  availableUntil: string | null;
  fulfillmentKind: FulfillmentKind;
  fulfillmentContactId: string | null;
  effectCode?: ('theme_unlock' | 'profile_frame' | 'badge_unlock' | 'focus_mode' |
    'double_white' | 'streak_shield' | 'mission_reroll' | 'mystery_pack') | undefined;
}

interface ProductRow {
  id: string;
  version_id: string;
  name: string;
  description: string | null;
  available_locations: ShopLocation[];
  category: string;
  rarity: string;
  price_spark_type: SpendableSparkType;
  price_amount: string | number;
  price_components: unknown;
  effect_code: string | null;
  effect_configuration: Record<string, unknown>;
  fulfillment_kind: FulfillmentKind;
  fulfillment_contact_id: string | null;
  is_featured: boolean;
  is_limited: boolean;
  available_from: Date | string;
  available_to: Date | string | null;
  inventory_ttl_seconds: string | number | null;
  created_at: Date | string;
  image_url: string | null;
  available_quantity: string | number | null;
}

const productSelect = `
  SELECT p.id, pv.id AS version_id, pv.name, COALESCE(pv.description, pv.short_description) AS description,
         sc.name AS category, pv.available_locations, pv.rarity, pv.price_spark_type, pv.price_amount, pv.price_components, pv.effect_code,
         pv.effect_configuration, pv.fulfillment_kind, pv.fulfillment_contact_id, pv.is_featured, pv.is_limited, pv.available_from, pv.available_to,
         pv.inventory_ttl_seconds, pv.created_at,
         CASE WHEN ma.id IS NULL THEN NULL ELSE '/api/v1/media/' || ma.id::text END AS image_url,
         ps.available_quantity
    FROM app.products p
    JOIN app.shop_categories sc ON sc.id=p.category_id
    JOIN LATERAL (
      SELECT value.* FROM app.product_versions value
       WHERE value.product_id=p.id AND value.status='Active'
         AND value.available_from <= clock_timestamp()
         AND (value.available_to IS NULL OR value.available_to > clock_timestamp())
       ORDER BY value.version DESC LIMIT 1
    ) pv ON true
    LEFT JOIN app.product_stock ps ON ps.product_id=p.id
    LEFT JOIN LATERAL (
      SELECT asset.id FROM app.product_media pm
      JOIN app.media_assets asset ON asset.id=pm.media_asset_id AND asset.status='Ready'
      WHERE pm.product_version_id=pv.id
      ORDER BY (pm.purpose='Thumbnail') DESC, pm.sort_order LIMIT 1
    ) ma ON true`;

const iso = (value: Date | string | null) => (value ? new Date(value).toISOString() : null);

const validPriceComponents = (value: unknown): value is SparkPriceComponent[] => Array.isArray(value) &&
  value.length >= 1 && value.length <= 3 &&
  value.every((component) => component && typeof component === 'object' &&
    ['White', 'Yellow', 'Blue'].includes((component as SparkPriceComponent).sparkType) &&
    Number.isSafeInteger((component as SparkPriceComponent).amount) && (component as SparkPriceComponent).amount > 0) &&
  new Set(value.map((component) => (component as SparkPriceComponent).sparkType)).size === value.length;

const priceComponentsFrom = (value: unknown, sparkType: SpendableSparkType, amount: string | number) =>
  validPriceComponents(value) ? value : [{ sparkType, amount: Number(amount) }];

const normalizePriceComponents = (input: AdminProductInput) => {
  const components = input.priceComponents?.length
    ? input.priceComponents
    : [{ sparkType: input.priceSparkType, amount: input.price }];
  if (!validPriceComponents(components))
    throw badRequest('PRODUCT_PRICE_INVALID', 'Configure one to three unique positive whole-number Spark prices.');
  return components;
};

const productTypeFrom = (product: ProductRow): AdminProductInput['productType'] => {
  const configured = product.effect_configuration?.productType;
  if (configured === 'Consumable' || configured === 'Activatable' || configured === 'Permanent') return configured;
  return product.inventory_ttl_seconds ? 'Activatable' : 'Permanent';
};

const mapProduct = (product: ProductRow) => {
  const priceComponents = priceComponentsFrom(product.price_components, product.price_spark_type, product.price_amount);
  const primaryPrice = priceComponents[0]!;
  return ({
    id: product.id,
    name: product.name,
    description: product.description ?? '',
    availableLocations: product.available_locations,
    imageUrl: product.image_url,
    imageSrcSet: product.image_url
      ? [320, 640, 960].map((width) => `${product.image_url}?width=${width} ${width}w`).join(', ')
      : null,
    imageSizes: '(max-width: 40rem) 45vw, 18rem',
    icon: 'Sparkles',
    category: product.category,
    rarity: product.rarity,
    priceComponents,
    price: primaryPrice.amount,
    priceSparkType: primaryPrice.sparkType,
    productType: productTypeFrom(product),
    durationHours: product.inventory_ttl_seconds ? Number(product.inventory_ttl_seconds) / 3600 : null,
    stock: product.is_limited ? Number(product.available_quantity ?? 0) : null,
    isActive: true,
    isFeatured: product.is_featured,
    isLimited: product.is_limited,
    availableFrom: iso(product.available_from),
    availableUntil: iso(product.available_to),
    createdAt: iso(product.created_at),
    effectCode: product.effect_code ?? undefined,
    fulfillmentKind: product.fulfillment_kind,
    fulfillmentContactId: product.fulfillment_contact_id,
  });
};

export const shopSnapshot = async (db: PoolClient, principal: AuthenticatedPrincipal, location?: ShopLocation) => {
  if (!canViewShop(principal.role)) throw forbidden('The Reward Shop is not available for your role.');
  const personalShopAccess = canPurchase(principal.role);
  const products = (await rows<ProductRow>(
    db,
    `${productSelect}
      WHERE p.is_active AND p.deleted_at IS NULL AND sc.is_active AND pv.is_purchasable
        AND ($1::text IS NULL OR pv.available_locations @> ARRAY[$1]::text[])
      ORDER BY pv.is_featured DESC, pv.sort_order, pv.name`,
    [location ?? null],
  )).map(mapProduct);
  const balances = await employeeBalances(db, principal.employeeId);
  const inventoryRows = await rows<ProductRow & {
    inventory_id: string;
    purchaseId: string;
    status: string;
    activatedAt: Date | string | null;
    expiresAt: Date | string | null;
    itemCreatedAt: Date | string;
  }>(
    db,
    `SELECT ii.id AS inventory_id, pi.purchase_id AS "purchaseId",
            CASE ii.status WHEN 'Available' THEN 'Owned' ELSE ii.status END AS status,
            ii.activated_at AS "activatedAt", ii.expires_at AS "expiresAt", ii.acquired_at AS "itemCreatedAt",
            p.id,pv.id AS version_id,pv.name,COALESCE(pv.description,pv.short_description) AS description,
            category.name AS category,pv.available_locations,pv.rarity,pv.price_spark_type,pv.price_amount,pv.price_components,pv.effect_code,
            pv.effect_configuration,pv.fulfillment_kind,pv.fulfillment_contact_id,pv.is_featured,pv.is_limited,pv.available_from,pv.available_to,
            pv.inventory_ttl_seconds,pv.created_at,NULL::text AS image_url,stock.available_quantity
       FROM app.inventory_items ii
       JOIN app.purchase_items pi ON pi.id=ii.purchase_item_id
       JOIN app.products p ON p.id=ii.product_id
       JOIN app.product_versions pv ON pv.id=ii.product_version_id
       JOIN app.shop_categories category ON category.id=p.category_id
       LEFT JOIN app.product_stock stock ON stock.product_id=p.id
      WHERE ii.owner_employee_id=$1
      ORDER BY ii.acquired_at DESC`,
    [principal.employeeId],
  );
  const productsById = new Map(products.map((product) => [product.id, product]));
  const inventory = inventoryRows.map((item) => ({
    id: item.inventory_id,
    purchaseId: item.purchaseId,
    status: item.status,
    activatedAt: iso(item.activatedAt),
    expiresAt: iso(item.expiresAt),
    createdAt: iso(item.itemCreatedAt),
    product: productsById.get(item.id) ?? mapProduct(item),
  }));
  const purchaseRows = await rows<any>(
    db,
    `SELECT le.id::text AS id, sa.spark_type AS "sparkType", le.amount,
            CASE WHEN op.operation_type='Purchase' THEN 'purchase' ELSE 'adjustment' END AS "transactionType",
            pu.id AS "relatedPurchaseId",
            le.description, le.occurred_at AS "createdAt"
       FROM app.spark_ledger_entries le
       JOIN app.spark_accounts sa ON sa.id=le.account_id
       JOIN app.spark_operations op ON op.id=le.operation_id
       LEFT JOIN app.purchases pu ON pu.spark_operation_id=op.id
      WHERE sa.employee_id=$1 AND op.operation_type IN ('Purchase','AdministrativeAdjustment','Reversal')
      ORDER BY le.occurred_at DESC, le.id DESC LIMIT 100`,
    [principal.employeeId],
  );
  const purchases = purchaseRows.map((entry) => ({
    ...entry,
    amount: Number(entry.amount),
    createdAt: iso(entry.createdAt),
  }));
  const visibleBalances = !personalShopAccess
    ? { White: 0, Yellow: 0, Blue: 0 }
    : { White: balances.White, Yellow: balances.Yellow, Blue: balances.Blue };
  return {
    products,
    balances: visibleBalances,
    inventory: personalShopAccess ? inventory : [],
    transactions: personalShopAccess ? purchases : [],
    fulfillmentContacts: await listFulfillmentContacts(db),
    identity: { id: principal.employeeId, email: principal.email, authenticated: true },
  };
};

export const purchaseProduct = async (
  db: PoolClient,
  principal: AuthenticatedPrincipal,
  productId: string,
  requestId: string,
  location: ShopLocation,
) => {
  if (!canPurchase(principal.role)) throw forbidden('Your role can view the shop but cannot purchase items.');
  const product = await one<ProductRow>(
    db,
    `${productSelect}
      WHERE p.id=$1 AND p.is_active AND p.deleted_at IS NULL AND sc.is_active AND pv.is_purchasable
        AND pv.available_locations @> ARRAY[$2]::text[]
      FOR UPDATE OF p`,
    [productId, location],
  ).catch(() => {
    throw notFound('Available product');
  });
  let isPreorder = false;
  if (product.is_limited) {
    const stock = await one<{ available_quantity: string | number }>(
      db,
      `SELECT available_quantity FROM app.product_stock WHERE product_id=$1 FOR UPDATE`,
      [productId],
    );
    isPreorder = Number(stock.available_quantity) < 1;
    if (isPreorder && product.fulfillment_kind === 'Virtual')
      throw conflict('PREORDER_NOT_AVAILABLE', 'Pre-orders are not available for digital rewards.');
  }
  if (productTypeFrom(product) !== 'Consumable') {
    const owned = await maybeOne<{ id: string }>(db, `SELECT id FROM app.inventory_items
      WHERE owner_employee_id=$1 AND product_id=$2 AND status IN ('Available','Active')
      ORDER BY acquired_at DESC LIMIT 1 FOR UPDATE`, [principal.employeeId, product.id]);
    if (owned) throw conflict('ALREADY_OWNED', 'You already own an available copy of this item.');
  }
  const purchaseId = randomUUID();
  const purchaseItemId = randomUUID();
  const inventoryId = randomUUID();
  const priceComponents = priceComponentsFrom(product.price_components, product.price_spark_type, product.price_amount);
  const primaryPrice = priceComponents[0]!;
  const ledger = await postLedgerOperation(db, {
    operationType: 'Purchase',
    actorUserId: principal.userId,
    subjectEmployeeId: principal.employeeId,
    sourceType: 'Purchase',
    sourceId: purchaseId,
    requestId,
    description: `${isPreorder ? 'Pre-ordered' : 'Purchased'} ${product.name}.`,
    entries: priceComponents.map((component) => ({
      employeeId: principal.employeeId,
      sparkType: component.sparkType,
      amount: -component.amount,
      entryKind: 'Debit',
      sourceType: 'Purchase',
      sourceId: purchaseId,
      description: `${isPreorder ? 'Pre-ordered' : 'Purchased'} ${product.name}.`,
    })),
  });
  await db.query(
    `INSERT INTO app.purchases
      (id, employee_id, spark_operation_id, total_price_spark_type, total_price_amount, price_components, metadata)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb)`,
    [purchaseId, principal.employeeId, ledger.operationId, primaryPrice.sparkType, primaryPrice.amount,
      JSON.stringify(priceComponents), JSON.stringify({ requestId, location, isPreorder })],
  );
  await db.query(
    `INSERT INTO app.purchase_items
      (id, purchase_id, product_id, product_version_id, product_name_snapshot, effect_code_snapshot,
       effect_configuration_snapshot, quantity, unit_price_spark_type, unit_price_amount, unit_price_components)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,1,$8,$9,$10::jsonb)`,
    [
      purchaseItemId,
      purchaseId,
      product.id,
      product.version_id,
      product.name,
      product.effect_code,
      JSON.stringify(product.effect_configuration),
      primaryPrice.sparkType,
      primaryPrice.amount,
      JSON.stringify(priceComponents),
    ],
  );
  await db.query(
    `INSERT INTO app.inventory_items
      (id, owner_employee_id, purchase_item_id, product_id, product_version_id,
       effect_code, effect_configuration)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [
      inventoryId,
      principal.employeeId,
      purchaseItemId,
      product.id,
      product.version_id,
      product.effect_code,
      JSON.stringify(product.effect_configuration),
    ],
  );
  await db.query(
    `INSERT INTO app.inventory_events (inventory_item_id, event_type, actor_user_id)
     VALUES ($1,'Created',$2)`,
    [inventoryId, principal.userId],
  );
  if (product.is_limited && !isPreorder) {
    await db.query(
      `INSERT INTO app.stock_movements
        (product_id, product_version_id, quantity_delta, balance_after, reason, source_type, source_id, actor_user_id)
       VALUES ($1,$2,-1,0,'Purchase','Purchase',$3,$4)`,
      [product.id, product.version_id, purchaseId, principal.userId],
    );
  }
  return {
    purchase: {
      id: purchaseId,
      userId: principal.employeeId,
      productId: product.id,
      productName: product.name,
      priceComponents,
      pricePaid: primaryPrice.amount,
      sparkTypePaid: primaryPrice.sparkType,
      isPreorder,
      status: 'Completed',
      createdAt: new Date().toISOString(),
    },
    inventoryItem: {
      id: inventoryId,
      purchaseId,
      status: 'Owned',
      activatedAt: null,
      expiresAt: null,
      createdAt: new Date().toISOString(),
      product: mapProduct(product),
    },
  };
};

export const activateInventoryItem = async (
  db: PoolClient,
  principal: AuthenticatedPrincipal,
  inventoryId: string,
) => {
  const item = await one<{
    id: string;
    effect_code: string | null;
    effect_configuration: Record<string, unknown>;
    status: string;
    inventory_ttl_seconds: string | number | null;
  }>(
    db,
    `SELECT ii.id, ii.effect_code, ii.effect_configuration, ii.status, pv.inventory_ttl_seconds
       FROM app.inventory_items ii
       JOIN app.product_versions pv ON pv.id=ii.product_version_id
      WHERE ii.id=$1 AND ii.owner_employee_id=$2 FOR UPDATE OF ii`,
    [inventoryId, principal.employeeId],
  ).catch(() => {
    throw notFound('Inventory item');
  });
  if (!item.effect_code) throw conflict('PRODUCT_NOT_ACTIVATABLE', 'This product has no digital effect to activate.');
  if (item.status !== 'Available') throw conflict('INVENTORY_STATE', 'This item is not available for activation.');
  if (!['theme_unlock', 'profile_frame', 'badge_unlock', 'focus_mode'].includes(item.effect_code))
    throw conflict('EFFECT_NOT_SUPPORTED', 'This product effect is not enabled.');
  const expiresAt = item.inventory_ttl_seconds
    ? new Date(Date.now() + Number(item.inventory_ttl_seconds) * 1000)
    : null;
  await db.query(
    `UPDATE app.inventory_items SET status='Active', activated_at=clock_timestamp(), expires_at=$2 WHERE id=$1`,
    [inventoryId, expiresAt],
  );
  await db.query(
    `INSERT INTO app.inventory_events (inventory_item_id, event_type, actor_user_id)
     VALUES ($1,'Activated',$2)`,
    [inventoryId, principal.userId],
  );
  await db.query(
    `INSERT INTO app.effect_grants
      (id, inventory_item_id, employee_id, effect_code, payload, expires_at)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6)`,
    [randomUUID(), inventoryId, principal.employeeId, item.effect_code, JSON.stringify(item.effect_configuration), expiresAt],
  );
};

const inferEffectCode = (input: AdminProductInput) => {
  if (input.fulfillmentKind !== 'Virtual') return null;
  if (input.effectCode) return input.effectCode;
  const name = input.name.toLowerCase();
  if (name.includes('frame')) return 'profile_frame' as const;
  if (name.includes('badge')) return 'badge_unlock' as const;
  return null;
};

export const shopAdminSnapshot = async (db: PoolClient) => {
  const products = (await rows<ProductRow & { product_is_active: boolean }>(db, `
    SELECT p.id,p.is_active AS product_is_active,pv.id AS version_id,pv.name,
           COALESCE(pv.description,pv.short_description) AS description,sc.name AS category,pv.available_locations,pv.rarity,
           pv.price_spark_type,pv.price_amount,pv.price_components,pv.effect_code,pv.effect_configuration,pv.fulfillment_kind,pv.fulfillment_contact_id,pv.is_featured,pv.is_limited,
           pv.available_from,pv.available_to,pv.inventory_ttl_seconds,pv.created_at,
           CASE WHEN ma.id IS NULL THEN NULL ELSE '/api/v1/media/' || ma.id::text END AS image_url,
           ps.available_quantity
      FROM app.products p JOIN app.shop_categories sc ON sc.id=p.category_id
      JOIN LATERAL (SELECT value.* FROM app.product_versions value WHERE value.product_id=p.id
        ORDER BY value.version DESC LIMIT 1) pv ON true
      LEFT JOIN app.product_stock ps ON ps.product_id=p.id
      LEFT JOIN LATERAL (SELECT asset.id FROM app.product_media media
        JOIN app.media_assets asset ON asset.id=media.media_asset_id AND asset.status='Ready'
        WHERE media.product_version_id=pv.id ORDER BY (media.purpose='Thumbnail') DESC,media.sort_order LIMIT 1) ma ON true
      WHERE p.deleted_at IS NULL
      ORDER BY pv.created_at DESC`)).map((row) => ({ ...mapProduct(row), isActive: row.product_is_active }));
  const purchases = await rows<any>(db, `SELECT purchase.id,purchase.employee_id AS "userId",item.product_id AS "productId",
    item.product_name_snapshot AS "productName",purchase.price_components AS "priceComponents",purchase.total_price_amount::int AS "pricePaid",
    purchase.total_price_spark_type AS "sparkTypePaid",COALESCE((purchase.metadata->>'isPreorder')::boolean,false) AS "isPreorder",
    purchase.status,purchase.purchased_at AS "createdAt"
    FROM app.purchases purchase JOIN app.purchase_items item ON item.purchase_id=purchase.id
    ORDER BY purchase.purchased_at DESC LIMIT 500`);
  const balanceRows = await rows<any>(db, `SELECT employee.id AS user_id,
    COALESCE(employee.contact_email,account_user.email)::text AS display_email,account.spark_type,account.balance,
    GREATEST(employee.updated_at,account.updated_at) AS updated_at
    FROM app.employees employee LEFT JOIN app.users account_user ON account_user.id=employee.user_id
    LEFT JOIN app.spark_accounts account ON account.employee_id=employee.id
      AND account.spark_type IN ('White','Yellow','Blue') ORDER BY employee.display_name`);
  const balances = new Map<string, any>();
  for (const row of balanceRows) {
    const entry = balances.get(row.user_id) ?? {
      userId: row.user_id,
      displayEmail: row.display_email ?? '',
      balances: { White: 0, Yellow: 0, Blue: 0 },
      updatedAt: iso(row.updated_at),
    };
    if (row.spark_type) entry.balances[row.spark_type] = Number(row.balance);
    balances.set(row.user_id, entry);
  }
  return { products, purchases, balances: [...balances.values()], fulfillmentContacts: await listFulfillmentContacts(db),
    fulfillments: await listRewardFulfillments(db) };
};

export type ShopAdminCollection = 'products' | 'purchases' | 'balances' | 'fulfillments';

export const listShopAdminCollection = async (
  db: PoolClient,
  collection: ShopAdminCollection,
  limit: number,
  cursor: { value: string; id: string } | null,
) => {
  const pageSize = Math.min(201, Math.max(2, limit + 1));
  if (collection === 'products') {
    const values = await rows<ProductRow & { product_is_active: boolean }>(db, `
      SELECT p.id,p.is_active AS product_is_active,pv.id AS version_id,pv.name,
             COALESCE(pv.description,pv.short_description) AS description,sc.name AS category,
             pv.available_locations,pv.rarity,pv.price_spark_type,pv.price_amount,pv.price_components,pv.effect_code,
             pv.effect_configuration,pv.fulfillment_kind,pv.fulfillment_contact_id,pv.is_featured,
             pv.is_limited,pv.available_from,pv.available_to,pv.inventory_ttl_seconds,pv.created_at::text AS created_at,
             CASE WHEN ma.id IS NULL THEN NULL ELSE '/api/v1/media/' || ma.id::text END AS image_url,
             ps.available_quantity
        FROM app.products p
        JOIN app.shop_categories sc ON sc.id=p.category_id
        JOIN LATERAL (SELECT value.* FROM app.product_versions value WHERE value.product_id=p.id
          ORDER BY value.version DESC LIMIT 1) pv ON true
        LEFT JOIN app.product_stock ps ON ps.product_id=p.id
        LEFT JOIN LATERAL (SELECT asset.id FROM app.product_media media
          JOIN app.media_assets asset ON asset.id=media.media_asset_id AND asset.status='Ready'
          WHERE media.product_version_id=pv.id ORDER BY (media.purpose='Thumbnail') DESC,media.sort_order LIMIT 1) ma ON true
       WHERE p.deleted_at IS NULL
         AND ($1::timestamptz IS NULL OR (pv.created_at,p.id) < ($1::timestamptz,$2::uuid))
       ORDER BY pv.created_at DESC,p.id DESC LIMIT $3`, [cursor?.value ?? null, cursor?.id ?? null, pageSize]);
    return values.map((row) => ({ ...mapProduct(row), createdAt: String(row.created_at), isActive: row.product_is_active }));
  }
  if (collection === 'purchases') return rows<any>(db, `SELECT purchase.id,
      purchase.employee_id AS "userId",item.product_id AS "productId",
      item.product_name_snapshot AS "productName",purchase.price_components AS "priceComponents",purchase.total_price_amount::int AS "pricePaid",
      purchase.total_price_spark_type AS "sparkTypePaid",COALESCE((purchase.metadata->>'isPreorder')::boolean,false) AS "isPreorder",
      purchase.status,purchase.purchased_at::text AS "createdAt"
    FROM app.purchases purchase JOIN app.purchase_items item ON item.purchase_id=purchase.id
   WHERE ($1::timestamptz IS NULL OR (purchase.purchased_at,purchase.id) < ($1::timestamptz,$2::uuid))
   ORDER BY purchase.purchased_at DESC,purchase.id DESC LIMIT $3`, [cursor?.value ?? null, cursor?.id ?? null, pageSize]);
  if (collection === 'balances') return rows<any>(db, `WITH balances AS (
    SELECT employee.id,COALESCE(employee.contact_email,account_user.email)::text AS "displayEmail",
      COALESCE(max(account.balance) FILTER (WHERE account.spark_type='White'),0)::int AS white,
      COALESCE(max(account.balance) FILTER (WHERE account.spark_type='Yellow'),0)::int AS yellow,
      COALESCE(max(account.balance) FILTER (WHERE account.spark_type='Blue'),0)::int AS blue,
      GREATEST(employee.updated_at,COALESCE(max(account.updated_at),employee.updated_at)) AS updated_at
    FROM app.employees employee LEFT JOIN app.users account_user ON account_user.id=employee.user_id
    LEFT JOIN app.spark_accounts account ON account.employee_id=employee.id
      AND account.spark_type IN ('White','Yellow','Blue')
    GROUP BY employee.id,employee.contact_email,account_user.email,employee.updated_at)
    SELECT id AS "userId","displayEmail",jsonb_build_object('White',white,'Yellow',yellow,'Blue',blue) AS balances,
      updated_at::text AS "updatedAt" FROM balances
    WHERE ($1::timestamptz IS NULL OR (updated_at,id) < ($1::timestamptz,$2::uuid))
    ORDER BY updated_at DESC,id DESC LIMIT $3`, [cursor?.value ?? null, cursor?.id ?? null, pageSize]);
  return (await rows<any>(db, `SELECT fulfillment.id,fulfillment.source_type,fulfillment.award_request_id,
      fulfillment.purchase_id,fulfillment.recipient_employee_id,employee.display_name AS employee_name,
      contact.display_name AS contact_name,contact.email::text AS contact_email,fulfillment.reward_kind,
      fulfillment.delivery_method,fulfillment.office_name,fulfillment.valuable_prize_description,
      fulfillment.status,fulfillment.requested_at::text AS requested_at,
      fulfillment.updated_at::text AS updated_at,fulfillment.notes
    FROM app.reward_fulfillments fulfillment
    JOIN app.employees employee ON employee.id=fulfillment.recipient_employee_id
    JOIN app.reward_fulfillment_contacts contact ON contact.id=fulfillment.assigned_contact_id
    WHERE ($1::timestamptz IS NULL OR (fulfillment.requested_at,fulfillment.id) < ($1::timestamptz,$2::uuid))
    ORDER BY fulfillment.requested_at DESC,fulfillment.id DESC LIMIT $3`,
  [cursor?.value ?? null, cursor?.id ?? null, pageSize])).map((item) => ({
    id: item.id, sourceType: item.source_type, awardId: item.award_request_id, purchaseId: item.purchase_id,
    employeeId: item.recipient_employee_id, employeeName: item.employee_name, contactName: item.contact_name,
    contactEmail: item.contact_email, rewardKind: item.reward_kind, deliveryMethod: item.delivery_method,
    officeName: item.office_name, valuablePrizeDescription: item.valuable_prize_description,
    status: item.status, requestedAt: String(item.requested_at), updatedAt: String(item.updated_at), notes: item.notes,
  }));
};

export const saveAdminProduct = async (
  db: PoolClient,
  principal: AuthenticatedPrincipal,
  input: AdminProductInput,
) => {
  const priceComponents = normalizePriceComponents(input);
  const primaryPrice = priceComponents[0]!;
  const category = await one<{ id: string }>(db, `INSERT INTO app.shop_categories (id,code,name)
    VALUES ($1,$2,$3) ON CONFLICT (code) DO UPDATE SET name=EXCLUDED.name RETURNING id`, [
    randomUUID(), input.category.toLowerCase().replaceAll(' ', '-'), input.category,
  ]);
  const productId = input.id ?? randomUUID();
  let previousVersionId: string | null = null;
  if (input.id) {
    await one(db, `SELECT id FROM app.products WHERE id=$1 AND deleted_at IS NULL FOR UPDATE`, [productId])
      .catch(() => { throw notFound('Product'); });
    await db.query(`UPDATE app.products SET category_id=$2,is_active=$3 WHERE id=$1`, [productId, category.id, input.isActive]);
    const previous = await one<{ id: string }>(db, `SELECT id FROM app.product_versions WHERE product_id=$1
      ORDER BY version DESC LIMIT 1 FOR UPDATE`, [productId]);
    previousVersionId = previous.id;
    await db.query(`UPDATE app.product_versions SET status='Retired',available_to=clock_timestamp()
      WHERE id=$1 AND status='Active'`, [previous.id]);
  } else {
    await db.query(`INSERT INTO app.products (id,sku,category_id,is_active,created_by_user_id)
      VALUES ($1,$2,$3,$4,$5)`, [productId, `SKU-${productId}`, category.id, input.isActive, principal.userId]);
    await db.query(`INSERT INTO app.product_stock (product_id) VALUES ($1)`, [productId]);
  }
  const version = await one<{ next: number }>(db, `SELECT COALESCE(max(version),0)::int+1 AS next
    FROM app.product_versions WHERE product_id=$1`, [productId]);
  const versionId = randomUUID();
  const effectCode = inferEffectCode(input);
  if (input.productType === 'Activatable' && !effectCode)
    throw badRequest('PRODUCT_EFFECT_REQUIRED', 'Choose a digital effect for an activatable product.');
  const supported = effectCode === null || ['theme_unlock', 'profile_frame', 'badge_unlock', 'focus_mode'].includes(effectCode);
  const availableFrom = input.availableFrom ? new Date(input.availableFrom) : new Date();
  const availableTo = input.availableUntil ? new Date(input.availableUntil) : null;
  const fulfillmentContactId = input.fulfillmentKind === 'Virtual' ? null : input.fulfillmentContactId;
  if (input.fulfillmentKind !== 'Virtual') {
    if (!fulfillmentContactId)
      throw badRequest('FULFILLMENT_CONTACT_REQUIRED', 'Choose who is responsible for fulfilling this reward.');
    await one(db, `SELECT id FROM app.reward_fulfillment_contacts WHERE id=$1 AND is_active`, [fulfillmentContactId])
      .catch(() => { throw badRequest('FULFILLMENT_CONTACT_INVALID', 'Choose an active reward fulfillment contact.'); });
  }
  await db.query(`INSERT INTO app.product_versions
    (id,product_id,version,name,description,available_locations,rarity,price_spark_type,price_amount,price_components,effect_code,
     effect_configuration,fulfillment_kind,fulfillment_contact_id,status,is_purchasable,is_featured,is_limited,available_from,available_to,
     inventory_ttl_seconds,created_by_user_id)
    VALUES ($1,$2,$3,$4,$5,$6::text[],$7,$8,$9,$10::jsonb,$11,$12::jsonb,$13,$14,'Active',$15,$16,$17,$18,$19,$20,$21)`, [
    versionId, productId, version.next, input.name.trim(), input.description.trim(), input.availableLocations, input.rarity,
    primaryPrice.sparkType, primaryPrice.amount, JSON.stringify(priceComponents), effectCode, JSON.stringify({ productType: input.productType }),
    input.fulfillmentKind, fulfillmentContactId, input.isActive && supported, input.isFeatured, input.isLimited, availableFrom, availableTo,
    input.durationHours ? input.durationHours * 3600 : null, principal.userId,
  ]);
  if (previousVersionId)
    await db.query(`INSERT INTO app.product_media (product_version_id,media_asset_id,purpose,sort_order)
      SELECT $1,media_asset_id,purpose,sort_order FROM app.product_media WHERE product_version_id=$2`, [versionId, previousVersionId]);
  const mediaId = input.imageUrl?.match(/^\/api\/v1\/media\/([0-9a-f-]{36})$/i)?.[1];
  if (mediaId) {
    await db.query(`DELETE FROM app.product_media WHERE product_version_id=$1 AND purpose='Thumbnail'`, [versionId]);
    await db.query(`INSERT INTO app.product_media (product_version_id,media_asset_id,purpose,sort_order)
      VALUES ($1,$2,'Thumbnail',0)`, [versionId, mediaId]);
  }
  if (input.isLimited) {
    const stock = await one<{ available_quantity: string | number }>(db,
      `SELECT available_quantity FROM app.product_stock WHERE product_id=$1 FOR UPDATE`, [productId]);
    const delta = Number(input.stock ?? 0) - Number(stock.available_quantity);
    if (delta !== 0) await db.query(`INSERT INTO app.stock_movements
      (product_id,product_version_id,quantity_delta,balance_after,reason,actor_user_id,note)
      VALUES ($1,$2,$3,0,$4,$5,'Product saved from Shop Management')`, [
      productId, versionId, delta, input.id ? 'Correction' : 'InitialStock', principal.userId,
    ]);
  }
  return { productId, versionId, isPurchasable: input.isActive && supported };
};

export const deleteAdminProduct = async (
  db: PoolClient,
  principal: AuthenticatedPrincipal,
  productId: string,
) => {
  const product = await one<{ id: string; name: string; is_active: boolean }>(db, `
    SELECT product.id, version.name, product.is_active
      FROM app.products product
      JOIN LATERAL (
        SELECT value.name
          FROM app.product_versions value
         WHERE value.product_id=product.id
         ORDER BY value.version DESC
         LIMIT 1
      ) version ON true
     WHERE product.id=$1 AND product.deleted_at IS NULL
     FOR UPDATE OF product`, [productId]).catch(() => { throw notFound('Product'); });

  await db.query(`UPDATE app.products
     SET is_active=false,
         deleted_at=clock_timestamp(),
         deleted_by_user_id=$2,
         updated_at=clock_timestamp()
   WHERE id=$1`, [productId, principal.userId]);

  return {
    id: product.id,
    name: product.name,
    wasActive: product.is_active,
    deletionMode: 'CatalogRemoval' as const,
  };
};
