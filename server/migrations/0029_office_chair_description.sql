-- Correct only the known EUR 300 chair offer. Published snapshots and purchase
-- references remain immutable; the corrected copy becomes a new product version.
DO $$
DECLARE
  offer app.product_versions%ROWTYPE;
  replacement_id uuid;
  replacement_version integer;
  boundary timestamptz;
BEGIN
  FOR offer IN
    SELECT version.*
    FROM app.product_versions version
    JOIN app.products product ON product.id = version.product_id
    WHERE product.deleted_at IS NULL
      AND version.status = 'Active'
      AND version.available_from <= now()
      AND (version.available_to IS NULL OR version.available_to > now())
      AND btrim(version.name) ILIKE 'Office chair up to 300 € (jysk.bg)'
      AND strpos(version.description, 'up to 200 euros in JYSK catalogue (BG) https://jysk.bg/') > 0
    FOR UPDATE OF product, version
  LOOP
    replacement_id := gen_random_uuid();
    boundary := clock_timestamp();
    IF offer.available_to IS NOT NULL AND boundary >= offer.available_to THEN
      CONTINUE;
    END IF;
    SELECT max(version) + 1 INTO replacement_version
      FROM app.product_versions WHERE product_id = offer.product_id;

    UPDATE app.product_versions
      SET status = 'Retired', available_to = boundary
      WHERE id = offer.id;

    INSERT INTO app.product_versions (
      id, product_id, version, name, short_description, description, rarity,
      price_spark_type, price_amount, price_components, effect_code, effect_configuration,
      status, is_purchasable, is_featured, is_limited, sort_order,
      available_from, available_to, inventory_ttl_seconds, created_by_user_id,
      fulfillment_kind, fulfillment_contact_id, available_locations
    ) VALUES (
      replacement_id, offer.product_id, replacement_version, offer.name, offer.short_description,
      replace(offer.description,
        'up to 200 euros in JYSK catalogue (BG) https://jysk.bg/',
        'up to 300 euros in JYSK catalogue (BG) https://jysk.bg/'),
      offer.rarity, offer.price_spark_type, offer.price_amount, offer.price_components,
      offer.effect_code, offer.effect_configuration, 'Active', offer.is_purchasable,
      offer.is_featured, offer.is_limited, offer.sort_order, boundary, offer.available_to,
      offer.inventory_ttl_seconds, offer.created_by_user_id,
      offer.fulfillment_kind, offer.fulfillment_contact_id, offer.available_locations
    );

    INSERT INTO app.product_media (product_version_id, media_asset_id, purpose, sort_order)
      SELECT replacement_id, media_asset_id, purpose, sort_order
      FROM app.product_media WHERE product_version_id = offer.id;
  END LOOP;
END;
$$;
