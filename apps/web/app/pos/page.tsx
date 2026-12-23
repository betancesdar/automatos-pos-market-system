'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { BarcodeScanner } from '../../components/BarcodeScanner';
import { ReceiptPrinter } from '../../components/ReceiptPrinter';
import { printThermalReceiptHtml, type ThermalReceiptData } from '../../lib/thermal-receipt';
import { printBusinessDocument } from '../../lib/document-template';
import { QuickAddProductModal } from '../../components/QuickAddProductModal';
import { OpenCashSessionModal } from '../../components/pos/OpenCashSessionModal';

// Import ImpersonationBanner with SSR disabled
const ImpersonationBanner = dynamic(
  () => import('../../components/ImpersonationBanner'),
  { 
    ssr: false,
    loading: () => null
  }
);
import { CloseCashSessionModal } from '../../components/pos/CloseCashSessionModal';
import { SalesHistoryModal } from '../../components/pos/SalesHistoryModal';
import { ShiftDetailsModal } from '../../components/pos/ShiftDetailsModal';
import { CashMovementModal } from '../../components/pos/CashMovementModal';
import { PendingOrdersPanel } from '../../components/pos/PendingOrdersPanel';
import { SendToCashierModal } from '../../components/pos/SendToCashierModal';
import { useAuth } from '../../lib/auth-context';
import { apiFetch, LicenseBlockedError } from '../../lib/api';
import { useOfflineSync } from '../../lib/useOfflineSync';
import {
  cacheCategories,
  cacheProducts,
  getCachedCategories,
  getCachedProducts,
  queuePendingSale,
} from '../../lib/offline-db';
import {
  RECEIPT_TYPES,
  type CartLine,
  type CashSession,
  type Category,
  type PendingOrder,
  type PosProduct,
  type ReceiptTypeValue,
  type WorkflowMode,
  lineTotal,
  productEmoji,
} from '../../lib/pos-types';

type PaymentMethod = 'CASH' | 'CARD' | 'TRANSFER';

interface PosCustomer {
  id: string;
  name: string;
  docType: string;
  docNumber: string | null;
  phone: string | null;
  balance: number;
  creditLimit: number;
}

interface TenantProfile {
  name: string;
  commercialName?: string | null;
  rnc?: string | null;
  address?: string | null;
  phone?: string | null;
  receiptFooter?: string | null;
}

function tenantProfileKey(tenantId: string) {
  return `mm_tenant_profile_${tenantId}`;
}

/** Persists the last known tenant/business info locally so offline receipts still show a proper header. */
function saveTenantProfile(tenantId: string, profile: TenantProfile) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(tenantProfileKey(tenantId), JSON.stringify(profile));
  } catch {
    // localStorage may be unavailable (private mode / quota) — non-critical.
  }
}

function loadTenantProfile(tenantId: string): TenantProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(tenantProfileKey(tenantId));
    return raw ? (JSON.parse(raw) as TenantProfile) : null;
  } catch {
    return null;
  }
}

function newCartId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function ProductImage({ product }: { product: PosProduct }) {
  const [failed, setFailed] = useState(false);
  const slug = product.category?.slug;

  if (product.imageUrl && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={product.imageUrl}
        alt={product.name}
        className="h-full w-full object-cover"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 text-slate-400">
      <span className="text-3xl">{productEmoji(slug)}</span>
    </div>
  );
}

export default function POSPage() {
  const { user, logout, setLicenseBlocked, can } = useAuth();
  const router = useRouter();
  const tenantId = user?.tenantId ?? '';
  const searchRef = useRef<HTMLInputElement>(null);
  const clientRncRef = useRef<HTMLInputElement>(null);

  const [allProducts, setAllProducts] = useState<PosProduct[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [activeCategory, setActiveCategory] = useState('TODOS');
  const [search, setSearch] = useState('');
  const [loadingProducts, setLoadingProducts] = useState(true);
  // El carrito es el protagonista; el inventario vive en un panel flotante
  // que se abre con el botón «Productos» (o F1).
  const [showProducts, setShowProducts] = useState(false);
  // Config del comercio: mostrar productos con foto (grid) o como tabla compacta.
  const [showProductImages, setShowProductImages] = useState(true);
  const [sellWithoutStock, setSellWithoutStock] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [scannedBarcode, setScannedBarcode] = useState('');
  const [suggestedName, setSuggestedName] = useState('');

  const [receiptType, setReceiptType] = useState<ReceiptTypeValue>('VENTA_RAPIDA');
  // Por defecto la factura es de CONTADO (sin comprobante). El modo fiscal se
  // activa con el botón «Factura con comprobante fiscal».
  const [fiscalMode, setFiscalMode] = useState(false);
  const [applyItbis, setApplyItbis] = useState(false);
  const [clientRnc, setClientRnc] = useState('');
  const [clientName, setClientName] = useState('');
  const [rncLookup, setRncLookup] = useState<'idle' | 'loading' | 'found' | 'notfound'>('idle');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [cashReceived, setCashReceived] = useState('');
  const [showCheckout, setShowCheckout] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [activeLineId, setActiveLineId] = useState<string | null>(null);
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [showFiscalModal, setShowFiscalModal] = useState(false);
  const [discountMode, setDiscountMode] = useState<'fixed' | 'percent'>('fixed');
  const [discountInput, setDiscountInput] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [lastSale, setLastSale] = useState<{
    ncf?: string | null;
    total: number;
    totalReceived: number;
    totalChange: number;
  } | null>(null);

  const [cashSession, setCashSession] = useState<CashSession | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  // Flujo Facturador/Caja
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>('DIRECT');
  const [activeOrder, setActiveOrder] = useState<PendingOrder | null>(null);
  const [showSendToCashier, setShowSendToCashier] = useState(false);
  const [showCloseSession, setShowCloseSession] = useState(false);
  const [offlineNoticeMessage, setOfflineNoticeMessage] = useState('');
  const [usingCachedCatalog, setUsingCachedCatalog] = useState(false);
  const [showSalesHistory, setShowSalesHistory] = useState(false);
  const [showShiftDetails, setShowShiftDetails] = useState(false);
  const [showCashMovement, setShowCashMovement] = useState(false);
  const [shiftRefreshKey, setShiftRefreshKey] = useState(0);

  // ── Customer selection ────────────────────────────────────────────────
  const [selectedCustomer, setSelectedCustomer] = useState<PosCustomer | null>(null);
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerList, setCustomerList] = useState<PosCustomer[]>([]);
  const [customerLoading, setCustomerLoading] = useState(false);
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustDocType, setNewCustDocType] = useState('RNC');
  const [newCustDocNumber, setNewCustDocNumber] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustBusy, setNewCustBusy] = useState(false);
  const [newCustError, setNewCustError] = useState('');

  // ── Credit checkout ───────────────────────────────────────────────────
  const [showCreditModal, setShowCreditModal] = useState(false);
  const [creditCount, setCreditCount] = useState('3');
  const [creditFreq, setCreditFreq] = useState('MONTHLY');
  const [creditIntervalDays, setCreditIntervalDays] = useState('10');
  const [creditDown, setCreditDown] = useState('0');
  const [creditMora, setCreditMora] = useState('0');
  const [creditInterest, setCreditInterest] = useState('0');
  const [creditBusy, setCreditBusy] = useState(false);
  const [creditError, setCreditError] = useState('');

  // ── Cotización ────────────────────────────────────────────────────
  const [showQuoteModal, setShowQuoteModal] = useState(false);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteError, setQuoteError] = useState('');

  // ── Devolución / Nota de Crédito ──────────────────────────────────
  const [showCreditNoteModal, setShowCreditNoteModal] = useState(false);
  const [cnSaleRef, setCnSaleRef] = useState('');
  const [cnReason, setCnReason] = useState('');
  const [cnPin, setCnPin] = useState('');
  const [cnItems, setCnItems] = useState<Array<{ description: string; quantity: number; unitPrice: number }>>([{ description: '', quantity: 1, unitPrice: 0 }]);
  const [cnBusy, setCnBusy] = useState(false);
  const [cnError, setCnError] = useState('');

  // ── Nota de Débito ────────────────────────────────────────────────
  const [showDebitNoteModal, setShowDebitNoteModal] = useState(false);
  const [dnSaleRef, setDnSaleRef] = useState('');
  const [dnReason, setDnReason] = useState('');
  const [dnPin, setDnPin] = useState('');
  const [dnItems, setDnItems] = useState<Array<{ description: string; quantity: number; unitPrice: number }>>([{ description: '', quantity: 1, unitPrice: 0 }]);
  const [dnBusy, setDnBusy] = useState(false);
  const [dnError, setDnError] = useState('');

  const { isOnline, pendingCount, syncing, syncNow } = useOfflineSync(tenantId);

  const isBiller = user?.role === 'BILLER';
  const isCashierStation =
    workflowMode === 'BILLER_CASHIER' && (user?.role === 'CASHIER' || user?.role === 'ADMIN');

  const receiptConfig = RECEIPT_TYPES.find((r) => r.value === receiptType)!;
  const subtotal = cart.reduce((s, i) => s + lineTotal(i), 0);
  const netSubtotal = Math.max(0, parseFloat((subtotal - discountAmount).toFixed(2)));
  const itbisAmount = applyItbis ? parseFloat((netSubtotal - netSubtotal / 1.18).toFixed(2)) : 0;
  const grandTotal = netSubtotal;
  const previewReceived = paymentMethod === 'CASH' ? parseFloat(cashReceived) || 0 : grandTotal;
  const previewChange = Math.max(0, previewReceived - grandTotal);

  // Load full catalog once; search/category filter client-side for instant results.
  const loadProducts = useCallback(async () => {
    if (!tenantId) return;
    setLoadingProducts(true);
    try {
      const data = await apiFetch<PosProduct[]>('/catalog/products', tenantId);
      setAllProducts(data);
      setUsingCachedCatalog(false);
      cacheProducts(
        data.map((p) => ({
          id: p.id, name: p.name, price: p.price, stock: p.stock, barcode: p.barcode,
          imageUrl: p.imageUrl,
          categoryId: p.category?.id ?? null,
          categoryName: p.category?.name ?? null,
          categorySlug: p.category?.slug ?? null,
        })),
      ).catch(() => {});
    } catch (err) {
      if (err instanceof LicenseBlockedError) {
        setLicenseBlocked(err.message);
      } else {
        const cached = await getCachedProducts();
        setAllProducts(cached.map((p) => ({
          id: p.id, name: p.name, price: p.price, stock: p.stock, barcode: p.barcode,
          imageUrl: p.imageUrl,
          category: p.categoryId ? { id: p.categoryId, name: p.categoryName ?? '', slug: p.categorySlug ?? '' } : null,
        })));
        setUsingCachedCatalog(true);
      }
    } finally {
      setLoadingProducts(false);
    }
  }, [tenantId, setLicenseBlocked]);

  // Instant client-side filter — no network round-trip on search/category change.
  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return allProducts
      .filter((p) => activeCategory === 'TODOS' || p.category?.id === activeCategory)
      .filter((p) => !term || p.name.toLowerCase().includes(term) || (p.barcode ?? '').includes(term));
  }, [allProducts, search, activeCategory]);
  // Cap display at 200 to avoid rendering thousands of cards at once.
  const DISPLAY_CAP = 200;
  const products = useMemo(() => filteredProducts.slice(0, DISPLAY_CAP), [filteredProducts]);
  const productsCapped = filteredProducts.length > DISPLAY_CAP;

  useEffect(() => { loadProducts(); }, [loadProducts]);

  const loadCategories = useCallback(async () => {
    if (!tenantId) return;
    try {
      const data = await apiFetch<Category[]>('/categories', tenantId);
      setCategories(data);
      cacheCategories(data.map((c) => ({ id: c.id, name: c.name, slug: c.slug }))).catch(() => {});
    } catch (err) {
      if (err instanceof LicenseBlockedError) {
        setLicenseBlocked(err.message);
      } else {
        const cached = await getCachedCategories();
        setCategories(cached.map((c) => ({ id: c.id, name: c.name, slug: c.slug })));
      }
    }
  }, [tenantId, setLicenseBlocked]);

  useEffect(() => { loadCategories(); }, [loadCategories]);

  const loadCashSession = useCallback(async () => {
    if (!tenantId) return;
    setCheckingSession(true);
    try {
      const session = await apiFetch<CashSession | null>('/cash-sessions/current', tenantId);
      setCashSession(session);
    } catch (err) {
      if (err instanceof LicenseBlockedError) {
        setLicenseBlocked(err.message);
      } else {
        // Network offline or timeout — leave session null so POS shows "open session" prompt
        setCashSession(null);
      }
    } finally {
      setCheckingSession(false);
    }
  }, [tenantId, setLicenseBlocked]);

  useEffect(() => { loadCashSession(); }, [loadCashSession]);

  // ── Customers ─────────────────────────────────────────────────────────
  const loadCustomers = useCallback(async (search?: string) => {
    if (!tenantId) return;
    setCustomerLoading(true);
    try {
      const params = new URLSearchParams({ onlyActive: 'true' });
      if (search?.trim()) params.set('search', search.trim());
      const data = await apiFetch<PosCustomer[]>(`/customers?${params}`, tenantId);
      setCustomerList(data);
    } catch { /* non-critical */ }
    finally { setCustomerLoading(false); }
  }, [tenantId]);

  // Debounce customer search — avoids a fetch on every keystroke.
  useEffect(() => {
    if (!showCustomerModal) return;
    const t = setTimeout(() => loadCustomers(customerSearch), 300);
    return () => clearTimeout(t);
  }, [customerSearch, showCustomerModal, loadCustomers]);

  const selectCustomer = (c: PosCustomer) => {
    setSelectedCustomer(c);
    setShowCustomerModal(false);
    setCustomerSearch('');
    // Si la factura necesita RNC, autocompleta desde el cliente
    if (c.docNumber) {
      setClientRnc(c.docNumber);
      setClientName(c.name);
    }
  };

  const clearCustomer = () => {
    setSelectedCustomer(null);
    setClientRnc('');
    setClientName('');
    setRncLookup('idle');
  };

  const createCustomerInline = async () => {
    if (!newCustName.trim()) return;
    setNewCustBusy(true);
    setNewCustError('');
    try {
      const created = await apiFetch<PosCustomer>('/customers', tenantId, {
        method: 'POST',
        body: JSON.stringify({
          name: newCustName.trim(),
          docType: newCustDocType,
          docNumber: newCustDocNumber.replace(/\D/g, '') || undefined,
          phone: newCustPhone.trim() || undefined,
        }),
      });
      selectCustomer(created);
      setShowNewCustomerForm(false);
      setNewCustName(''); setNewCustDocNumber(''); setNewCustPhone('');
    } catch (e) {
      setNewCustError(e instanceof Error ? e.message : 'Error creando cliente');
    } finally { setNewCustBusy(false); }
  };

  // ── Credit checkout ───────────────────────────────────────────────────
  /** Calcula la fecha de la primera cuota automáticamente según la frecuencia. */
  function calcFirstDueDate(freq: string, intervalDays: number): string {
    const d = new Date();
    if (freq === 'DAILY') d.setDate(d.getDate() + 1);
    else if (freq === 'WEEKLY') d.setDate(d.getDate() + 7);
    else if (freq === 'BIWEEKLY') d.setDate(d.getDate() + 14);
    else if (freq === 'CUSTOM') d.setDate(d.getDate() + Math.max(1, intervalDays));
    else d.setMonth(d.getMonth() + 1); // MONTHLY
    return d.toISOString().slice(0, 10);
  }

  const finalizeCreditSale = async () => {
    if (!selectedCustomer) return;
    setCreditBusy(true);
    setCreditError('');
    try {
      const firstDue = calcFirstDueDate(creditFreq, parseInt(creditIntervalDays) || 10);
      const result = await apiFetch<{ sale: { id: string; invoiceNumber: string | null; total: number } }>(
        '/credit/checkout', tenantId,
        {
          method: 'POST',
          body: JSON.stringify({
            customerId: selectedCustomer.id,
            items: cart.map((i) => ({ productId: i.productId, quantity: i.quantity, unitPrice: i.unitPrice, isLoose: i.isLoose })),
            downPayment: parseFloat(creditDown) || 0,
            installmentsCount: parseInt(creditCount) || 1,
            frequency: creditFreq,
            intervalDays: creditFreq === 'CUSTOM' ? parseInt(creditIntervalDays) || 10 : undefined,
            firstDueDate: firstDue,
            lateFeePercent: parseFloat(creditMora) || 0,
            interestRate: parseFloat(creditInterest) || 0,
            ncfType: receiptType,
            clientRnc: receiptConfig.needsRnc ? clientRnc : undefined,
            applyItbis,
            discountAmount: discountAmount > 0 ? discountAmount : undefined,
          }),
        },
      );
      setShowCreditModal(false);
      setLastSale({ ncf: null, total: result.sale.total, totalReceived: parseFloat(creditDown) || 0, totalChange: 0 });
      setCart([]);
      setDiscountAmount(0);
      clearCustomer();
      setCreditCount('3'); setCreditFreq('MONTHLY'); setCreditDown('0'); setCreditMora('0'); setCreditInterest('0');
    } catch (e) {
      setCreditError(e instanceof Error ? e.message : 'Error procesando crédito');
    } finally { setCreditBusy(false); }
  };

  // Load tenant workflow mode (cached locally so the POS boots fast offline).
  useEffect(() => {
    if (!tenantId) return;
    try {
      const cached = window.localStorage.getItem(`mm_workflow_${tenantId}`);
      if (cached === 'DIRECT' || cached === 'BILLER_CASHIER') setWorkflowMode(cached);
    } catch { /* localStorage unavailable — ignore */ }

    try {
      const cachedImg = window.localStorage.getItem(`mm_showimg_${tenantId}`);
      if (cachedImg === '0') setShowProductImages(false);
      else if (cachedImg === '1') setShowProductImages(true);
    } catch { /* ignore */ }

    try {
      const cachedNoStock = window.localStorage.getItem(`mm_nostock_${tenantId}`);
      if (cachedNoStock === '1') setSellWithoutStock(true);
    } catch { /* ignore */ }

    apiFetch<{ workflowMode?: string; showProductImages?: boolean; sellWithoutStock?: boolean }>('/tenant', tenantId)
      .then((t) => {
        const mode: WorkflowMode = t.workflowMode === 'BILLER_CASHIER' ? 'BILLER_CASHIER' : 'DIRECT';
        setWorkflowMode(mode);
        const showImg = t.showProductImages !== false;
        setShowProductImages(showImg);
        const noStockBlock = t.sellWithoutStock === true;
        setSellWithoutStock(noStockBlock);
        try {
          window.localStorage.setItem(`mm_workflow_${tenantId}`, mode);
          window.localStorage.setItem(`mm_showimg_${tenantId}`, showImg ? '1' : '0');
          window.localStorage.setItem(`mm_nostock_${tenantId}`, noStockBlock ? '1' : '0');
        } catch { /* ignore */ }
      })
      .catch(() => { /* offline — keep cached mode */ });
  }, [tenantId]);

  /** Cashier picked a pending order: load its items into the cart for review/charge. */
  const loadOrderIntoCart = (order: PendingOrder) => {
    setActiveOrder(order);
    setCart(
      order.items.map((item) => ({
        cartId: newCartId(),
        productId: item.productId,
        name: item.product?.name ?? 'Producto',
        basePrice: item.unitPrice,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        isLoose: item.isLoose,
      })),
    );
    setDiscountAmount(0);
    const orderNcf = RECEIPT_TYPES.find((r) => r.value === order.ncfType);
    if (orderNcf) {
      setReceiptType(orderNcf.value);
      setFiscalMode(orderNcf.value !== 'VENTA_RAPIDA' && orderNcf.value !== 'SIN_NCF');
    }
    setClientRnc(order.clientRnc ?? '');
    setClientName(order.clientName ?? '');
  };

  const clearActiveOrder = () => {
    setActiveOrder(null);
    setCart([]);
    setDiscountAmount(0);
    setClientRnc('');
    setClientName('');
  };

  useEffect(() => {
    const cfg = RECEIPT_TYPES.find((r) => r.value === receiptType)!;
    setApplyItbis(cfg.applyItbis);
  }, [receiptType]);

  const addToCart = (product: PosProduct, qty = 1) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id && !i.isLoose);
      if (existing) {
        return prev.map((i) =>
          i.cartId === existing.cartId ? { ...i, quantity: i.quantity + qty } : i,
        );
      }
      return [{
        cartId: newCartId(),
        productId: product.id,
        name: product.name,
        basePrice: product.price,
        unitPrice: product.price,
        quantity: qty,
        isLoose: false,
      }, ...prev];
    });
  };

  const handleScan = async (barcode: string) => {
    if (!tenantId) return;
    // Check in-memory catalog first to avoid a network round-trip on every scan.
    const local = allProducts.find((p) => p.barcode === barcode || p.sku === barcode);
    if (local) { addToCart(local); return; }
    try {
      const data = await apiFetch<{ product?: PosProduct; suggestion?: { name: string } }>(
        `/catalog/scan/${barcode}`, tenantId,
      );
      if (data.product) addToCart(data.product);
      else {
        setScannedBarcode(barcode);
        setSuggestedName(data.suggestion?.name || '');
        setModalOpen(true);
      }
    } catch (err) {
      if (err instanceof LicenseBlockedError) setLicenseBlocked(err.message);
    }
  };

  const removeFromCart = (cartId: string) => setCart((prev) => prev.filter((i) => i.cartId !== cartId));

  const updateLine = (cartId: string, patch: Partial<Pick<CartLine, 'quantity' | 'unitPrice' | 'isLoose'>>) => {
    setCart((prev) => prev.map((i) => {
      if (i.cartId !== cartId) return i;
      const updated = { ...i, ...patch };
      if (patch.unitPrice !== undefined && patch.unitPrice !== i.basePrice) {
        updated.isLoose = true;
      }
      return updated;
    }));
  };

  /** Builds the /sales/checkout-compatible payload from the current cart/form state. */
  const buildCheckoutBody = (received: number) => ({
    items: cart.map((i) => ({
      productId: i.productId,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      isLoose: i.isLoose,
    })),
    cashReceived: received,
    ncfType: receiptType,
    applyItbis,
    clientRnc: receiptConfig.needsRnc ? clientRnc : undefined,
    clientName: receiptConfig.needsRnc && clientName.trim() ? clientName.trim() : undefined,
    paymentMethod,
    discountAmount: discountAmount > 0 ? discountAmount : undefined,
  });

  const resetCheckoutForm = () => {
    setCart([]);
    setDiscountAmount(0);
    setShowCheckout(false);
    setCashReceived('');
    setClientRnc('');
    setClientName('');
    setRncLookup('idle');
    // La próxima venta arranca como factura de contado por defecto.
    setFiscalMode(false);
    setReceiptType('VENTA_RAPIDA');
  };

  /**
   * Offline checkout path: queues the sale in IndexedDB (`pending_sales`),
   * instantly prints an 80mm HTML receipt (no server-generated ESC/POS is
   * available yet — that's built once the sale syncs), and surfaces a clear
   * "pending sync" status to the cashier.
   */
  const finalizeSaleOffline = async (received: number) => {
    const body = buildCheckoutBody(received);
    const tenantProfile = loadTenantProfile(tenantId) ?? { name: 'Mi Negocio' };

    await queuePendingSale(tenantId, body, {
      total: grandTotal,
      totalReceived: received,
      totalChange: Math.max(0, received - grandTotal),
      itemCount: cart.length,
    });

    const thermalData: ThermalReceiptData = {
      business: {
        name: tenantProfile.commercialName || tenantProfile.name,
        rnc: tenantProfile.rnc,
        address: tenantProfile.address,
        phone: tenantProfile.phone,
      },
      invoiceNumber: null,
      ncf: null,
      ncfType: null,
      clientName: receiptConfig.needsRnc && clientName.trim() ? clientName.trim() : null,
      clientRnc: receiptConfig.needsRnc && clientRnc.trim() ? clientRnc.trim() : null,
      date: new Date(),
      cashierName: user?.name,
      items: cart.map((i) => ({
        quantity: i.quantity,
        name: i.name,
        unitPrice: i.unitPrice,
        total: lineTotal(i),
      })),
      subtotal: netSubtotal,
      itbis: itbisAmount,
      applyItbis,
      total: grandTotal,
      paymentMethod,
      totalReceived: received,
      totalChange: Math.max(0, received - grandTotal),
      footerMessage: tenantProfile.receiptFooter,
      offlineNotice: 'VENTA OFFLINE · PENDIENTE DE SINCRONIZAR',
    };

    printThermalReceiptHtml(thermalData);

    setLastSale({ ncf: null, total: grandTotal, totalReceived: received, totalChange: Math.max(0, received - grandTotal) });
    setOfflineNoticeMessage('Venta guardada en modo Offline (Pendiente de sincronizar)');
    resetCheckoutForm();
  };

  interface CheckoutResponse {
    receiptRaw?: string;
    sale: {
      ncf?: string | null;
      ncfType?: string | null;
      invoiceNumber?: string | null;
      clientName?: string | null;
      clientRnc?: string | null;
      total: number;
      subtotal: number;
      itbis: number;
      applyItbis: boolean;
      totalReceived: number;
      totalChange: number;
      paymentMethod: string;
      createdAt: string;
      items: { quantity: number; price: number; product: { name: string } }[];
      tenant: { name: string; commercialName?: string | null; rnc?: string | null; address?: string | null; phone?: string | null; receiptFooter?: string | null };
    };
  }

  const finalizeSale = async () => {
    setCheckoutError('');
    setOfflineNoticeMessage('');
    if (cart.length === 0) return;

    const received = paymentMethod === 'CASH'
      ? parseFloat(cashReceived) || 0
      : grandTotal;

    if (paymentMethod === 'CASH' && received < grandTotal) {
      setCheckoutError('El efectivo recibido es menor al total');
      return;
    }

    if (receiptConfig.needsRnc && !clientRnc.trim()) {
      setCheckoutError('RNC del cliente es obligatorio para Crédito Fiscal');
      return;
    }

    // ── Cobro de un pedido de facturador (modo BILLER_CASHIER): solo online ──
    if (activeOrder) {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setCheckoutError('Cobrar un pedido de facturador requiere conexión a internet');
        return;
      }
      try {
        // Push any cashier-side edits (quantities/prices) back to the order
        // so the server charges exactly what's on screen.
        await apiFetch(`/orders/${activeOrder.id}`, tenantId, {
          method: 'PATCH',
          body: JSON.stringify({
            items: cart.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              isLoose: i.isLoose,
            })),
          }),
        });

        const data = await apiFetch<CheckoutResponse>(
          `/orders/${activeOrder.id}/checkout`, tenantId,
          {
            method: 'POST',
            body: JSON.stringify({
              cashReceived: received,
              paymentMethod,
              ncfType: receiptType,
              applyItbis,
              clientRnc: receiptConfig.needsRnc ? clientRnc : undefined,
              clientName: receiptConfig.needsRnc && clientName.trim() ? clientName.trim() : undefined,
              discountAmount: discountAmount > 0 ? discountAmount : undefined,
            }),
          },
        );
        setActiveOrder(null);
        await completeSale(data);
      } catch (err) {
        if (err instanceof LicenseBlockedError) {
          setLicenseBlocked(err.message);
          return;
        }
        const msg = err instanceof Error ? err.message : 'Error al cobrar el pedido';
        setCheckoutError(msg);
        if (msg.toLowerCase().includes('caja')) loadCashSession();
      }
      return;
    }

    // No internet at all — skip the network round-trip entirely.
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await finalizeSaleOffline(received);
      return;
    }

    try {
      const data = await apiFetch<CheckoutResponse>(
        '/sales/checkout', tenantId,
        {
          method: 'POST',
          body: JSON.stringify(buildCheckoutBody(received)),
        },
      );

      await completeSale(data);
    } catch (err) {
      if (err instanceof LicenseBlockedError) {
        setLicenseBlocked(err.message);
        return;
      }

      // A genuine connectivity failure (fetch couldn't even reach our own
      // Next.js server / the API) — not a business validation error from
      // the backend. Queue the sale offline instead of blocking the cashier.
      const isNetworkFailure = err instanceof TypeError || (typeof navigator !== 'undefined' && !navigator.onLine);
      if (isNetworkFailure) {
        await finalizeSaleOffline(received);
        return;
      }

      const msg = err instanceof Error ? err.message : 'Error en facturación';
      setCheckoutError(msg);
      if (msg.toLowerCase().includes('caja')) loadCashSession();
    }
  };

  /** Shared post-checkout path: persist tenant profile, print, reset the form. */
  const completeSale = async (data: CheckoutResponse) => {
    {
      saveTenantProfile(tenantId, {
        name: data.sale.tenant.name,
        commercialName: data.sale.tenant.commercialName,
        rnc: data.sale.tenant.rnc,
        address: data.sale.tenant.address,
        phone: data.sale.tenant.phone,
        receiptFooter: data.sale.tenant.receiptFooter,
      });

      if (typeof window !== 'undefined' && (window as any).printReceipt) {
        const thermalData: ThermalReceiptData = {
          business: {
            name: data.sale.tenant.commercialName || data.sale.tenant.name,
            rnc: data.sale.tenant.rnc,
            address: data.sale.tenant.address,
            phone: data.sale.tenant.phone,
          },
          invoiceNumber: data.sale.invoiceNumber,
          ncf: data.sale.ncf,
          ncfType: data.sale.ncfType,
          clientName: data.sale.clientName,
          clientRnc: data.sale.clientRnc,
          date: new Date(data.sale.createdAt),
          cashierName: user?.name,
          items: data.sale.items.map((item) => ({
            quantity: item.quantity,
            name: item.product.name,
            unitPrice: item.price,
            total: parseFloat((item.price * item.quantity).toFixed(2)),
          })),
          subtotal: data.sale.subtotal,
          itbis: data.sale.itbis,
          applyItbis: data.sale.applyItbis,
          total: data.sale.total,
          paymentMethod: data.sale.paymentMethod,
          totalReceived: data.sale.totalReceived,
          totalChange: data.sale.totalChange,
          footerMessage: data.sale.tenant.receiptFooter,
        };
        await (window as any).printReceipt(data.receiptRaw ?? '', thermalData);
      }

      setLastSale({
        ncf: data.sale.ncf,
        total: data.sale.total,
        totalReceived: data.sale.totalReceived,
        totalChange: data.sale.totalChange,
      });
      resetCheckoutForm();
      loadProducts();
    }
  };

  const applyDiscount = () => {
    const val = parseFloat(discountInput) || 0;
    if (discountMode === 'percent') {
      setDiscountAmount(parseFloat((subtotal * Math.min(val, 100) / 100).toFixed(2)));
    } else {
      setDiscountAmount(Math.min(Math.max(val, 0), subtotal));
    }
    setShowDiscountModal(false);
  };

  /** Activa el modo fiscal con el comprobante de consumo (el más común). */
  const enableFiscal = () => {
    setFiscalMode(true);
    setReceiptType('CONSUMIDOR_FINAL');
  };

  /** Vuelve a factura de contado (sin comprobante). */
  const disableFiscal = () => {
    setFiscalMode(false);
    setReceiptType('VENTA_RAPIDA');
    setClientRnc('');
    setClientName('');
    setRncLookup('idle');
  };

  /** Consulta el RNC/Cédula en la DGII y autocompleta el nombre del cliente. */
  const lookupClientRnc = async (raw: string) => {
    const clean = raw.replace(/\D/g, '');
    if (clean.length !== 9 && clean.length !== 11) { setRncLookup('idle'); return; }
    setRncLookup('loading');
    try {
      const data = await apiFetch<{ found: boolean; name?: string }>(`/ecf/rnc-lookup/${clean}`, tenantId);
      if (data.found && data.name) {
        setClientName(data.name);
        setRncLookup('found');
      } else {
        setRncLookup('notfound');
      }
    } catch {
      setRncLookup('notfound');
    }
  };

  const focusLineQuantity = () => {
    const last = cart[cart.length - 1];
    if (!last) return;
    const id = activeLineId ?? last.cartId;
    setActiveLineId(id);
    setEditingLineId(id);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const shortcutKeys = ['F1', 'F2', 'F3', 'F4', 'F5', 'F8', 'F9', 'F10', 'F12'];
      const isShortcut = shortcutKeys.includes(e.key);
      const inField = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;

      if (inField && !isShortcut) return;

      // Biller station: payment/checkout shortcuts become "Enviar a Caja".
      if (isBiller && ['F8', 'F9', 'F10', 'F12'].includes(e.key)) {
        e.preventDefault();
        if (cart.length) setShowSendToCashier(true);
        return;
      }

      switch (e.key) {
        case 'F1': e.preventDefault(); setShowProducts(true); requestAnimationFrame(() => searchRef.current?.focus()); break;
        case 'F2': e.preventDefault(); setShowFiscalModal(true); break;
        case 'F3':
          e.preventDefault();
          setDiscountInput(discountAmount > 0 ? String(discountAmount) : '');
          setShowDiscountModal(true);
          break;
        case 'F4': e.preventDefault(); focusLineQuantity(); break;
        case 'F5': e.preventDefault(); setCart([]); setDiscountAmount(0); break;
        case 'F8': e.preventDefault(); setPaymentMethod('CASH'); setShowCheckout(true); break;
        case 'F9': e.preventDefault(); setPaymentMethod('CARD'); setShowCheckout(true); break;
        case 'F10': e.preventDefault(); setPaymentMethod('TRANSFER'); setShowCheckout(true); break;
        case 'F12': e.preventDefault(); if (cart.length) setShowCheckout(true); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cart, activeLineId, discountAmount, isBiller]);

  // Billers don't charge, so they don't need (or get) a cash session.
  if (!isBiller && checkingSession) {
    return (
      <div className="flex h-screen items-center justify-center bg-zinc-50 font-sans">
        <p className="text-sm text-zinc-400">Verificando estado de caja…</p>
      </div>
    );
  }

  if (!isBiller && !cashSession) {
    return (
      <OpenCashSessionModal
        tenantId={tenantId}
        cashierName={user?.name}
        onOpened={(session) => setCashSession(session)}
      />
    );
  }

  // ── Quote handler ────────────────────────────────────────────────
  const createQuote = async () => {
    if (cart.length === 0) return;
    setQuoteBusy(true); setQuoteError('');
    try {
      const items = cart.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPrice: l.unitPrice }));
      const quote = await apiFetch<{ id: string; number: number; total: number; items: { description?: string; product?: { name: string }; quantity: number; unitPrice: number; total: number }[] }>(
        '/quotes', tenantId,
        { method: 'POST', body: JSON.stringify({ items }) },
      );
      setShowQuoteModal(false);
      await printBusinessDocument(tenantId, 'COTIZACION', {
        docLabel: 'Cotización',
        number: `COT-${String(quote.number).padStart(4, '0')}`,
        date: new Date().toLocaleDateString('es-DO'),
        client: selectedCustomer ? { name: selectedCustomer.name, doc: selectedCustomer.docNumber } : undefined,
        items: cart.map((l) => ({ name: l.name, price: l.unitPrice, qty: l.quantity, total: lineTotal(l) })),
        subtotal,
        itbis: itbisAmount,
        total: grandTotal,
      });
    } catch (e) { setQuoteError(e instanceof Error ? e.message : 'Error al crear cotización'); }
    finally { setQuoteBusy(false); }
  };

  // ── Credit note handler ───────────────────────────────────────────
  const createCreditNote = async () => {
    if (!cnReason.trim()) { setCnError('La razón es obligatoria'); return; }
    if (!cnPin) { setCnError('Ingresa el PIN de gerencia'); return; }
    const validItems = cnItems.filter((i) => i.description.trim() && i.quantity > 0);
    if (!validItems.length) { setCnError('Agrega al menos un ítem'); return; }
    setCnBusy(true); setCnError('');
    try {
      const note = await apiFetch<{ id: string; number: number; total: number; items: { description: string; quantity: number; unitPrice: number; total: number }[] }>(
        '/credit-notes', tenantId,
        { method: 'POST', body: JSON.stringify({ saleId: cnSaleRef || undefined, reason: cnReason, pin: cnPin, items: validItems }) },
      );
      setShowCreditNoteModal(false);
      setCnSaleRef(''); setCnReason(''); setCnPin(''); setCnItems([{ description: '', quantity: 1, unitPrice: 0 }]);
      await printBusinessDocument(tenantId, 'NOTA_CREDITO', {
        docLabel: 'Nota de Crédito',
        number: `NC-${String(note.number).padStart(4, '0')}`,
        date: new Date().toLocaleDateString('es-DO'),
        items: note.items.map((i) => ({ name: i.description, price: i.unitPrice, qty: i.quantity, total: i.total })),
        subtotal: note.total,
        itbis: 0,
        total: note.total,
      });
    } catch (e) { setCnError(e instanceof Error ? e.message : 'Error'); }
    finally { setCnBusy(false); }
  };

  // ── Debit note handler ────────────────────────────────────────────
  const createDebitNote = async () => {
    if (!dnReason.trim()) { setDnError('La razón es obligatoria'); return; }
    if (!dnPin) { setDnError('Ingresa el PIN de gerencia'); return; }
    const validItems = dnItems.filter((i) => i.description.trim() && i.quantity > 0);
    if (!validItems.length) { setDnError('Agrega al menos un ítem'); return; }
    setDnBusy(true); setDnError('');
    try {
      const note = await apiFetch<{ id: string; number: number; total: number; items: { description: string; quantity: number; unitPrice: number; total: number }[] }>(
        '/debit-notes', tenantId,
        { method: 'POST', body: JSON.stringify({ saleId: dnSaleRef || undefined, reason: dnReason, pin: dnPin, items: validItems }) },
      );
      setShowDebitNoteModal(false);
      setDnSaleRef(''); setDnReason(''); setDnPin(''); setDnItems([{ description: '', quantity: 1, unitPrice: 0 }]);
      await printBusinessDocument(tenantId, 'NOTA_CREDITO', {
        docLabel: 'Nota de Débito',
        number: `ND-${String(note.number).padStart(4, '0')}`,
        date: new Date().toLocaleDateString('es-DO'),
        items: note.items.map((i) => ({ name: i.description, price: i.unitPrice, qty: i.quantity, total: i.total })),
        subtotal: note.total,
        itbis: 0,
        total: note.total,
      });
    } catch (e) { setDnError(e instanceof Error ? e.message : 'Error'); }
    finally { setDnBusy(false); }
  };

  // ── Shared product panel content — render function (not a component) to avoid React remount ──
  const renderProductPanel = (onClose?: () => void) => (
    <>
      {usingCachedCatalog && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-1 text-center text-[11px] font-medium text-amber-800">
          Catálogo local (sin conexión) — precios/stock pueden no estar al día
        </div>
      )}
      <div className="border-b border-zinc-100 px-4 py-2.5">
        <input
          ref={searchRef}
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por nombre, código o código de barra…"
          className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-emerald-400 focus:bg-white focus:ring-1 focus:ring-emerald-100"
        />
      </div>
      <div className="flex gap-1 overflow-x-auto border-b border-zinc-100 px-4 py-2">
        <button
          onClick={() => setActiveCategory('TODOS')}
          className={`shrink-0 rounded-md px-3 py-1 text-xs font-semibold transition-colors duration-150 ${
            activeCategory === 'TODOS' ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
          }`}
        >
          Todos
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            onClick={() => setActiveCategory(cat.id)}
            className={`shrink-0 rounded-md px-3 py-1 text-xs font-semibold transition-colors duration-150 ${
              activeCategory === cat.id ? 'bg-zinc-900 text-white' : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
            }`}
          >
            {cat.name}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        {loadingProducts ? (
          <div className="flex h-20 items-center justify-center text-sm text-zinc-400">Cargando…</div>
        ) : products.length === 0 ? (
          <div className="flex h-20 items-center justify-center text-sm text-zinc-400">Sin productos en esta categoría</div>
        ) : showProductImages ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-3 xl:grid-cols-4">
            {products.map((p) => (
              <button
                key={p.id}
                onClick={() => { addToCart(p); onClose?.(); }}
                disabled={p.stock <= 0 && !sellWithoutStock}
                className="group flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white text-left transition-all duration-150 hover:border-zinc-400 hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-40"
              >
                <div className="aspect-square w-full overflow-hidden bg-zinc-50">
                  <ProductImage product={p} />
                </div>
                <div className="flex flex-1 flex-col gap-0.5 p-2.5">
                  <p className="line-clamp-2 text-xs font-medium leading-snug text-zinc-800 group-hover:text-zinc-900">
                    {p.name}
                  </p>
                  <p className="mt-auto pt-1 text-sm font-bold tabular-nums text-emerald-700">
                    RD$ {p.price.toFixed(2)}
                  </p>
                  <p className={`text-[10px] tabular-nums ${p.stock <= 0 ? 'text-red-500' : p.stock <= 5 ? 'text-amber-600' : 'text-zinc-400'}`}>
                    {p.stock <= 0 ? 'Sin stock' : `Stock: ${p.stock}`}
                  </p>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-zinc-50 text-xs font-medium uppercase tracking-wide text-zinc-400">
                <tr>
                  <th className="px-3 py-2 text-left">Ref.</th>
                  <th className="px-3 py-2 text-left">Producto</th>
                  <th className="px-2 py-2 text-left">Zona</th>
                  <th className="px-2 py-2 text-right">Cant.</th>
                  <th className="px-3 py-2 text-right">Precio</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => { if (p.stock > 0 || sellWithoutStock) { addToCart(p); onClose?.(); } }}
                    className={`border-b border-zinc-100 ${p.stock <= 0 && !sellWithoutStock ? 'opacity-40' : 'cursor-pointer hover:bg-emerald-50'}`}
                  >
                    <td className="px-3 py-2 font-mono text-xs text-zinc-400">{p.sku ?? p.barcode ?? '—'}</td>
                    <td className="px-3 py-2 font-medium text-zinc-800">{p.name}</td>
                    <td className="px-2 py-2 text-xs text-zinc-500">{p.zone?.name ?? '—'}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-zinc-600">{p.stock}</td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums text-emerald-700">RD$ {p.price.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {productsCapped && (
        <div className="shrink-0 border-t border-zinc-100 bg-zinc-50 px-4 py-1.5 text-center text-[11px] text-zinc-400">
          Mostrando {DISPLAY_CAP} de {filteredProducts.length} — refina la búsqueda para ver más
        </div>
      )}
    </>
  );

  return (
    <div className="flex h-screen flex-col bg-zinc-50 font-sans text-zinc-900">
      <ImpersonationBanner />
      <BarcodeScanner onScan={handleScan} />
      <QuickAddProductModal isOpen={modalOpen} barcode={scannedBarcode} suggestedName={suggestedName}
        onClose={() => setModalOpen(false)} onSave={async (d) => {
          const p = await apiFetch<PosProduct>('/catalog/product', tenantId, { method: 'POST', body: JSON.stringify(d) });
          addToCart(p); setModalOpen(false); loadProducts();
        }} />
      <CloseCashSessionModal isOpen={showCloseSession} tenantId={tenantId} session={cashSession}
        onClose={() => setShowCloseSession(false)}
        onClosed={() => { setShowCloseSession(false); setCashSession(null); setShowShiftDetails(false); }} />
      <SalesHistoryModal isOpen={showSalesHistory} tenantId={tenantId} cashierName={user?.name}
        onClose={() => setShowSalesHistory(false)} />
      <ShiftDetailsModal isOpen={showShiftDetails} tenantId={tenantId} refreshKey={shiftRefreshKey}
        onClose={() => setShowShiftDetails(false)}
        onCloseShiftRequested={() => { setShowShiftDetails(false); setShowCloseSession(true); }} />
      <CashMovementModal isOpen={showCashMovement} tenantId={tenantId} sessionId={cashSession?.id}
        onClose={() => setShowCashMovement(false)} onSaved={() => setShiftRefreshKey((k) => k + 1)} />
      <SendToCashierModal isOpen={showSendToCashier} tenantId={tenantId} cart={cart} total={grandTotal}
        ncfType={receiptType} clientRnc={receiptConfig.needsRnc ? clientRnc : undefined}
        onClose={() => setShowSendToCashier(false)}
        onSent={() => { setCart([]); setDiscountAmount(0); setClientRnc(''); }} />

      {/* ── Header ───────────────────────────────────────────────────── */}
      <header className="flex shrink-0 items-center gap-3 border-b border-zinc-200 bg-white px-4 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <h1 className="shrink-0 text-sm font-bold text-zinc-900">
            <span className="text-emerald-600">Automatos</span> POS
          </h1>
          <span className="hidden text-zinc-300 sm:block">·</span>
          <span className="hidden truncate text-xs text-zinc-500 sm:block">
            {user?.name} · {isBiller ? 'Facturador' : isCashierStation ? 'Caja central' : 'Terminal'}
          </span>
          <div className={`flex shrink-0 items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-semibold ${
            isOnline ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700'
          }`}>
            <span className={`h-1.5 w-1.5 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-red-500'}`} />
            {isOnline ? 'En línea' : `Offline${pendingCount > 0 ? ` · ${pendingCount}` : ''}`}
          </div>
          {pendingCount > 0 && (
            <button onClick={syncNow} disabled={syncing || !isOnline}
              className="hidden rounded border border-zinc-200 px-2 py-0.5 text-[11px] font-medium text-zinc-600 hover:bg-zinc-50 disabled:opacity-50 sm:block">
              {syncing ? 'Sincronizando…' : `Sincronizar (${pendingCount})`}
            </button>
          )}
          {lastSale && (
            <div className={`hidden rounded border px-2.5 py-0.5 text-[11px] lg:block ${offlineNoticeMessage ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-zinc-200 bg-zinc-50 text-zinc-500'}`}>
              Última venta{' '}
              <span className="font-bold tabular-nums text-zinc-900">RD$ {lastSale.total.toFixed(2)}</span>
              {' · '}Cambio{' '}
              <span className="font-semibold tabular-nums text-emerald-700">RD$ {lastSale.totalChange.toFixed(2)}</span>
              {lastSale.ncf && <span className="ml-1.5 font-mono text-zinc-400">{lastSale.ncf}</span>}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <ReceiptPrinter variant="compact" />
          {!isBiller && (
            <>
              <button onClick={() => setShowSalesHistory(true)}
                className="rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50">
                Historial
              </button>
              <button onClick={() => setShowShiftDetails(true)}
                className="rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50">
                Turno
              </button>
              <button onClick={() => setShowCashMovement(true)}
                className="hidden rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50 sm:block">
                Movimiento
              </button>
              <button onClick={() => setShowCloseSession(true)}
                className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-100">
                Cerrar caja
              </button>
            </>
          )}
          {user?.role === 'ADMIN' && (
            <button onClick={() => router.push('/admin')}
              className="rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-50">
              Admin
            </button>
          )}
          <button onClick={logout}
            className="rounded border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-400 hover:bg-zinc-50">
            Salir
          </button>
        </div>
      </header>

      {isCashierStation && (
        <PendingOrdersPanel tenantId={tenantId} activeOrderId={activeOrder?.id ?? null}
          onSelect={loadOrderIntoCart} onClearActive={clearActiveOrder} />
      )}

      {/* ── Main split layout ─────────────────────────────────────────── */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">

        {/* Desktop left panel: Products (always visible ≥ lg) */}
        <div className="hidden lg:flex lg:w-[65%] lg:flex-col lg:overflow-hidden lg:border-r lg:border-zinc-200 lg:bg-white">
          {renderProductPanel()}
        </div>

        {/* Mobile product drawer overlay (< lg) */}
        {showProducts && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="absolute inset-0 bg-zinc-900/50" onClick={() => setShowProducts(false)} />
            <div className="absolute inset-y-0 left-0 flex w-[88vw] max-w-sm flex-col overflow-hidden bg-white shadow-2xl">
              <div className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-4 py-3">
                <span className="text-sm font-semibold text-zinc-900">Productos</span>
                <button onClick={() => setShowProducts(false)}
                  className="rounded border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-50">
                  Cerrar
                </button>
              </div>
              {renderProductPanel(() => setShowProducts(false))}
            </div>
          </div>
        )}

        {/* Right panel: Cart */}
        <div className="flex flex-1 flex-col overflow-hidden bg-white">

          {/* Cart header */}
          <div className="shrink-0 border-b border-zinc-200 px-4 pb-2.5 pt-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-900">
                  {isBiller ? 'Pedido para caja' : 'Carrito'}
                </h2>
                {cart.length > 0 && (
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs font-medium tabular-nums text-zinc-500">
                    {cart.length}
                  </span>
                )}
              </div>
            </div>

            {activeOrder && (
              <div className="mt-2 flex items-center justify-between rounded-lg bg-zinc-900 px-3 py-1.5">
                <span className="text-xs font-semibold text-white">
                  Pedido #{String(activeOrder.dailyCode).padStart(3, '0')}
                  {activeOrder.clientName ? ` · ${activeOrder.clientName}` : ''}
                </span>
                <button onClick={clearActiveOrder} className="text-[11px] text-zinc-400 hover:text-white">
                  Soltar
                </button>
              </div>
            )}

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <button
                onClick={() => { setShowProducts(true); requestAnimationFrame(() => searchRef.current?.focus()); }}
                className="flex flex-col items-center gap-0.5 rounded-lg border border-zinc-900 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 lg:hidden"
              >
                <span className="text-[10px] font-normal text-zinc-400">F1</span>
                Productos
              </button>
              <button
                onClick={() => setShowFiscalModal(true)}
                className={`flex flex-col items-center gap-0.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                  fiscalMode ? 'border-amber-300 bg-amber-50 text-amber-700' : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                }`}
              >
                <span className="text-[10px] font-normal text-zinc-400">F2</span>
                {fiscalMode ? 'Fiscal' : 'Contado'}
              </button>
              <button
                onClick={() => { setDiscountInput(discountAmount > 0 ? String(discountAmount) : ''); setShowDiscountModal(true); }}
                className={`flex flex-col items-center gap-0.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                  discountAmount > 0 ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                }`}
              >
                <span className="text-[10px] font-normal text-zinc-400">F3</span>
                Descuento
              </button>
              {/* Cliente — solo cashier/admin; billers no tienen crédito */}
              {can('customers.view') && (
                <button
                  onClick={() => setShowCustomerModal(true)}
                  className={`flex flex-col items-center gap-0.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                    selectedCustomer ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                  }`}
                >
                  <span className="text-[10px] font-normal text-zinc-400">F5</span>
                  {selectedCustomer ? selectedCustomer.name.split(' ')[0] : 'Cliente'}
                </button>
              )}
              <button
                onClick={focusLineQuantity}
                className="flex flex-col items-center gap-0.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-600 transition-colors hover:bg-zinc-50"
              >
                <span className="text-[10px] font-normal text-zinc-400">F4</span>
                Cantidad
              </button>
              <button
                onClick={() => { setCart([]); setDiscountAmount(0); }}
                className="flex flex-col items-center gap-0.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600"
              >
                <span className="text-[10px] font-normal text-zinc-400">F5</span>
                Vaciar
              </button>
            </div>

            {/* Fiscal status indicator */}
            <button
              onClick={() => setShowFiscalModal(true)}
              className={`mt-2 flex w-full items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition-colors ${
                fiscalMode
                  ? 'border-amber-200 bg-amber-50 hover:bg-amber-100'
                  : 'border-zinc-200 bg-zinc-50 hover:bg-zinc-100'
              }`}
            >
              <span className={`font-semibold ${fiscalMode ? 'text-amber-700' : 'text-zinc-500'}`}>
                {receiptConfig.label}
              </span>
              {applyItbis && (
                <span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-700">ITBIS 18%</span>
              )}
              {clientName && (
                <span className="truncate text-zinc-500">{clientName}</span>
              )}
              {clientRnc && !clientName && (
                <span className="font-mono text-zinc-500">{clientRnc}</span>
              )}
              <span className="ml-auto text-zinc-400">F2 ›</span>
            </button>
            {/* Cliente seleccionado */}
            {selectedCustomer && (
              <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs">
                <span className="font-semibold text-indigo-800 truncate">{selectedCustomer.name}</span>
                {selectedCustomer.docNumber && (
                  <span className="font-mono text-indigo-500">{selectedCustomer.docNumber}</span>
                )}
                {Number(selectedCustomer.balance) > 0 && (
                  <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-700">
                    Balance RD$ {Number(selectedCustomer.balance).toFixed(2)}
                  </span>
                )}
                <button
                  onClick={(e) => { e.stopPropagation(); clearCustomer(); }}
                  className="ml-auto text-indigo-400 hover:text-rose-500"
                >✕</button>
              </div>
            )}
          </div>

          {/* Cart items (scrollable) */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
                <p className="text-sm text-zinc-400">Carrito vacío</p>
                <p className="text-xs text-zinc-400">Escanea o busca un producto</p>
                <button
                  onClick={() => { setShowProducts(true); requestAnimationFrame(() => searchRef.current?.focus()); }}
                  className="mt-1 rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50 lg:hidden"
                >
                  Abrir productos (F1)
                </button>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-zinc-50">
                  <tr className="text-xs font-medium uppercase tracking-wide text-zinc-400">
                    <th className="px-3 py-2 text-left">Producto</th>
                    <th className="px-2 py-2 text-center">Cant.</th>
                    <th className="px-2 py-2 text-right">Precio</th>
                    <th className="px-2 py-2 text-right">Total</th>
                    <th className="w-6 px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {cart.map((item) => (
                    <tr
                      key={item.cartId}
                      onClick={() => setActiveLineId(item.cartId)}
                      className={`transition-colors duration-150 hover:bg-zinc-50 ${activeLineId === item.cartId ? 'bg-emerald-50/60' : ''}`}
                    >
                      <td className="max-w-[180px] truncate px-3 py-2 font-medium text-zinc-800">
                        {item.name}
                        {item.isLoose && <span className="ml-1.5 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-700">DETALLE</span>}
                      </td>
                      <td className="px-2 py-1.5">
                        {editingLineId === item.cartId ? (
                          <input type="number" step="0.01" min="0.01" value={item.quantity}
                            onChange={(e) => updateLine(item.cartId, { quantity: parseFloat(e.target.value) || 0.01 })}
                            className="w-16 rounded border border-emerald-300 px-1 py-0.5 text-right text-xs focus:outline-none focus:ring-1 focus:ring-emerald-200"
                            autoFocus onBlur={() => setEditingLineId(null)} />
                        ) : (
                          <div className="flex items-center justify-center gap-1">
                            <button
                              onClick={(e) => { e.stopPropagation(); if (item.quantity > 1) updateLine(item.cartId, { quantity: item.quantity - 1 }); else removeFromCart(item.cartId); }}
                              className="flex h-5 w-5 items-center justify-center rounded border border-zinc-200 text-xs font-bold text-zinc-500 transition-colors hover:bg-zinc-100">
                              −
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); setEditingLineId(item.cartId); }}
                              className="min-w-[2rem] text-center text-sm tabular-nums font-medium text-zinc-800 hover:text-emerald-600">
                              {item.quantity % 1 === 0 ? item.quantity : item.quantity.toFixed(2)}
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); updateLine(item.cartId, { quantity: item.quantity + 1 }); }}
                              className="flex h-5 w-5 items-center justify-center rounded border border-zinc-200 text-xs font-bold text-zinc-500 transition-colors hover:bg-zinc-100">
                              +
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <input type="number" step="0.01" min="0.01" value={item.unitPrice}
                          onChange={(e) => updateLine(item.cartId, { unitPrice: parseFloat(e.target.value) || 0.01 })}
                          className="w-20 rounded border border-transparent px-1 py-0.5 text-right text-xs tabular-nums hover:border-zinc-200 focus:border-emerald-400 focus:outline-none" />
                      </td>
                      <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-emerald-700">
                        {lineTotal(item).toFixed(2)}
                      </td>
                      <td className="px-2 py-1.5 text-center">
                        <button onClick={(e) => { e.stopPropagation(); removeFromCart(item.cartId); }}
                          className="text-zinc-300 transition-colors hover:text-red-500">
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Totals & payment (sticky bottom) */}
          <div className="shrink-0 border-t border-zinc-200 bg-zinc-50 p-4">
            <div className="mb-3 space-y-1.5 text-sm">
              <div className="flex justify-between text-zinc-500">
                <span>Subtotal</span>
                <span className="tabular-nums font-medium text-zinc-700">RD$ {subtotal.toFixed(2)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Descuento</span>
                  <span className="tabular-nums font-semibold">− RD$ {discountAmount.toFixed(2)}</span>
                </div>
              )}
              {applyItbis && (
                <div className="flex justify-between text-zinc-500">
                  <span>ITBIS (18%)</span>
                  <span className="tabular-nums font-medium text-zinc-700">RD$ {itbisAmount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-bold">
                <span className="text-zinc-900">Total</span>
                <span className="tabular-nums text-emerald-700">RD$ {grandTotal.toFixed(2)}</span>
              </div>
            </div>

            {isBiller ? (
              <>
                {!isOnline && (
                  <p className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-center text-xs font-medium text-amber-800">
                    Sin conexión — el modo facturador requiere internet
                  </p>
                )}
                <button
                  onClick={() => setShowSendToCashier(true)}
                  disabled={cart.length === 0 || !isOnline}
                  className="w-full rounded-xl bg-emerald-600 py-3.5 text-sm font-bold text-white transition-colors duration-150 hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500"
                >
                  F12 — Enviar a caja
                </button>
              </>
            ) : (
              <>
                <div className={`mb-3 grid gap-1.5 ${can('credit.sell') ? 'grid-cols-4' : 'grid-cols-3'}`}>
                  {([
                    ['CASH', 'F8', 'Efectivo'],
                    ['CARD', 'F9', 'Tarjeta'],
                    ['TRANSFER', 'F10', 'Transfer.'],
                  ] as const).map(([method, key, label]) => (
                    <button key={method}
                      onClick={() => { setPaymentMethod(method); setShowCheckout(true); }}
                      className={`rounded-lg border py-2 text-xs font-semibold transition-colors duration-150 ${
                        paymentMethod === method
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                          : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                      }`}>
                      <span className="block font-bold">{key}</span>{label}
                    </button>
                  ))}
                  {can('credit.sell') && (
                    <button
                      onClick={() => {
                        if (!selectedCustomer) { setShowCustomerModal(true); return; }
                        setCreditError(''); setShowCreditModal(true);
                      }}
                      disabled={cart.length === 0}
                      className={`rounded-lg border py-2 text-xs font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40 ${
                        selectedCustomer ? 'border-indigo-400 bg-indigo-50 text-indigo-700' : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                      }`}>
                      <span className="block font-bold">F11</span>Crédito
                    </button>
                  )}
                </div>
                {/* Acciones secundarias: Cotizar · Devolución · Nota de Débito */}
                <div className="mb-2 flex gap-1.5">
                  <button
                    onClick={() => { setQuoteError(''); setShowQuoteModal(true); }}
                    disabled={cart.length === 0}
                    className="flex-1 rounded-lg border border-zinc-200 bg-white py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50 disabled:opacity-40"
                  >
                    📄 Cotizar
                  </button>
                  <button
                    onClick={() => { setCnError(''); setShowCreditNoteModal(true); }}
                    className="flex-1 rounded-lg border border-rose-200 bg-rose-50 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    ↩ Devolución
                  </button>
                  <button
                    onClick={() => { setDnError(''); setShowDebitNoteModal(true); }}
                    className="flex-1 rounded-lg border border-amber-200 bg-amber-50 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-100"
                  >
                    ↑ N. Débito
                  </button>
                </div>
                <button
                  onClick={() => setShowCheckout(true)}
                  disabled={cart.length === 0}
                  className="w-full rounded-xl bg-emerald-600 py-3.5 text-sm font-bold text-white transition-colors duration-150 hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-400"
                >
                  F12 — {activeOrder ? `Cobrar pedido #${String(activeOrder.dailyCode).padStart(3, '0')}` : 'Finalizar venta'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ── Discount modal (F3) ───────────────────────────────────────── */}
      {showDiscountModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl ring-1 ring-zinc-200">
            <div className="border-b border-zinc-200 px-6 py-4">
              <h3 className="text-base font-bold text-zinc-900">Descuento</h3>
              <p className="text-xs text-zinc-500">Aplica al carrito completo</p>
            </div>
            <div className="space-y-4 p-6">
              <div className="flex gap-2">
                {(['fixed', 'percent'] as const).map((mode) => (
                  <button key={mode} type="button" onClick={() => setDiscountMode(mode)}
                    className={`flex-1 rounded-lg border py-2 text-sm font-semibold transition-colors ${
                      discountMode === mode ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50'
                    }`}>
                    {mode === 'fixed' ? 'RD$ Fijo' : '% Porcentual'}
                  </button>
                ))}
              </div>
              <input type="number" step="0.01" min="0" autoFocus value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                placeholder={discountMode === 'fixed' ? 'Ej. 50.00' : 'Ej. 10'}
                className="w-full rounded-xl border border-zinc-200 px-4 py-3 text-2xl font-bold tabular-nums outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100" />
              <div className="flex gap-3">
                <button type="button" onClick={() => { setDiscountAmount(0); setShowDiscountModal(false); }}
                  className="flex-1 rounded-xl border border-zinc-200 py-3 text-sm font-medium text-zinc-700 hover:bg-zinc-50">Quitar</button>
                <button type="button" onClick={applyDiscount}
                  className="flex-1 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700">Aplicar</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Comprobante modal (F2) ────────────────────────────────────── */}
      {showFiscalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl ring-1 ring-zinc-200">
            <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
              <h3 className="text-base font-bold text-zinc-900">Comprobante</h3>
              <button onClick={() => setShowFiscalModal(false)} className="text-zinc-400 hover:text-zinc-700">✕</button>
            </div>
            <div className="space-y-4 p-6">
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={disableFiscal}
                  className={`rounded-xl border p-3 text-left transition-colors ${!fiscalMode ? 'border-zinc-900 bg-zinc-900' : 'border-zinc-200 hover:bg-zinc-50'}`}>
                  <p className={`text-sm font-bold ${!fiscalMode ? 'text-white' : 'text-zinc-800'}`}>Contado</p>
                  <p className={`text-[11px] ${!fiscalMode ? 'text-zinc-400' : 'text-zinc-500'}`}>Sin comprobante</p>
                </button>
                <button type="button" onClick={enableFiscal}
                  className={`rounded-xl border p-3 text-left transition-colors ${fiscalMode ? 'border-amber-500 bg-amber-50' : 'border-zinc-200 hover:bg-zinc-50'}`}>
                  <p className="text-sm font-bold text-zinc-800">Comprobante fiscal</p>
                  <p className="text-[11px] text-zinc-500">Con NCF / e-CF</p>
                </button>
              </div>
              {fiscalMode && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-600">Tipo de comprobante / NCF</label>
                    <select value={receiptType} onChange={(e) => setReceiptType(e.target.value as ReceiptTypeValue)}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-emerald-400">
                      {RECEIPT_TYPES.filter((r) => r.value !== 'VENTA_RAPIDA' && r.value !== 'SIN_NCF').map((r) => (
                        <option key={r.value} value={r.value}>{r.label}</option>
                      ))}
                    </select>
                    {'help' in receiptConfig && receiptConfig.help && (
                      <p className="mt-1 rounded bg-zinc-50 px-2 py-1 text-[11px] leading-snug text-zinc-500">{receiptConfig.help}</p>
                    )}
                  </div>
                  <label className="flex items-center gap-2 text-sm text-zinc-700">
                    <input type="checkbox" checked={applyItbis} onChange={(e) => setApplyItbis(e.target.checked)}
                      className="rounded border-zinc-300 text-emerald-600" />
                    Aplicar ITBIS (18%)
                  </label>
                  {receiptConfig.needsRnc && (
                    <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-zinc-600">RNC / Cédula del cliente</label>
                        <div className="relative">
                          <input
                            value={clientRnc}
                            onChange={(e) => {
                              const val = e.target.value;
                              setClientRnc(val);
                              setRncLookup('idle');
                              setClientName('');
                              // Auto-lookup al alcanzar exactamente 9 u 11 dígitos
                              const digits = val.replace(/\D/g, '');
                              if (digits.length === 9 || digits.length === 11) {
                                lookupClientRnc(val);
                              }
                            }}
                            ref={clientRncRef}
                            placeholder="Escribe el RNC o cédula…"
                            maxLength={13}
                            autoFocus
                            className={`w-full rounded-lg border px-3 py-2.5 text-sm font-mono outline-none transition-colors ${
                              rncLookup === 'found'
                                ? 'border-emerald-400 bg-emerald-50 focus:border-emerald-500'
                                : rncLookup === 'notfound'
                                  ? 'border-amber-300 bg-amber-50 focus:border-amber-400'
                                  : 'border-zinc-200 bg-white focus:border-emerald-400'
                            }`}
                          />
                          {rncLookup === 'loading' && (
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-400">
                              Consultando DGII…
                            </span>
                          )}
                        </div>
                        {rncLookup === 'found' && (
                          <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                            <span className="text-emerald-500">✓</span> Encontrado en el padrón DGII
                          </p>
                        )}
                        {rncLookup === 'notfound' && (
                          <p className="mt-1.5 text-xs text-amber-700">No encontrado — escribe el nombre manualmente.</p>
                        )}
                      </div>
                      {/* Razón social — se llena automáticamente o se edita manual */}
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-zinc-600">
                          Nombre / Razón social
                          {rncLookup === 'found' && (
                            <span className="ml-1.5 font-normal text-emerald-600">(completado por DGII)</span>
                          )}
                        </label>
                        <input
                          value={clientName}
                          onChange={(e) => setClientName(e.target.value)}
                          placeholder="Nombre del comercio o cliente"
                          className={`w-full rounded-lg border px-3 py-2.5 text-sm outline-none transition-colors focus:border-emerald-400 ${
                            rncLookup === 'found' ? 'border-emerald-200 bg-emerald-50 font-medium text-emerald-900' : 'border-zinc-200 bg-white'
                          }`}
                        />
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="border-t border-zinc-200 px-6 py-4">
              <button onClick={() => setShowFiscalModal(false)}
                className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700">
                Listo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Customer picker modal ────────────────────────────────────── */}
      {showCustomerModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-zinc-900/50 p-4 sm:items-center">
          <div className="max-h-[85vh] w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-zinc-200 flex flex-col">
            <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
              <h3 className="text-base font-bold text-zinc-900">Seleccionar cliente</h3>
              <button onClick={() => { setShowCustomerModal(false); setShowNewCustomerForm(false); }} className="text-zinc-400 hover:text-zinc-700">✕</button>
            </div>
            {!showNewCustomerForm ? (
              <>
                <div className="border-b border-zinc-200 px-4 py-3">
                  <input
                    autoFocus
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Buscar por nombre, cédula o RNC…"
                    className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"
                  />
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto">
                  {selectedCustomer && (
                    <button onClick={clearCustomer}
                      className="flex w-full items-center gap-3 border-b border-zinc-100 px-4 py-2.5 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50">
                      ✕ Quitar cliente seleccionado
                    </button>
                  )}
                  {customerLoading ? (
                    <p className="px-4 py-6 text-center text-sm text-zinc-400">Buscando…</p>
                  ) : customerList.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-zinc-400">Sin resultados</p>
                  ) : (
                    customerList.map((c) => (
                      <button key={c.id} onClick={() => selectCustomer(c)}
                        className={`flex w-full items-start gap-3 border-b border-zinc-100 px-4 py-3 text-left hover:bg-indigo-50 last:border-b-0 ${
                          selectedCustomer?.id === c.id ? 'bg-indigo-50' : ''
                        }`}>
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-zinc-900 truncate">{c.name}</p>
                          <p className="text-xs text-zinc-500">
                            {c.docNumber && <span className="font-mono">{c.docNumber}</span>}
                            {c.phone && <span className="ml-2">{c.phone}</span>}
                          </p>
                        </div>
                        {Number(c.balance) > 0 && (
                          <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-700">
                            Bal. {Number(c.balance).toFixed(2)}
                          </span>
                        )}
                        {selectedCustomer?.id === c.id && (
                          <span className="shrink-0 text-indigo-600 font-bold">✓</span>
                        )}
                      </button>
                    ))
                  )}
                </div>
                <div className="border-t border-zinc-200 px-4 py-3">
                  {can('customers.manage') && (
                    <button onClick={() => { setShowNewCustomerForm(true); setNewCustError(''); }}
                      className="w-full rounded-xl border border-dashed border-zinc-300 py-2.5 text-sm font-semibold text-zinc-600 hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700">
                      + Crear nuevo cliente
                    </button>
                  )}
                </div>
              </>
            ) : (
              <div className="flex flex-col flex-1 overflow-y-auto">
                <div className="p-5 space-y-3">
                  <p className="text-sm font-semibold text-zinc-700">Nuevo cliente</p>
                  {newCustError && (
                    <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{newCustError}</p>
                  )}
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-600">Nombre *</label>
                    <input autoFocus value={newCustName} onChange={(e) => setNewCustName(e.target.value)}
                      placeholder="Nombre completo o razón social"
                      className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-zinc-600">Tipo documento</label>
                      <select value={newCustDocType} onChange={(e) => setNewCustDocType(e.target.value)}
                        className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-indigo-400">
                        <option value="CEDULA">Cédula</option>
                        <option value="RNC">RNC</option>
                        <option value="PASSPORT">Pasaporte</option>
                        <option value="NONE">Ninguno</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-zinc-600">Número</label>
                      <input value={newCustDocNumber} onChange={(e) => setNewCustDocNumber(e.target.value)}
                        placeholder="Ej. 00112345678"
                        className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm font-mono outline-none focus:border-indigo-400" />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-600">Teléfono</label>
                    <input value={newCustPhone} onChange={(e) => setNewCustPhone(e.target.value)}
                      placeholder="809-000-0000"
                      className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-indigo-400" />
                  </div>
                </div>
                <div className="mt-auto flex gap-2 border-t border-zinc-200 p-4">
                  <button onClick={() => setShowNewCustomerForm(false)}
                    className="flex-1 rounded-xl border border-zinc-200 py-2.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                    Atrás
                  </button>
                  <button onClick={createCustomerInline} disabled={!newCustName.trim() || newCustBusy}
                    className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                    {newCustBusy ? 'Guardando…' : 'Crear y seleccionar'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Credit checkout modal ─────────────────────────────────────── */}
      {showCreditModal && selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-zinc-900/50 p-4 sm:items-center">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl ring-1 ring-zinc-200">
            <div className="rounded-t-2xl border-b border-zinc-200 bg-indigo-50 px-6 py-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-indigo-500">Venta a crédito</p>
              <p className="mt-0.5 text-lg font-black text-indigo-900">{selectedCustomer.name}</p>
              <p className="text-sm tabular-nums text-indigo-700">Total: RD$ {grandTotal.toFixed(2)}</p>
              {Number(selectedCustomer.balance) > 0 && (
                <p className="mt-1 text-xs text-rose-600 font-semibold">Balance pendiente: RD$ {Number(selectedCustomer.balance).toFixed(2)}</p>
              )}
            </div>
            <div className="space-y-4 p-5">
              {creditError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{creditError}</p>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-600"># Cuotas</label>
                  <input type="number" min={1} value={creditCount} onChange={(e) => setCreditCount(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm text-center tabular-nums font-bold outline-none focus:border-indigo-400" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-600">Frecuencia</label>
                  <select value={creditFreq} onChange={(e) => setCreditFreq(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-indigo-400">
                    <option value="DAILY">Diaria</option>
                    <option value="WEEKLY">Semanal</option>
                    <option value="BIWEEKLY">Quincenal</option>
                    <option value="MONTHLY">Mensual</option>
                    <option value="CUSTOM">Cada X días…</option>
                  </select>
                </div>
                {creditFreq === 'CUSTOM' && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-zinc-600">Cada cuántos días</label>
                    <input type="number" min={1} value={creditIntervalDays} onChange={(e) => setCreditIntervalDays(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-400" />
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-600">Inicial (RD$)</label>
                  <input type="number" min={0} value={creditDown} onChange={(e) => setCreditDown(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-400" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-600">Interés (%)</label>
                  <input type="number" min={0} step="0.5" value={creditInterest} onChange={(e) => setCreditInterest(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-400" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-zinc-600">Mora (%)</label>
                  <input type="number" min={0} step="0.5" value={creditMora} onChange={(e) => setCreditMora(e.target.value)}
                    className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm tabular-nums outline-none focus:border-indigo-400" />
                </div>
              </div>
              {/* Primera cuota — calculada automáticamente */}
              <div className="rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2.5 text-xs">
                <span className="text-indigo-500">1ra cuota:</span>
                <span className="ml-2 font-bold text-indigo-900">
                  {new Date(calcFirstDueDate(creditFreq, parseInt(creditIntervalDays) || 10) + 'T12:00:00').toLocaleDateString('es-DO', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
                </span>
              </div>
              {/* Resumen */}
              {(() => {
                const baseFinanced = Math.max(0, grandTotal - (parseFloat(creditDown) || 0));
                const interestPct = parseFloat(creditInterest) || 0;
                const interestAmt = +(baseFinanced * interestPct / 100).toFixed(2);
                const totalFinanced = +(baseFinanced + interestAmt).toFixed(2);
                const installments = Math.max(1, parseInt(creditCount) || 1);
                return (
                  <div className="rounded-lg bg-zinc-50 p-3 text-xs space-y-1">
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Financiado base</span>
                      <span className="tabular-nums text-zinc-700">RD$ {baseFinanced.toFixed(2)}</span>
                    </div>
                    {interestPct > 0 && (
                      <div className="flex justify-between">
                        <span className="text-zinc-500">Interés ({interestPct}%)</span>
                        <span className="tabular-nums text-amber-700">+ RD$ {interestAmt.toFixed(2)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-zinc-200 pt-1">
                      <span className="font-semibold text-zinc-700">Total a financiar</span>
                      <span className="font-bold tabular-nums text-zinc-900">RD$ {totalFinanced.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Cuota estimada</span>
                      <span className="font-bold tabular-nums text-indigo-700">
                        RD$ {(totalFinanced / installments).toFixed(2)}
                      </span>
                    </div>
                  </div>
                );
              })()}
            </div>
            <div className="flex gap-3 border-t border-zinc-200 px-5 py-4">
              <button onClick={() => setShowCreditModal(false)}
                className="flex-1 rounded-xl border border-zinc-200 py-3 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                Cancelar
              </button>
              <button onClick={finalizeCreditSale} disabled={creditBusy || cart.length === 0}
                className="flex-1 rounded-xl bg-indigo-600 py-3 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                {creditBusy ? 'Procesando…' : 'Crear crédito'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Cotización modal ─────────────────────────────────────────── */}
      {showQuoteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl ring-1 ring-zinc-200">
            <div className="border-b border-zinc-200 px-6 py-4">
              <h3 className="text-base font-bold text-zinc-900">Generar Cotización</h3>
              <p className="text-xs text-zinc-500">{cart.length} artículo(s) · RD$ {grandTotal.toFixed(2)}</p>
            </div>
            <div className="p-6">
              {quoteError && <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{quoteError}</div>}
              <p className="text-sm text-zinc-600">Se creará una cotización con los artículos del carrito y se imprimirá usando la plantilla <strong>COTIZACION</strong> configurada en Admin.</p>
              {selectedCustomer && (
                <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-700">
                  Cliente: <strong>{selectedCustomer.name}</strong>
                </div>
              )}
            </div>
            <div className="flex gap-3 border-t border-zinc-200 px-6 py-4">
              <button onClick={() => setShowQuoteModal(false)} className="flex-1 rounded-xl border border-zinc-200 py-3 text-sm font-medium text-zinc-700 hover:bg-zinc-50">Cancelar</button>
              <button onClick={createQuote} disabled={quoteBusy || cart.length === 0} className="flex-1 rounded-xl bg-indigo-600 py-3 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                {quoteBusy ? 'Generando…' : '📄 Generar e Imprimir'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Devolución / Nota de Crédito modal ───────────────────────── */}
      {showCreditNoteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl ring-1 ring-zinc-200">
            <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
              <div>
                <h3 className="text-base font-bold text-zinc-900">Nota de Crédito / Devolución</h3>
                <p className="text-xs text-zinc-500">Requiere PIN de gerencia</p>
              </div>
              <button onClick={() => setShowCreditNoteModal(false)} className="text-zinc-400 hover:text-zinc-700">✕</button>
            </div>
            <div className="space-y-4 p-6">
              {cnError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{cnError}</div>}
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-600">N° de venta original (opcional)</label>
                <input value={cnSaleRef} onChange={(e) => setCnSaleRef(e.target.value)} placeholder="Ej. #001234"
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-rose-400" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-600">Razón *</label>
                <input value={cnReason} onChange={(e) => setCnReason(e.target.value)} placeholder="Ej. Producto defectuoso"
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-rose-400" />
              </div>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold text-zinc-600">Artículos a devolver *</label>
                  <button onClick={() => setCnItems([...cnItems, { description: '', quantity: 1, unitPrice: 0 }])} className="text-xs font-semibold text-indigo-600 hover:underline">+ Agregar</button>
                </div>
                {cnItems.map((item, i) => (
                  <div key={i} className="mb-2 grid grid-cols-[1fr_60px_80px_24px] gap-1.5">
                    <input value={item.description} onChange={(e) => setCnItems(cnItems.map((x, j) => j === i ? { description: e.target.value, quantity: x.quantity, unitPrice: x.unitPrice } : x))}
                      placeholder="Descripción" className="rounded-lg border border-zinc-200 px-2 py-1.5 text-xs outline-none focus:border-rose-400" />
                    <input type="number" min={1} value={item.quantity} onChange={(e) => setCnItems(cnItems.map((x, j) => j === i ? { description: x.description, quantity: parseInt(e.target.value) || 1, unitPrice: x.unitPrice } : x))}
                      placeholder="Cant" className="rounded-lg border border-zinc-200 px-2 py-1.5 text-xs outline-none focus:border-rose-400 text-right" />
                    <input type="number" min={0} step="0.01" value={item.unitPrice} onChange={(e) => setCnItems(cnItems.map((x, j) => j === i ? { description: x.description, quantity: x.quantity, unitPrice: parseFloat(e.target.value) || 0 } : x))}
                      placeholder="Precio" className="rounded-lg border border-zinc-200 px-2 py-1.5 text-xs outline-none focus:border-rose-400 text-right" />
                    {cnItems.length > 1 && (
                      <button onClick={() => setCnItems(cnItems.filter((_, j) => j !== i))} className="text-zinc-400 hover:text-rose-500 text-sm">✕</button>
                    )}
                  </div>
                ))}
                <div className="mt-1 text-right text-xs font-bold text-rose-700">
                  Total: RD$ {cnItems.reduce((s, i) => s + i.quantity * i.unitPrice, 0).toFixed(2)}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-600">PIN de gerencia *</label>
                <input type="password" value={cnPin} onChange={(e) => setCnPin(e.target.value)} placeholder="••••"
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-rose-400" />
              </div>
            </div>
            <div className="flex gap-3 border-t border-zinc-200 px-6 py-4">
              <button onClick={() => setShowCreditNoteModal(false)} className="flex-1 rounded-xl border border-zinc-200 py-3 text-sm font-medium text-zinc-700 hover:bg-zinc-50">Cancelar</button>
              <button onClick={createCreditNote} disabled={cnBusy} className="flex-1 rounded-xl bg-rose-600 py-3 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50">
                {cnBusy ? 'Procesando…' : '↩ Emitir N. Crédito'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Nota de Débito modal ──────────────────────────────────────── */}
      {showDebitNoteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/50 p-4">
          <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl ring-1 ring-zinc-200">
            <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4">
              <div>
                <h3 className="text-base font-bold text-zinc-900">Nota de Débito</h3>
                <p className="text-xs text-zinc-500">Requiere PIN de gerencia</p>
              </div>
              <button onClick={() => setShowDebitNoteModal(false)} className="text-zinc-400 hover:text-zinc-700">✕</button>
            </div>
            <div className="space-y-4 p-6">
              {dnError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{dnError}</div>}
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-600">N° de venta relacionada (opcional)</label>
                <input value={dnSaleRef} onChange={(e) => setDnSaleRef(e.target.value)} placeholder="Ej. #001234"
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-amber-400" />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-600">Razón *</label>
                <input value={dnReason} onChange={(e) => setDnReason(e.target.value)} placeholder="Ej. Cargo adicional por servicio"
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-amber-400" />
              </div>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-xs font-semibold text-zinc-600">Cargos adicionales *</label>
                  <button onClick={() => setDnItems([...dnItems, { description: '', quantity: 1, unitPrice: 0 }])} className="text-xs font-semibold text-indigo-600 hover:underline">+ Agregar</button>
                </div>
                {dnItems.map((item, i) => (
                  <div key={i} className="mb-2 grid grid-cols-[1fr_60px_80px_24px] gap-1.5">
                    <input value={item.description} onChange={(e) => setDnItems(dnItems.map((x, j) => j === i ? { description: e.target.value, quantity: x.quantity, unitPrice: x.unitPrice } : x))}
                      placeholder="Descripción" className="rounded-lg border border-zinc-200 px-2 py-1.5 text-xs outline-none focus:border-amber-400" />
                    <input type="number" min={1} value={item.quantity} onChange={(e) => setDnItems(dnItems.map((x, j) => j === i ? { description: x.description, quantity: parseInt(e.target.value) || 1, unitPrice: x.unitPrice } : x))}
                      placeholder="Cant" className="rounded-lg border border-zinc-200 px-2 py-1.5 text-xs outline-none focus:border-amber-400 text-right" />
                    <input type="number" min={0} step="0.01" value={item.unitPrice} onChange={(e) => setDnItems(dnItems.map((x, j) => j === i ? { description: x.description, quantity: x.quantity, unitPrice: parseFloat(e.target.value) || 0 } : x))}
                      placeholder="Precio" className="rounded-lg border border-zinc-200 px-2 py-1.5 text-xs outline-none focus:border-amber-400 text-right" />
                    {dnItems.length > 1 && (
                      <button onClick={() => setDnItems(dnItems.filter((_, j) => j !== i))} className="text-zinc-400 hover:text-rose-500 text-sm">✕</button>
                    )}
                  </div>
                ))}
                <div className="mt-1 text-right text-xs font-bold text-amber-700">
                  Total: RD$ {dnItems.reduce((s, i) => s + i.quantity * i.unitPrice, 0).toFixed(2)}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-600">PIN de gerencia *</label>
                <input type="password" value={dnPin} onChange={(e) => setDnPin(e.target.value)} placeholder="••••"
                  className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm outline-none focus:border-amber-400" />
              </div>
            </div>
            <div className="flex gap-3 border-t border-zinc-200 px-6 py-4">
              <button onClick={() => setShowDebitNoteModal(false)} className="flex-1 rounded-xl border border-zinc-200 py-3 text-sm font-medium text-zinc-700 hover:bg-zinc-50">Cancelar</button>
              <button onClick={createDebitNote} disabled={dnBusy} className="flex-1 rounded-xl bg-amber-600 py-3 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50">
                {dnBusy ? 'Procesando…' : '↑ Emitir N. Débito'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Checkout modal ────────────────────────────────────────────── */}
      {showCheckout && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl ring-1 ring-zinc-200">
            <div className="rounded-t-2xl border-b border-zinc-200 bg-zinc-50 px-6 py-5">
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">Total a cobrar</p>
              <p className="text-4xl font-black tabular-nums text-zinc-900">RD$ {grandTotal.toFixed(2)}</p>
            </div>
            <div className="space-y-4 p-6">
              {checkoutError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{checkoutError}</div>
              )}
              <p className="text-sm text-zinc-600">
                <span className="font-semibold">{paymentMethod === 'CASH' ? 'Efectivo' : paymentMethod === 'CARD' ? 'Tarjeta' : 'Transferencia'}</span>
                {' · '}{receiptConfig.label}
              </p>
              {paymentMethod === 'CASH' && (
                <div>
                  <label className="mb-1 block text-sm font-medium text-zinc-700">Efectivo recibido</label>
                  <input type="number" step="0.01" autoFocus value={cashReceived}
                    onChange={(e) => setCashReceived(e.target.value)}
                    className="w-full rounded-xl border-2 border-zinc-200 px-4 py-3 text-2xl font-bold tabular-nums outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100" />
                </div>
              )}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm">
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">Recibido</p>
                  <p className="mt-1 font-bold tabular-nums text-zinc-800">RD$ {previewReceived.toFixed(2)}</p>
                </div>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">Cambio</p>
                  <p className="mt-1 font-bold tabular-nums text-emerald-600">RD$ {previewChange.toFixed(2)}</p>
                </div>
              </div>
              <div className="flex gap-3">
                <button onClick={() => setShowCheckout(false)}
                  className="flex-1 rounded-xl border border-zinc-200 py-3 text-sm font-medium text-zinc-700 hover:bg-zinc-50">
                  Cancelar
                </button>
                <button onClick={finalizeSale}
                  className="flex-1 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700">
                  Confirmar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
