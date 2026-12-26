
import { useState } from 'preact/hooks';
import { dt } from '../format';
import { ErrorText, Icon, useDebounced, useLoad } from '../ui';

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

type ProductDetail = Product & {
  lots: ProductLot[];
};

const CATEGORIES: Record<Category, string> = {
  accessoires_gsm: 'Accessoires GSM',
  pieces_gsm: 'Pièces détachées GSM',
  accessoires_pc: 'Accessoires PC',
  consommables: 'Consommables réparation',
  autre: 'Autre',
};

export function Stock() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('all');
  const [low, setLow] = useState(false);

  const search = useDebounced(q);
  const path =
    `/stock/products?q=${encodeURIComponent(search)}` +
    `&category=${category}&low=${low ? '1' : '0'}`;

  const { data, error } = useLoad<Product[]>(path);
  const alerts = useLoad<{ count: number }>('/stock/alerts');

  return (
    <>
      <div class="title">
        <div>
          <h1>Stock</h1>
          <p>Gestion des produits et des quantités</p>
        </div>
        <button onClick={() => location.hash = '#achats'}>
          <Icon n="plus" /> Achat
        </button>
      </div>

      <div class="cols">
        <section class="notice">
          <b>Produits en alerte</b>
          <p>
            {alerts.data
              ? `${alerts.data.count} produit(s) sous le seuil minimum`
              : 'Chargement des alertes…'}
          </p>
        </section>

        <section class="notice">
          <b>Catalogue</b>
          <p>
            {data
              ? `${data.length} produit(s) affiché(s)`
              : 'Chargement…'}
          </p>
        </section>
      </div>

      <div class="chips">
        <button
          class={low ? 'ghost' : ''}
          aria-pressed={!low}
          onClick={() => setLow(false)}
        >
          Tous les produits
        </button>

        <button
          class={low ? '' : 'ghost'}
          aria-pressed={low}
          onClick={() => setLow(true)}
        >
          <Icon n="wrench" /> Stock faible
        </button>
      </div>

      <input
        type="search"
        class="search"
        value={q}
        onInput={(e) => setQ(e.currentTarget.value)}
        placeholder="Nom, SKU ou code-barres"
        aria-label="Rechercher un produit"
      />

      <label class="field">
        <span>Catégorie</span>
        <select
          value={category}
          onChange={(e) => setCategory(e.currentTarget.value)}
        >
          <option value="all">Toutes les catégories</option>
          {Object.entries(CATEGORIES).map(([key, label]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
      </label>

      <ErrorText>{error}</ErrorText>
      <ErrorText>{alerts.error}</ErrorText>

      {data && (
        data.length ? (
          <ul class="rows">
            {data.map((p) => {
              const isLow = p.stock_quantity <= p.stock_min;

              return (
                <li key={p.id}>
                  <a href={`#produit-${p.id}`}>
                    <span>
                      <b>{p.name}</b>
                      <small>
                        {p.sku} · {CATEGORIES[p.category]}
                      </small>
                      <small>
                        Achat : {dt(p.purchase_price)} · Vente : {dt(p.sale_price)}
                      </small>
                    </span>

                    <span class="end">
                      <b class={isLow ? 'late' : ''}>
                        {p.stock_quantity} unité(s)
                      </b>
                      <small>
                        Minimum : {p.stock_min}
                        {isLow ? ' · Stock faible' : ''}
                      </small>
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        ) : (
          <p class="empty">
            {q ? 'Aucun résultat.' : 'Aucun produit pour le moment.'}
          </p>
        )
      )}
    </>
  );
}

export function ProductView({ id }: { id: string }) {
  const { data: p, error } = useLoad<ProductDetail>(
    `/stock/products/${id}`,
  );

  if (!p) {
    return (
      <>
        <a class="back" href="#stock">
          <Icon n="back" /> Stock
        </a>
        <ErrorText>{error}</ErrorText>
        {!error && <p>Chargement du produit...</p>}
      </>
    );
  }

  const isLow = p.stock_quantity <= p.stock_min;

  return (
    <>
      <a class="back" href="#stock">
        <Icon n="back" /> Stock
      </a>

      <div class="title">
        <div>
          <h1>{p.name}</h1>
          <p>{p.sku}</p>
        </div>
        <span class={isLow ? 'late' : ''}>
          {p.stock_quantity} unité(s)
        </span>
      </div>

      <ErrorText>{error}</ErrorText>

      <div class="cols">
        <section class="notice">
          <b>Informations du produit</b>
          <p>Catégorie : {CATEGORIES[p.category]}</p>
          <p>Code-barres : {p.barcode || 'Non renseigné'}</p>
          <p>Prix d'achat : {dt(p.purchase_price)}</p>
          <p>Prix de vente : {dt(p.sale_price)}</p>
          <p>Stock minimum : {p.stock_min}</p>
          <p>État : {p.active ? 'Actif' : 'Inactif'}</p>
          {p.description && <p>{p.description}</p>}
        </section>

        <section class="notice">
          <b>État du stock</b>
          <p>Quantité actuelle : {p.stock_quantity}</p>
          <p>Seuil minimum : {p.stock_min}</p>
          <p>
            {isLow
              ? 'Stock faible : réapprovisionnement nécessaire'
              : 'Stock disponible'}
          </p>
        </section>
      </div>

      <section>
        <h2>Historique des lots</h2>

        {p.lots.length ? (
          <ul class="rows">
            {p.lots.map((lot) => (
              <li key={lot.id}>
                <div>
                  <b>{lot.supplier_name || 'Fournisseur non renseigné'}</b>
                  <small>Date : {lot.purchased_at}</small>
                  <small>Prix d'achat : {dt(lot.purchase_price)}</small>
                  <small>Quantité initiale : {lot.initial_quantity}</small>
                  <small>Quantité restante : {lot.remaining_quantity}</small>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p class="empty">Aucun lot enregistré.</p>
        )}
      </section>
    </>
  );
}
