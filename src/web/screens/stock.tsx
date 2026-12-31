import { useEffect, useRef, useState } from 'preact/hooks';
import { del, post, put, type Client } from '../api';
import { date, dt, dtInput, parseDt, tel, today } from '../format';
import { Dialog, ErrorText, Icon, Money, Select, Text, useDebounced, useLoad, useSave } from '../ui';

function whatsappNumber(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.startsWith('00216')) return digits.slice(2);
  if (digits.startsWith('216')) return digits;
  if (digits.length === 8) return `216${digits}`;
  return digits;
}

type Category =
  | 'accessoires_gsm'
  | 'pieces_gsm'
  | 'accessoires_pc'
  | 'consommables'
  | 'autre';

type Product = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  category: Category;
  description: string | null;
  purchase_price: number;
  sale_price: number;
  stock_min: number;
  stock_quantity: number;
  active: number;
};

type ProductLot = {
  id: string;
  product_id: string;
  supplier_id: string | null;
  supplier_name: string | null;
  purchase_price: number;
  initial_quantity: number;
  remaining_quantity: number;
  purchased_at: string;
  created_at: string;
};

type ProductDetail = Product & { lots: ProductLot[] };

type Supplier = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
};

type Purchase = {
  id: string;
  ref: string;
  supplier_id: string | null;
  supplier_name: string | null;
  total: number;
  paid: number;
  note: string | null;
  purchased_at: string;
  items_count: number;
};

type Sale = {
  id: string;
  ref: string;
  client_id: string | null;
  client_name: string | null;
  total: number;
  paid: number;
  note: string | null;
  sold_at: string;
  items_count: number;
};

type StockTab = 'produits' | 'achats' | 'ventes' | 'fournisseurs' | 'lcd';

const CATEGORIES: Record<Category, string> = {
  accessoires_gsm: 'Accessoires GSM',
  pieces_gsm: 'Pièces détachées GSM',
  accessoires_pc: 'Accessoires PC',
  consommables: 'Consommables réparation',
  autre: 'Autre',
};

const CAT_OPTIONS = Object.entries(CATEGORIES).map(([value, label]) => ({ value, label }));

export function Stock({ initialTab = 'produits' }: { initialTab?: string }) {
  const validTab = (t: string): StockTab =>
    t === 'achats' || t === 'ventes' || t === 'fournisseurs' || t === 'lcd' ? t : 'produits';

  const [tab, setTab] = useState<StockTab>(validTab(initialTab));
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('all');
  const [low, setLow] = useState(false);
  const [modal, setModal] = useState<
    | 'new-product'
    | { editProduct: Product }
    | 'new-purchase'
    | 'new-sale'
    | 'new-supplier'
    | { editSupplier: Supplier }
    | { deleteSupplier: Supplier }
    | null
  >(null);

  useEffect(() => { setTab(validTab(initialTab)); }, [initialTab]);

  const search = useDebounced(q);
  const prodPath = `/stock/products?q=${encodeURIComponent(search)}&category=${category}&low=${low ? '1' : '0'}`;
  const products = useLoad<Product[]>(prodPath);
  const allProducts = useLoad<Product[]>('/stock/products');
  const alerts = useLoad<{ count: number }>('/stock/alerts');
  const purchases = useLoad<Purchase[]>('/stock/purchases');
  const sales = useLoad<Sale[]>('/stock/sales');
  const suppliers = useLoad<Supplier[]>('/stock/suppliers');
  const clients = useLoad<Client[]>('/clients');

  const reloadAll = () => {
    void products.reload();
    void allProducts.reload();
    void alerts.reload();
    void purchases.reload();
    void sales.reload();
    void suppliers.reload();
  };

  const done = () => { setModal(null); reloadAll(); };

  const salesTotal = (sales.data ?? []).reduce((n, s) => n + s.total, 0);
  const purchasesTotal = (purchases.data ?? []).reduce((n, p) => n + p.total, 0);

  return (
    <div class="stack">
      <div class="title" style="margin-bottom:0">
        <div>
          <h1>Stock & Ventes</h1>
          <p>Catalogue produits, lots d’achats FIFO, ventes comptoir et fournisseurs.</p>
        </div>
        <div class="actions">
          <button type="button" class="outline" onClick={() => setModal('new-supplier')}>
            <Icon n="truck" />Fournisseur
          </button>
          <button type="button" class="outline" onClick={() => setModal('new-purchase')}>
            <Icon n="bag" />Nouvel achat
          </button>
          <button type="button" class="outline" onClick={() => setModal('new-sale')}>
            <Icon n="receipt" />Nouvelle vente
          </button>
          <button type="button" onClick={() => setModal('new-product')}>
            <Icon n="plus" />Nouveau produit
          </button>
        </div>
      </div>

      <div class="kpi-grid" style="margin-bottom:0">
        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Catalogue actif</span>
            <span class="kpi-icon"><Icon n="box" /></span>
          </div>
          <div class="kpi-val">{allProducts.data?.length ?? '—'}</div>
          <div class="kpi-sub">Produits suivis en stock</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Alertes stock faible</span>
            <span class="kpi-icon"><Icon n="alert" /></span>
          </div>
          <div class={`kpi-val${(alerts.data?.count ?? 0) > 0 ? ' late' : ''}`}>
            {alerts.data?.count ?? '—'}
          </div>
          <div class="kpi-sub">Sous le seuil minimum</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Achats enregistrés</span>
            <span class="kpi-icon"><Icon n="bag" /></span>
          </div>
          <div class="kpi-val">{dt(purchasesTotal)}</div>
          <div class="kpi-sub">{purchases.data?.length ?? 0} bon(s) d’achat</div>
        </div>

        <div class="kpi-card">
          <div class="kpi-top">
            <span class="kpi-label">Ventes comptoir</span>
            <span class="kpi-icon"><Icon n="receipt" /></span>
          </div>
          <div class="kpi-val in">{dt(salesTotal)}</div>
          <div class="kpi-sub">{sales.data?.length ?? 0} vente(s)</div>
        </div>
      </div>

      <div class="toolbar" style="margin-bottom:0">
        <div class="tabs" role="tablist" aria-label="Sections du stock">
          {([
            ['produits', 'Produits', allProducts.data?.length],
            ['achats', 'Achats', purchases.data?.length],
            ['ventes', 'Ventes', sales.data?.length],
            ['fournisseurs', 'Fournisseurs', suppliers.data?.length],\n            ['lcd', 'Catalogue LCD', undefined],
          ] as const).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
            >
              {label}{count !== undefined ? ` (${count})` : ''}
            </button>
          ))}
        </div>

        {tab === 'produits' && (
          <div class="actions">
            <div class="search-wrap" style="min-width:210px">
              <Icon n="search" />
              <input
                type="search"
                class="search"
                value={q}
                onInput={(e) => setQ(e.currentTarget.value)}
                placeholder="Nom, SKU ou code-barres…"
                aria-label="Rechercher un produit"
              />
            </div>
            <select
              aria-label="Filtrer par catégorie"
              value={category}
              onChange={(e) => setCategory(e.currentTarget.value)}
              style="width:auto;min-width:170px"
            >
              <option value="all">Toutes catégories</option>
              {CAT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <button
              type="button"
              class={low ? 'danger-outline' : 'outline'}
              aria-pressed={low}
              onClick={() => setLow((v) => !v)}
            >
              <Icon n="alert" />Stock faible
            </button>
          </div>
        )}
      </div>

      <ErrorText>{products.error || alerts.error || purchases.error || sales.error || suppliers.error}</ErrorText>

      {/* TAB: PRODUITS */}
      {tab === 'produits' && products.data && (
        <div class="card">
          {products.data.length ? (
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Produit & SKU</th>
                    <th>Catégorie</th>
                    <th class="num-col">Prix achat</th>
                    <th class="num-col">Prix vente</th>
                    <th class="num-col">Stock</th>
                    <th class="act-col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {products.data.map((p) => {
                    const isLow = p.stock_quantity <= p.stock_min;
                    return (
                      <tr key={p.id}>
                        <td>
                          <a class="row-link" href={`#produit-${p.id}`}>
                            <span class="row-title">{p.name}</span>
                            <span class="row-sub">{p.sku}{p.barcode ? ` · ${p.barcode}` : ''}</span>
                          </a>
                        </td>
                        <td><span class="badge badge-neutral">{CATEGORIES[p.category]}</span></td>
                        <td class="num-col">{dt(p.purchase_price)}</td>
                        <td class="num-col"><b>{dt(p.sale_price)}</b></td>
                        <td class="num-col">
                          <span class={`badge ${isLow ? 'badge-danger' : 'badge-success'}`}>
                            {p.stock_quantity} u. (min {p.stock_min})
                          </span>
                        </td>
                        <td class="act-col">
                          <div class="actions" style="justify-content:flex-end">
                            <a class="button outline sm" href={`#produit-${p.id}`}>Lots</a>
                            <button
                              type="button"
                              class="subtle icon-btn sm"
                              onClick={() => setModal({ editProduct: p })}
                              aria-label="Modifier le produit"
                            >
                              <Icon n="edit" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div class="empty-state">
              <div class="empty-icon"><Icon n="box" /></div>
              <h3>{q || low || category !== 'all' ? 'Aucun produit trouvé' : 'Aucun produit enregistré'}</h3>
              <p>Ajoutez vos pièces détachées, accessoires et consommables pour suivre le stock.</p>
              <button type="button" class="sm" onClick={() => setModal('new-product')}>
                <Icon n="plus" />Nouveau produit
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB: ACHATS */}
      {tab === 'achats' && purchases.data && (
        <div class="card">
          {purchases.data.length ? (
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Référence</th>
                    <th>Date</th>
                    <th>Fournisseur</th>
                    <th class="num-col">Articles</th>
                    <th class="num-col">Total</th>
                    <th class="num-col">Payé</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {purchases.data.map((p) => (
                    <tr key={p.id}>
                      <td><b>{p.ref}</b></td>
                      <td>{date(p.purchased_at)}</td>
                      <td>{p.supplier_name || <span class="text-muted">Sans fournisseur</span>}</td>
                      <td class="num-col"><span class="badge badge-neutral">{p.items_count}</span></td>
                      <td class="num-col"><b>{dt(p.total)}</b></td>
                      <td class="num-col">{dt(p.paid)}</td>
                      <td class="text-muted">{p.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div class="empty-state">
              <div class="empty-icon"><Icon n="bag" /></div>
              <h3>Aucun achat enregistré</h3>
              <p>Enregistrez un approvisionnement pour alimenter vos lots de stock FIFO.</p>
              <button type="button" class="sm" onClick={() => setModal('new-purchase')}>
                <Icon n="plus" />Nouvel achat
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB: VENTES */}
      {tab === 'ventes' && sales.data && (
        <div class="card">
          {sales.data.length ? (
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Référence</th>
                    <th>Date</th>
                    <th>Client</th>
                    <th class="num-col">Articles</th>
                    <th class="num-col">Total</th>
                    <th class="num-col">Encaissé</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.data.map((s) => (
                    <tr key={s.id}>
                      <td><b>{s.ref}</b></td>
                      <td>{date(s.sold_at)}</td>
                      <td>{s.client_name || <span class="text-muted">Client comptoir</span>}</td>
                      <td class="num-col"><span class="badge badge-neutral">{s.items_count}</span></td>
                      <td class="num-col"><b>{dt(s.total)}</b></td>
                      <td class="num-col in">{dt(s.paid)}</td>
                      <td class="text-muted">{s.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div class="empty-state">
              <div class="empty-icon"><Icon n="receipt" /></div>
              <h3>Aucune vente enregistrée</h3>
              <p>Vendez des accessoires ou pièces au comptoir avec déstockage FIFO automatique.</p>
              <button type="button" class="sm" onClick={() => setModal('new-sale')}>
                <Icon n="plus" />Nouvelle vente
              </button>
            </div>
          )}
        </div>
      )}

      {/* TAB: FOURNISSEURS */}
      {tab === 'fournisseurs' && suppliers.data && (
        <div class="card">
          {suppliers.data.length ? (
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Fournisseur</th>
                    <th>Téléphone</th>
                    <th>Email</th>
                    <th>Adresse</th>
                    <th class="act-col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {suppliers.data.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <span class="row-title">{s.name}</span>
                        {s.notes && <span class="row-sub">{s.notes.slice(0, 60)}</span>}
                      </td>
                      <td class="num">{tel(s.phone) || '—'}</td>
                      <td>{s.email || '—'}</td>
                      <td class="text-muted">{s.address || '—'}</td>
                      <td class="act-col">
                        <div class="actions" style="justify-content:flex-end">
                          {s.phone && (
                            <>
                              <a class="button outline sm" href={`tel:${s.phone.replace(/[^\d+]/g, '')}`} aria-label={`Appeler ${s.name}`}>
                                <Icon n="phone" />Appeler
                              </a>
                              <a class="button outline sm" href={`https://wa.me/${whatsappNumber(s.phone)}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${s.name}`}>
                                <Icon n="message-circle" />WhatsApp
                              </a>
                            </>
                          )}
                          {s.email && (
                            <a class="button outline sm" href={`mailto:${s.email}`} aria-label={`Contacter ${s.name} par email`}>
                              <Icon n="mail" />Email
                            </a>
                          )}
                          <button
                            type="button"
                            class="subtle icon-btn sm"
                            onClick={() => setModal({ editSupplier: s })}
                            aria-label="Modifier le fournisseur"
                          >
                            <Icon n="edit" />
                          </button>
                          <button
                            type="button"
                            class="subtle icon-btn sm"
                            onClick={() => setModal({ deleteSupplier: s })}
                            aria-label="Supprimer le fournisseur"
                          >
                            <Icon n="trash" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div class="empty-state">
              <div class="empty-icon"><Icon n="truck" /></div>
              <h3>Aucun fournisseur</h3>
              <p>Ajoutez vos fournisseurs de pièces détachées et accessoires.</p>
              <button type="button" class="sm" onClick={() => setModal('new-supplier')}>
                <Icon n="plus" />Nouveau fournisseur
              </button>
            </div>
          )}
        </div>
      )}

      {tab === 'lcd' && <LcdCatalogue />}

      {/* MODALS */}
      {modal === 'new-product' && <ProductFormModal onClose={() => setModal(null)} onDone={done} />}
      {modal && typeof modal === 'object' && 'editProduct' in modal && (
        <ProductFormModal product={modal.editProduct} onClose={() => setModal(null)} onDone={done} />
      )}
      {modal === 'new-purchase' && (
        <PurchaseFormModal
          products={allProducts.data ?? []}
          suppliers={suppliers.data ?? []}
          onClose={() => setModal(null)}
          onDone={done}
        />
      )}
      {modal === 'new-sale' && (
        <SaleFormModal
          products={allProducts.data ?? []}
          clients={clients.data ?? []}
          onClose={() => setModal(null)}
          onDone={done}
        />
      )}
      {modal === 'new-supplier' && <SupplierFormModal onClose={() => setModal(null)} onDone={done} />}
      {modal && typeof modal === 'object' && 'editSupplier' in modal && (
        <SupplierFormModal supplier={modal.editSupplier} onClose={() => setModal(null)} onDone={done} />
      )}
      {modal && typeof modal === 'object' && 'deleteSupplier' in modal && (
        <DeleteSupplierModal supplier={modal.deleteSupplier} onClose={() => setModal(null)} onDone={done} />
      )}
    </div>
  );
}

export function ProductView({ id }: { id: string }) {
  const { data: p, error, reload } = useLoad<ProductDetail>(`/stock/products/${id}`);
  const [editing, setEditing] = useState(false);
  const save = useSave();

  if (!p) {
    return (
      <>
        <a class="back" href="#stock"><Icon n="back" />Retour au stock</a>
        <ErrorText>{error}</ErrorText>
        {!error && <p class="text-muted">Chargement du produit…</p>}
      </>
    );
  }

  const isLow = p.stock_quantity <= p.stock_min;

  const toggleActive = () => save.run(async () => {
    await post(`/stock/products/${p.id}/active`, { active: !p.active });
    await reload();
  });

  return (
    <div class="stack">
      <div>
        <a class="back" href="#stock"><Icon n="back" />Retour au stock</a>
        <div class="title" style="margin-bottom:0">
          <div>
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
              <h1>{p.name}</h1>
              <span class={`badge ${isLow ? 'badge-danger' : 'badge-success'}`}>
                {p.stock_quantity} unité(s)
              </span>
              {!p.active && <span class="badge badge-neutral">Inactif</span>}
            </div>
            <p>{p.sku} · {CATEGORIES[p.category]}</p>
          </div>
          <div class="actions">
            <button type="button" class="outline" disabled={save.busy} onClick={toggleActive}>
              {p.active ? 'Désactiver' : 'Réactiver'}
            </button>
            <button type="button" onClick={() => setEditing(true)}>
              <Icon n="edit" />Modifier
            </button>
          </div>
        </div>
      </div>

      <ErrorText>{error || save.error}</ErrorText>

      <div class="cols">
        <section class="card">
          <div class="card-head"><h2>Informations du produit</h2></div>
          <div class="card-body">
            <dl class="facts">
              <div><dt>Catégorie</dt><dd>{CATEGORIES[p.category]}</dd></div>
              <div><dt>SKU</dt><dd class="mono">{p.sku}</dd></div>
              <div><dt>Code-barres</dt><dd>{p.barcode || 'Non renseigné'}</dd></div>
              <div><dt>Prix d’achat</dt><dd>{dt(p.purchase_price)}</dd></div>
              <div><dt>Prix de vente</dt><dd><b>{dt(p.sale_price)}</b></dd></div>
              <div><dt>Seuil minimum</dt><dd>{p.stock_min} unité(s)</dd></div>
              {p.description && <div><dt>Description</dt><dd>{p.description}</dd></div>}
            </dl>
          </div>
        </section>

        <section class="card">
          <div class="card-head"><h2>État du stock</h2></div>
          <div class="card-body">
            <div class="kpi-grid" style="grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:14px">
              <div class="kpi-card">
                <span class="kpi-label">En stock</span>
                <div class={`kpi-val${isLow ? ' late' : ' in'}`}>{p.stock_quantity}</div>
              </div>
              <div class="kpi-card">
                <span class="kpi-label">Seuil d’alerte</span>
                <div class="kpi-val">{p.stock_min}</div>
              </div>
            </div>
            {isLow ? (
              <div class="notice" style="margin:0">
                <span>Stock faible : pensez à réapprovisionner ce produit.</span>
              </div>
            ) : (
              <p class="text-muted" style="margin:0">Niveau de stock satisfaisant.</p>
            )}
          </div>
        </section>
      </div>

      <section class="card">
        <div class="card-head">
          <div>
            <h2>Historique des lots (FIFO)</h2>
            <p>Chaque achat crée un lot consommé par ordre chronologique</p>
          </div>
          <span class="badge badge-neutral">{p.lots.length} lot(s)</span>
        </div>
        <div class="card-body flush">
          {p.lots.length ? (
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Fournisseur</th>
                    <th>Date d’achat</th>
                    <th class="num-col">Prix d’achat</th>
                    <th class="num-col">Qté initiale</th>
                    <th class="num-col">Qté restante</th>
                  </tr>
                </thead>
                <tbody>
                  {p.lots.map((lot) => (
                    <tr key={lot.id}>
                      <td><b>{lot.supplier_name || 'Fournisseur non renseigné'}</b></td>
                      <td>{date(lot.purchased_at)}</td>
                      <td class="num-col">{dt(lot.purchase_price)}</td>
                      <td class="num-col">{lot.initial_quantity}</td>
                      <td class="num-col">
                        <span class={`badge ${lot.remaining_quantity > 0 ? 'badge-success' : 'badge-neutral'}`}>
                          {lot.remaining_quantity}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p class="empty">Aucun lot enregistré pour ce produit.</p>
          )}
        </div>
      </section>

      {editing && (
        <ProductFormModal
          product={p}
          onClose={() => setEditing(false)}
          onDone={() => { setEditing(false); void reload(); }}
        />
      )}
    </div>
  );
}

/* ==========================================================================
   MODALS FOR STOCK (Products, Purchases, Sales, Suppliers)
   ========================================================================== */

function ProductFormModal({
  product,
  onClose,
  onDone,
}: {
  product?: Product;
  onClose: () => void;
  onDone: () => void;
}) {
  const [f, setF] = useState({
    name: product?.name ?? '',
    category: (product?.category ?? 'accessoires_gsm') as Category,
    sku_mode: product ? 'manual' : 'auto',
    sku: product?.sku ?? '',
    barcode: product?.barcode ?? '',
    purchase_price: product ? dtInput(product.purchase_price) : '',
    sale_price: product ? dtInput(product.sale_price) : '',
    stock_min: String(product?.stock_min ?? 2),
    description: product?.description ?? '',
  });
  const save = useSave();
  const barcodeSearch = useLoad<Product[]>(f.barcode.trim() ? `/stock/products?q=${encodeURIComponent(f.barcode.trim())}` : null);
  const duplicateBarcode = barcodeSearch.data?.find((item) => item.barcode === f.barcode.trim() && item.id !== product?.id);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [mobileCameraAvailable, setMobileCameraAvailable] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));

  useEffect(() => {
    const media = window.matchMedia('(pointer: coarse) and (max-width: 900px)');
    const update = () => setMobileCameraAvailable(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  const moneyVal = (label: string, v: string) => {
    const n = v.trim() ? parseDt(v) : 0;
    if (n === null) throw new Error(`${label} : montant invalide`);
    return n;
  };

  return (
    <Dialog
      title={product ? `Modifier ${product.name}` : 'Nouveau produit'}
      description="Définissez la référence, les prix et le seuil d’alerte stock."
      onClose={onClose}
    >
      <form onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () => {
          if (duplicateBarcode) throw new Error(`Ce code-barres est déjà attribué à ${duplicateBarcode.name} (${duplicateBarcode.sku}).`);
          const min = Number(f.stock_min || 0);
          if (!Number.isSafeInteger(min) || min < 0) throw new Error('Stock minimum invalide');
          const payload = {
            name: f.name,
            category: f.category,
            barcode: f.barcode,
            description: f.description,
            purchase_price: moneyVal('Prix d’achat', f.purchase_price),
            sale_price: moneyVal('Prix de vente', f.sale_price),
            stock_min: min,
            ...(product ? { sku: f.sku } : { sku_mode: f.sku_mode, ...(f.sku_mode === 'manual' ? { sku: f.sku } : {}) }),
          };
          if (product) await put(`/stock/products/${product.id}`, payload);
          else await post('/stock/products', payload);
          onDone();
        });
      }}>
        <div class="grid">
          <Text id="p-name" label="Nom du produit" value={f.name} on={set('name')} required wide max={200} placeholder="ex: Écran Samsung A14 OLED" />
          <Select id="p-cat" label="Catégorie" value={f.category} on={set('category')} options={CAT_OPTIONS} />
          {!product && (
            <Select
              id="p-sku-mode"
              label="Référence SKU"
              value={f.sku_mode}
              on={set('sku_mode')}
              options={[
                { value: 'auto', label: 'Automatique (FX-…)' },
                { value: 'manual', label: 'Saisie manuelle' },
              ]}
            />
          )}
          {(product || f.sku_mode === 'manual') && (
            <Text id="p-sku" label="Code SKU" value={f.sku} on={set('sku')} required max={60} />
          )}
          <Text id="p-barcode" label="Code-barres (facultatif)" value={f.barcode} on={set('barcode')} max={100} />
          {duplicateBarcode && (
            <div class="notice" role="status">
              <span>Ce code-barres appartient déjà à <a href={`#produit-${duplicateBarcode.id}`}>{duplicateBarcode.name}</a> ({duplicateBarcode.sku}).
              </span>
            </div>
          )}
          {mobileCameraAvailable && (
            <button type="button" class="outline sm" onClick={() => setScannerOpen(true)}>
              <Icon n="scan" />Scanner avec le téléphone
            </button>
          )}
          <Money id="p-buy" label="Prix d’achat" value={f.purchase_price} on={set('purchase_price')} />
          <Money id="p-sell" label="Prix de vente" value={f.sale_price} on={set('sale_price')} />
          <Text id="p-min" label="Stock minimum d’alerte" type="number" mode="numeric" min={0} value={f.stock_min} on={set('stock_min')} />
          <Text id="p-desc" label="Description (facultatif)" value={f.description} on={set('description')} area wide max={1000} />
        </div>
        <ErrorText>{save.error}</ErrorText>
        <div class="modal-footer">
          <button type="button" class="outline" onClick={onClose}>Annuler</button>
          <button type="submit" disabled={save.busy}>Enregistrer</button>
        </div>
      </form>
      {scannerOpen && (
        <BarcodeScanner
          onClose={() => setScannerOpen(false)}
          onDetected={(value) => {
            set('barcode')(value);
            setScannerOpen(false);
          }}
        />
      )}
    </Dialog>
  );
}

type BarcodeDetectorResult = { rawValue: string };
type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<BarcodeDetectorResult[]>;
};
type BarcodeDetectorConstructor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

function BarcodeScanner({ onClose, onDetected }: { onClose: () => void; onDetected: (value: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const detected = useRef(onDetected);
  const [message, setMessage] = useState('Préparation de la caméra…');

  detected.current = onDetected;

  useEffect(() => {
    let stopped = false;
    let frame = 0;
    let stream: MediaStream | null = null;

    const start = async () => {
      const Detector = (window as Window & { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
      if (!Detector) {
        setMessage('Le scan caméra n’est pas pris en charge par ce navigateur. Saisissez le code-barres manuellement.');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setMessage('Caméra indisponible. Ouvrez Fix’it en HTTPS ou saisissez le code manuellement.');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        });
        if (stopped) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const element = video.current;
        if (!element) throw new Error('Caméra introuvable');
        element.srcObject = stream;
        await element.play();
        const detector = new Detector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code', 'itf'],
        });
        setMessage('Placez le code-barres dans le cadre.');
        const scan = async () => {
          if (stopped) return;
          try {
            if (element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
              const results = await detector.detect(element);
              const value = results.find((item) => item.rawValue.trim())?.rawValue.trim();
              if (value) {
                detected.current(value);
                return;
              }
            }
          } catch {
            setMessage('Lecture impossible. Ajustez la position du produit ou saisissez le code manuellement.');
          }
          if (!stopped) frame = requestAnimationFrame(() => { void scan(); });
        };
        frame = requestAnimationFrame(() => { void scan(); });
      } catch {
        setMessage('Accès caméra refusé ou indisponible. Autorisez la caméra ou saisissez le code manuellement.');
      }
    };

    void start();
    return () => {
      stopped = true;
      if (frame) cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
      if (video.current) video.current.srcObject = null;
    };
  }, []);

  return (
    <Dialog title="Scanner un code-barres" description="Utilisez la caméra arrière de votre téléphone." onClose={onClose}>
      <div class="stack">
        <video
          ref={video}
          autoplay
          muted
          playsInline
          style="display:block;width:100%;max-height:55vh;object-fit:contain;background:#111;border-radius:12px"
        />
        <p class="text-muted" role="status">{message}</p>
        <div class="modal-footer">
          <button type="button" class="outline" onClick={onClose}>Fermer le scanner</button>
        </div>
      </div>
    </Dialog>
  );
}

type LineDraft = { key: string; product_id: string; quantity: string; unit_price: string };

function PurchaseFormModal({
  products,
  suppliers,
  onClose,
  onDone,
}: {
  products: Product[];
  suppliers: Supplier[];
  onClose: () => void;
  onDone: () => void;
}) {
  const first = products[0];
  const [supplierId, setSupplierId] = useState('');
  const [purchasedAt, setPurchasedAt] = useState(today());
  const [note, setNote] = useState('');
  const [paid, setPaid] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([
    { key: crypto.randomUUID(), product_id: first?.id ?? '', quantity: '1', unit_price: first ? dtInput(first.purchase_price) : '' },
  ]);
  const save = useSave();

  const updateLine = (idx: number, patchLine: Partial<LineDraft>) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patchLine } : l)));
  };

  const total = lines.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (parseDt(l.unit_price) ?? 0), 0);

  return (
    <Dialog
      title="Nouvel achat de stock"
      description="Ajoute automatiquement les lots FIFO et débite la caisse du montant payé."
      size="lg"
      onClose={onClose}
    >
      <form onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () => {
          if (!products.length) throw new Error('Créez d’abord au moins un produit.');
          const items = lines.map((l) => {
            const qty = Number(l.quantity);
            const price = parseDt(l.unit_price);
            if (!l.product_id) throw new Error('Sélectionnez un produit pour chaque ligne.');
            if (!Number.isSafeInteger(qty) || qty < 1) throw new Error('Quantité invalide');
            if (price === null) throw new Error('Prix unitaire invalide');
            return { product_id: l.product_id, quantity: qty, unit_price: price };
          });
          const paidAmt = paid.trim() ? parseDt(paid) : 0;
          if (paidAmt === null) throw new Error('Montant payé invalide');
          await post('/stock/purchases', {
            supplier_id: supplierId || null,
            purchased_at: purchasedAt,
            paid: paidAmt,
            note,
            items,
          });
          onDone();
        });
      }}>
        <div class="form-section">
          <div class="grid">
            <Select
              id="pur-sup"
              label="Fournisseur"
              value={supplierId}
              on={setSupplierId}
              options={[
                { value: '', label: '— Sans fournisseur —' },
                ...suppliers.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
            <Text id="pur-date" label="Date d’achat" type="date" value={purchasedAt} on={setPurchasedAt} required />
          </div>
        </div>

        <div class="form-section">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="form-section-title">Produits achetés</span>
            <button
              type="button"
              class="outline sm"
              onClick={() => setLines((prev) => [
                ...prev,
                { key: crypto.randomUUID(), product_id: first?.id ?? '', quantity: '1', unit_price: first ? dtInput(first.purchase_price) : '' },
              ])}
            >
              <Icon n="plus" />Ajouter une ligne
            </button>
          </div>
          <div class="line-items">
            {lines.map((line, i) => (
              <div class="line-item" key={line.key}>
                <Select
                  id={`pur-p-${i}`}
                  label="Produit"
                  value={line.product_id}
                  on={(pid) => {
                    const found = products.find((x) => x.id === pid);
                    updateLine(i, { product_id: pid, unit_price: found ? dtInput(found.purchase_price) : line.unit_price });
                  }}
                  options={products.length
                    ? products.map((p) => ({ value: p.id, label: `${p.name} (${p.sku})` }))
                    : [{ value: '', label: 'Aucun produit disponible' }]}
                />
                <Text id={`pur-q-${i}`} label="Qté" type="number" mode="numeric" min={1} value={line.quantity} on={(v) => updateLine(i, { quantity: v })} required />
                <Money id={`pur-u-${i}`} label="Prix achat" value={line.unit_price} on={(v) => updateLine(i, { unit_price: v })} required />
                <button
                  type="button"
                  class="subtle icon-btn"
                  disabled={lines.length <= 1}
                  onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== i))}
                  aria-label="Retirer la ligne"
                >
                  <Icon n="trash" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div class="form-section">
          <div class="grid">
            <div class="field">
              <label>Total calculé</label>
              <div style="height:38px;display:flex;align-items:center;font-size:18px;font-weight:700" class="num">
                {dt(total)}
              </div>
            </div>
            <Money
              id="pur-paid"
              label="Montant payé en caisse"
              value={paid}
              on={setPaid}
              hint="Laissez 0 si achat à crédit fournisseur"
            />
            <Text id="pur-note" label="Note (facultatif)" value={note} on={setNote} wide max={1000} />
          </div>
        </div>

        <ErrorText>{save.error}</ErrorText>
        <div class="modal-footer">
          <button type="button" class="outline" onClick={onClose}>Annuler</button>
          <button type="submit" disabled={save.busy}>Enregistrer l’achat</button>
        </div>
      </form>
    </Dialog>
  );
}

function SaleFormModal({
  products,
  clients,
  onClose,
  onDone,
}: {
  products: Product[];
  clients: Client[];
  onClose: () => void;
  onDone: () => void;
}) {
  const inStock = products.filter((p) => p.stock_quantity > 0);
  const first = inStock[0];
  const [clientId, setClientId] = useState('');
  const [soldAt, setSoldAt] = useState(today());
  const [note, setNote] = useState('');
  const [paid, setPaid] = useState(first ? dtInput(first.sale_price) : '');
  const [paidTouched, setPaidTouched] = useState(false);
  const [lines, setLines] = useState<LineDraft[]>([
    { key: crypto.randomUUID(), product_id: first?.id ?? '', quantity: '1', unit_price: first ? dtInput(first.sale_price) : '' },
  ]);
  const save = useSave();

  const recomputeTotal = (list: LineDraft[]) =>
    list.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (parseDt(l.unit_price) ?? 0), 0);

  const updateLines = (next: LineDraft[]) => {
    setLines(next);
    if (!paidTouched) setPaid(dtInput(recomputeTotal(next)));
  };

  const updateLine = (idx: number, patchLine: Partial<LineDraft>) => {
    updateLines(lines.map((l, i) => (i === idx ? { ...l, ...patchLine } : l)));
  };

  const total = recomputeTotal(lines);

  return (
    <Dialog
      title="Nouvelle vente comptoir"
      description="Déstocke automatiquement les lots les plus anciens (FIFO) et encaisse en caisse."
      size="lg"
      onClose={onClose}
    >
      <form onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () => {
          if (!inStock.length) throw new Error('Aucun produit en stock disponible pour la vente.');
          const items = lines.map((l) => {
            const qty = Number(l.quantity);
            const price = parseDt(l.unit_price);
            if (!l.product_id) throw new Error('Sélectionnez un produit.');
            if (!Number.isSafeInteger(qty) || qty < 1) throw new Error('Quantité invalide');
            if (price === null) throw new Error('Prix de vente invalide');
            return { product_id: l.product_id, quantity: qty, unit_price: price };
          });
          const paidAmt = paid.trim() ? parseDt(paid) : 0;
          if (paidAmt === null) throw new Error('Montant encaissé invalide');
          await post('/stock/sales', {
            client_id: clientId || null,
            sold_at: soldAt,
            paid: paidAmt,
            note,
            items,
          });
          onDone();
        });
      }}>
        <div class="form-section">
          <div class="grid">
            <Select
              id="sal-cli"
              label="Client (facultatif)"
              value={clientId}
              on={setClientId}
              options={[
                { value: '', label: '— Client comptoir —' },
                ...clients.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
            <Text id="sal-date" label="Date de vente" type="date" value={soldAt} on={setSoldAt} required />
          </div>
        </div>

        <div class="form-section">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="form-section-title">Articles vendus</span>
            <button
              type="button"
              class="outline sm"
              disabled={!inStock.length}
              onClick={() => updateLines([
                ...lines,
                { key: crypto.randomUUID(), product_id: first?.id ?? '', quantity: '1', unit_price: first ? dtInput(first.sale_price) : '' },
              ])}
            >
              <Icon n="plus" />Ajouter un article
            </button>
          </div>
          <div class="line-items">
            {lines.map((line, i) => (
              <div class="line-item" key={line.key}>
                <Select
                  id={`sal-p-${i}`}
                  label="Produit"
                  value={line.product_id}
                  on={(pid) => {
                    const found = inStock.find((x) => x.id === pid);
                    updateLine(i, { product_id: pid, unit_price: found ? dtInput(found.sale_price) : line.unit_price });
                  }}
                  options={inStock.length
                    ? inStock.map((p) => ({ value: p.id, label: `${p.name} (stock: ${p.stock_quantity})` }))
                    : [{ value: '', label: 'Aucun produit en stock' }]}
                />
                <Text id={`sal-q-${i}`} label="Qté" type="number" mode="numeric" min={1} value={line.quantity} on={(v) => updateLine(i, { quantity: v })} required />
                <Money id={`sal-u-${i}`} label="Prix vente" value={line.unit_price} on={(v) => updateLine(i, { unit_price: v })} required />
                <button
                  type="button"
                  class="subtle icon-btn"
                  disabled={lines.length <= 1}
                  onClick={() => updateLines(lines.filter((_, idx) => idx !== i))}
                  aria-label="Retirer l’article"
                >
                  <Icon n="trash" />
                </button>
              </div>
            ))}
          </div>
        </div>

        <div class="form-section">
          <div class="grid">
            <div class="field">
              <label>Total vente</label>
              <div style="height:38px;display:flex;align-items:center;font-size:18px;font-weight:700" class="num in">
                {dt(total)}
              </div>
            </div>
            <Money
              id="sal-paid"
              label="Montant encaissé"
              value={paid}
              on={(v) => { setPaidTouched(true); setPaid(v); }}
              hint="Nécessite une caisse ouverte si > 0"
            />
            <Text id="sal-note" label="Note (facultatif)" value={note} on={setNote} wide max={1000} />
          </div>
        </div>

        <ErrorText>{save.error}</ErrorText>
        <div class="modal-footer">
          <button type="button" class="outline" onClick={onClose}>Annuler</button>
          <button type="submit" disabled={save.busy}>Valider la vente</button>
        </div>
      </form>
    </Dialog>
  );
}

function SupplierFormModal({
  supplier,
  onClose,
  onDone,
}: {
  supplier?: Supplier;
  onClose: () => void;
  onDone: () => void;
}) {
  const [f, setF] = useState({
    name: supplier?.name ?? '',
    phone: tel(supplier?.phone),
    email: supplier?.email ?? '',
    address: supplier?.address ?? '',
    notes: supplier?.notes ?? '',
  });
  const save = useSave();
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));

  return (
    <Dialog
      title={supplier ? 'Modifier le fournisseur' : 'Nouveau fournisseur'}
      description="Coordonnées du fournisseur de pièces ou d’accessoires."
      onClose={onClose}
    >
      <form onSubmit={(e) => {
        e.preventDefault();
        void save.run(async () => {
          if (supplier) await put(`/stock/suppliers/${supplier.id}`, f);
          else await post('/stock/suppliers', f);
          onDone();
        });
      }}>
        <div class="grid">
          <Text id="sup-name" label="Nom" value={f.name} on={set('name')} required wide max={150} />
          <Text id="sup-phone" label="Téléphone" type="tel" mode="tel" value={f.phone} on={set('phone')} />
          <Text id="sup-email" label="Email" type="email" value={f.email} on={set('email')} max={150} />
          <Text id="sup-addr" label="Adresse" value={f.address} on={set('address')} wide max={300} />
          <Text id="sup-notes" label="Notes" value={f.notes} on={set('notes')} area wide max={1000} />
        </div>
        <ErrorText>{save.error}</ErrorText>
        <div class="modal-footer">
          <button type="button" class="outline" onClick={onClose}>Annuler</button>
          <button type="submit" disabled={save.busy}>Enregistrer</button>
        </div>
      </form>
    </Dialog>
  );
}

function DeleteSupplierModal({
  supplier,
  onClose,
  onDone,
}: {
  supplier: Supplier;
  onClose: () => void;
  onDone: () => void;
}) {
  const save = useSave();
  return (
    <Dialog
      title="Supprimer le fournisseur"
      description="Cette action archive le fournisseur tout en préservant l’historique des achats."
      size="sm"
      onClose={onClose}
    >
      <p>Voulez-vous vraiment supprimer <b>{supplier.name}</b> ?</p>
      <ErrorText>{save.error}</ErrorText>
      <div class="modal-footer">
        <button type="button" class="outline" onClick={onClose}>Annuler</button>
        <button
          type="button"
          class="danger"
          disabled={save.busy}
          onClick={() => void save.run(async () => { await del(`/stock/suppliers/${supplier.id}`); onDone(); })}
        >
          Supprimer
        </button>
      </div>
    </Dialog>
  );
}


type LcdReference = {
  id: string;
  reference: string;
  technology: string;
  frame_type: string | null;
  connector: string | null;
  resolution: string | null;
  notes: string | null;
  compatibility_count: number;
  linked_products: number;
};

function LcdCatalogue() {
  const refs = useLoad<LcdReference[]>('/stock/lcd/references');
  const [reference, setReference] = useState('');
  const [technology, setTechnology] = useState('Incell');
  const [brand, setBrand] = useState('Infinix');
  const [model, setModel] = useState('');
  const [modelCode, setModelCode] = useState('');
  const [status, setStatus] = useState('needs_check');
  const [source, setSource] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [evidence, setEvidence] = useState('');
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const createReference = async (event: Event) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      await post('/stock/lcd/references', { reference, technology });
      setReference('');
      await refs.reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'Erreur'); }
    finally { setBusy(false); }
  };

  const createCompatibility = async (event: Event) => {
    event.preventDefault();
    if (!selected) { setError('Choisissez une référence LCD.'); return; }
    setBusy(true); setError('');
    try {
      await post('/stock/lcd/compatibility', {
        lcd_id: selected, brand, model, model_code: modelCode,
        status, source_label: source, source_url: sourceUrl, evidence_note: evidence,
      });
      setModel(''); setModelCode(''); setSource(''); setSourceUrl(''); setEvidence('');
      await refs.reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'Erreur'); }
    finally { setBusy(false); }
  };

  return (
    <div class="stack">
      <div class="card">
        <div class="card-head"><div><h2>Références LCD</h2><p>Créez les références techniques sans inventer de compatibilité.</p></div></div>
        <form class="form-grid" onSubmit={createReference}>
          <label>Référence<input required value={reference} onInput={e => setReference(e.currentTarget.value)} placeholder="Ex. REF-SMART7-IN" /></label>
          <label>Technologie<select value={technology} onChange={e => setTechnology(e.currentTarget.value)}>{['Original','Incell','TFT','GX','JK','Autre'].map(x => <option value={x}>{x}</option>)}</select></label>
          <div class="actions"><button type="submit" disabled={busy || !reference.trim()}><Icon n="plus" />Ajouter référence</button></div>
        </form>
      </div>
      <div class="card">
        <div class="card-head"><div><h2>Compatibilité appareil</h2><p>Une preuve détaillée est obligatoire pour le statut vérifié.</p></div></div>
        <form class="form-grid" onSubmit={createCompatibility}>
          <label>Référence LCD<select required value={selected} onChange={e => setSelected(e.currentTarget.value)}><option value="">Choisir…</option>{(refs.data ?? []).map(r => <option value={r.id}>{r.reference} · {r.technology}</option>)}</select></label>
          <label>Marque<input required value={brand} onInput={e => setBrand(e.currentTarget.value)} /></label>
          <label>Modèle<input required value={model} onInput={e => setModel(e.currentTarget.value)} placeholder="Smart 7" /></label>
          <label>Code modèle<input value={modelCode} onInput={e => setModelCode(e.currentTarget.value)} placeholder="X6515" /></label>
          <label>Statut<select value={status} onChange={e => setStatus(e.currentTarget.value)}><option value="needs_check">À vérifier</option><option value="claimed">Déclaré fournisseur</option><option value="verified">Vérifié (preuve obligatoire)</option></select></label>
          <label>Source<input required value={source} onInput={e => setSource(e.currentTarget.value)} placeholder="Fournisseur / fiche technique" /></label>
          <label>Lien source<input value={sourceUrl} onInput={e => setSourceUrl(e.currentTarget.value)} /></label>
          <label class="full">Preuve / détails de vérification<textarea value={evidence} onInput={e => setEvidence(e.currentTarget.value)} placeholder="Référence de nappe, connecteur, test ou documentation…" /></label>
          <div class="actions"><button type="submit" disabled={busy || !selected || !model.trim() || !source.trim()}><Icon n="plus" />Enregistrer compatibilité</button></div>
        </form>
        <ErrorText>{error || refs.error}</ErrorText>
      </div>
      <div class="card">
        <div class="card-head"><h2>Références enregistrées</h2></div>
        {refs.data?.length ? <div class="table-wrap"><table class="data-table"><thead><tr><th>Référence</th><th>Technologie</th><th>Compatibilités</th><th>Produits liés</th></tr></thead><tbody>{refs.data.map(r => <tr key={r.id}><td><b>{r.reference}</b></td><td>{r.technology}</td><td>{r.compatibility_count}</td><td>{r.linked_products}</td></tr>)}</tbody></table></div> : <div class="empty-state"><p>Aucune référence LCD enregistrée.</p></div>}
      </div>
    </div>
  );
}
