-- Prevent assigning an already-used non-empty barcode to another product.
-- Existing product rows are preserved; the index guards future inserts and updates.
CREATE UNIQUE INDEX idx_products_barcode_unique
ON products(barcode)
WHERE barcode IS NOT NULL AND trim(barcode) <> '';
