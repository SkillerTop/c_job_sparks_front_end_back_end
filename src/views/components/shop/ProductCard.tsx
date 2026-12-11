import { Check, Clock3, Eye, ShoppingBag } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { SHOP_CATEGORIES } from '@/constants/shop';
import { useUserPreferences } from '@/controllers/UserPreferencesContext';
import { SparkIcon } from '@/views/components/common/SparkIcon';
import type { ShopInventoryItem, ShopProduct, SpendableSparkBalances } from '@/models/shop';
import { formatProductPrice, getProductAction, getProductPriceComponents, getProductPriceCoverage, isProductNew, durationLabel } from '@/utils/shop';
import { ProductVisual, rarityClass } from './ProductVisual';
import { RarityBadge } from './RarityBadge';
import { SparkPrice } from './SparkPrice';
import styles from '@/views/styles/shop.module.css';import { useLocalizedShopText } from '@/hooks/useLocalizedShopText';


export function ProductCard({
  product,
  balances,
  inventory,
  loading,
  readOnly = false,
  onAction,
}: {
  product: ShopProduct;
  balances: SpendableSparkBalances;
  inventory: ShopInventoryItem[];
  loading: boolean;
  readOnly?: boolean;
  onAction: (product: ShopProduct, action: ReturnType<typeof getProductAction>) => void;
}) {
  const shopText = useLocalizedShopText();
  const actionLabels = {
    buy: shopText.actions.buy,
    preorder: shopText.actions.preorder,
    insufficient: shopText.actions.insufficient,
    purchased: shopText.actions.purchased,
    activated: shopText.actions.activated,
    unavailable: shopText.actions.unavailable,
    soon: shopText.actions.soon,
  } as const;
  const reduced = useReducedMotion();
  const { t, localize } = useUserPreferences();
  const descriptionText = localize(product.description);
  const descriptionId = useId();
  const descriptionRef = useRef<HTMLParagraphElement>(null);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [descriptionCanExpand, setDescriptionCanExpand] = useState(false);
  const action = getProductAction(product, balances, inventory);
  const actionLabel = readOnly ? t('shop.viewOnly') : actionLabels[action];
  const disabled = readOnly || loading || ['purchased', 'activated', 'unavailable', 'soon'].includes(action);
  const category = localize(SHOP_CATEGORIES.find((item) => item.value === product.category)?.label ?? product.category);
  const priceComponents = getProductPriceComponents(product);
  const progress = getProductPriceCoverage(product, balances);
  const promo = product.isLimited
    ? shopText.labels.limited
    : product.isFeatured
      ? shopText.labels.hit
      : isProductNew(product)
        ? shopText.labels.new
        : null;
  useEffect(() => {
    setDescriptionExpanded(false);
    setDescriptionCanExpand(false);
  }, [product.id, descriptionText]);
  useLayoutEffect(() => {
    if (descriptionExpanded) return;
    const description = descriptionRef.current;
    if (!description) return;
    const measure = () => setDescriptionCanExpand(description.scrollHeight > description.clientHeight + 1);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(description);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [descriptionExpanded, descriptionText]);
  return (
    <motion.article
      className={`${styles.productCard} ${rarityClass(product.rarity)}`}
      whileHover={reduced ? undefined : { y: -5 }}
      transition={{ duration: reduced ? 0 : 0.2 }}
    >
      <div className={styles.productMedia}>
        <ProductVisual product={product} />
        {promo && <span className={styles.promoBadge}>{promo}</span>}
        <RarityBadge rarity={product.rarity} />
      </div>
      <div className={styles.productBody}>
        <h3>{product.name}</h3>
        <div className={styles.productDescriptionBlock}>
          <p
            id={descriptionId}
            ref={descriptionRef}
            className={`${styles.productDescription} ${descriptionExpanded ? styles.productDescriptionExpanded : ''}`}
          >
            {descriptionText}
          </p>
          {(descriptionCanExpand || descriptionExpanded) && (
            <button
              className={styles.productDescriptionToggle}
              type="button"
              aria-expanded={descriptionExpanded}
              aria-controls={descriptionId}
              onClick={() => setDescriptionExpanded((current) => !current)}
            >
              {descriptionExpanded
                ? shopText.product.showLessDescription
                : shopText.product.showFullDescription}
            </button>
          )}
        </div>
        <div className={styles.productMeta}>
          <span>{category}</span>
          {product.durationHours && (
            <span><Clock3 size={13} aria-hidden="true" /> {durationLabel(product.durationHours)}</span>
          )}
        </div>
        <div className={styles.priceRow}>
          <SparkPrice product={product} className={styles.price} />
          {product.stock !== null && (
            <small>{action === 'preorder'
              ? shopText.product.preorderAvailable
              : shopText.product.remaining(product.stock)}</small>
          )}
        </div>
        <div
          className={styles.priceProgress}
          role="progressbar"
          aria-label={shopText.product.balanceCoverage(Math.round(progress))}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
        >
          <span style={{ width: `${progress}%` }} />
        </div>
        <button
          className={`${styles.buyButton} ${action === 'insufficient' ? styles.buyButtonMuted : ''}`}
          type="button"
          disabled={disabled}
          aria-label={shopText.aria.productAction(
            actionLabel,
            product.name,
            formatProductPrice(product),
          )}
          onClick={() => onAction(product, action)}
        >
          {loading ? (
            <span className={styles.shopSpinner} aria-hidden="true" />
          ) : readOnly ? (
            <Eye size={16} aria-hidden="true" />
          ) : action === 'purchased' || action === 'activated' ? (
            <Check size={16} aria-hidden="true" />
          ) : action === 'soon' ? (
            <Clock3 size={16} aria-hidden="true" />
          ) : action === 'preorder' || action === 'unavailable' ? (
            <Clock3 size={16} aria-hidden="true" />
          ) : action === 'buy' ? (
            <ShoppingBag size={16} aria-hidden="true" />
          ) : (
            <SparkIcon type={priceComponents[0]!.sparkType} size={16} animated={false} />
          )}
          {loading ? shopText.actions.processing : actionLabel}
        </button>
      </div>
    </motion.article>
  );
}
