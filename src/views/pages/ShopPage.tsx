import { Info, RefreshCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CategoryFilter } from '@/views/components/shop/CategoryFilter';
import { EmptyShopState } from '@/views/components/shop/EmptyShopState';
import { InsufficientSparksModal } from '@/views/components/shop/InsufficientSparksModal';
import { ProductGrid } from '@/views/components/shop/ProductGrid';
import { PurchaseModal } from '@/views/components/shop/PurchaseModal';
import { PurchaseSuccessModal } from '@/views/components/shop/PurchaseSuccessModal';
import { ShopHeader } from '@/views/components/shop/ShopHeader';
import { ShopLocationDialog } from '@/views/components/shop/ShopLocationDialog';
import { ShopSkeleton } from '@/views/components/shop/ShopSkeleton';
import { Feedback } from '@/views/components/common/Feedback';
import { PageTransition } from '@/views/components/common/PageTransition';
import { SHOP_CATEGORIES, SHOP_SORTS } from '@/constants/shop';
import { PERSONAL_ECONOMY_ROLES } from '@/constants/app';
import { isInsufficientSparksError, useShop } from '@/controllers/ShopContext';
import { useSpark } from '@/controllers/SparkContext';
import { useUserPreferences } from '@/controllers/UserPreferencesContext';
import type { PurchaseFulfillmentChoice, ShopCategoryFilter, ShopLocation, ShopProduct, ShopSort } from '@/models/shop';
import { emptySpendableBalances, filterAndSortProducts, type ProductAction } from '@/utils/shop';
import styles from '@/views/styles/shop.module.css';import { useLocalizedShopText } from '@/hooks/useLocalizedShopText';


export function ShopPage() {
  const shopText = useLocalizedShopText();
  const { activeRole } = useSpark();
  const { t } = useUserPreferences();
  const { snapshot, balances, loading, error, purchasingId, refresh, purchase, shopLocation, setShopLocation } = useShop();
  const readOnly = !PERSONAL_ECONOMY_ROLES.includes(activeRole);
  const [searchParams, setSearchParams] = useSearchParams();
  const categoryParam = searchParams.get('category');
  const sortParam = searchParams.get('sort');
  const category: ShopCategoryFilter = SHOP_CATEGORIES.some((item) => item.value === categoryParam)
    ? categoryParam as ShopCategoryFilter
    : 'All';
  const sort: ShopSort = SHOP_SORTS.some((item) => item.value === sortParam)
    ? sortParam as ShopSort
    : 'popular';
  const [selected, setSelected] = useState<ShopProduct | null>(null);
  const [insufficient, setInsufficient] = useState<ShopProduct | null>(null);
  const [successful, setSuccessful] = useState<{ product: ShopProduct; preorder: boolean } | null>(null);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const products = useMemo(
    () => filterAndSortProducts(snapshot?.products ?? [], category, sort),
    [snapshot?.products, category, sort],
  );
  const currentBalances = balances ?? emptySpendableBalances();
  const updateFilter = (key: 'category' | 'sort', value: string, defaultValue: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (value === defaultValue) next.delete(key);
      else next.set(key, value);
      return next;
    }, { replace: true });
  };

  const chooseProduct = (product: ShopProduct, action: ProductAction) => {
    if (readOnly) return;
    setPurchaseError(null);
    if (action === 'insufficient') {
      setInsufficient(product);
      return;
    }
    if (action === 'buy' || action === 'preorder') setSelected(product);
  };

  const confirmPurchase = async (fulfillment?: PurchaseFulfillmentChoice) => {
    if (!selected || purchasingId) return;
    setPurchaseError(null);
    try {
      const bought = selected;
      const result = await purchase(bought.id, fulfillment);
      setSelected(null);
      setSuccessful({ product: bought, preorder: result.purchase.isPreorder });
    } catch (caught) {
      if (isInsufficientSparksError(caught)) {
        const product = selected;
        setSelected(null);
        setInsufficient(product);
        void refresh();
        return;
      }
      setPurchaseError(caught instanceof Error ? caught.message : shopText.errors.finishPurchase);
    }
  };

  const changeLocation = (nextLocation: ShopLocation) => {
    setSelected(null);
    setInsufficient(null);
    setSuccessful(null);
    setPurchaseError(null);
    setShopLocation(nextLocation);
  };

  return (
    <PageTransition>
      <div className={styles.shopPage}>
        <ShopHeader balances={balances} loading={loading} location={shopLocation} onLocationChange={changeLocation} />
        <aside className={styles.shopLocationDisclaimer} role="note">
          <Info size={20} aria-hidden="true" />
          <p>{shopText.shop.locationDisclaimer}</p>
        </aside>
        {readOnly && <Feedback tone="info">{t('shop.readOnly')}</Feedback>}
        {error && (
          <div className={styles.shopFeedback}>
            <Feedback tone="error">{error}</Feedback>
            <button type="button" className={styles.shopSecondaryButton} onClick={() => void refresh()}>
              <RefreshCcw size={15} /> {shopText.shop.retry}
            </button>
          </div>
        )}
        {snapshot && (
          <CategoryFilter
            category={category}
            sort={sort}
            onCategoryChange={(value) => updateFilter('category', value, 'All')}
            onSortChange={(value) => updateFilter('sort', value, 'popular')}
          />
        )}
        {loading && !snapshot ? (
          <ShopSkeleton />
        ) : snapshot && products.length > 0 ? (
          <ProductGrid
            products={products}
            balances={currentBalances}
            inventory={snapshot?.inventory ?? []}
            purchasingId={purchasingId}
            readOnly={readOnly}
            onAction={chooseProduct}
          />
        ) : snapshot ? (
          <EmptyShopState onReset={() => {
            setSearchParams({}, { replace: true });
          }} />
        ) : null}
      </div>

      <ShopLocationDialog open={!shopLocation} onSelect={changeLocation} />

      <PurchaseModal
        product={selected}
        preorder={Boolean(selected && selected.stock !== null && selected.stock <= 0 && selected.fulfillmentKind !== 'Virtual')}
        balances={currentBalances}
        loading={Boolean(selected && purchasingId === selected.id)}
        error={purchaseError}
        contacts={snapshot?.fulfillmentContacts ?? []}
        onClose={() => {
          setSelected(null);
          setPurchaseError(null);
        }}
        onConfirm={(fulfillment) => void confirmPurchase(fulfillment)}
      />
      <InsufficientSparksModal
        product={insufficient}
        balances={currentBalances}
        onClose={() => setInsufficient(null)}
      />
      <PurchaseSuccessModal
        product={successful?.product ?? null}
        preorder={successful?.preorder ?? false}
        balances={currentBalances}
        onClose={() => setSuccessful(null)}
      />
    </PageTransition>
  );
}
