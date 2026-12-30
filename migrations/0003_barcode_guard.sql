-- Prevent assigning an already-used barcode to another product.
-- Existing product rows are preserved; these triggers guard future inserts/updates.
CREATE TRIGGER products_barcode_unique_insert
BEFORE INSERT ON products
WHEN NEW.barcode IS NOT NULL
  AND trim(NEW.barcode) <> ''
  AND EXISTS (SELECT 1 FROM products WHERE barcode = NEW.barcode)
BEGIN
  SELECT RAISE(ABORT, 'barcode_exists');
END;

CREATE TRIGGER products_barcode_unique_update
BEFORE UPDATE OF barcode ON products
WHEN NEW.barcode IS NOT NULL
  AND trim(NEW.barcode) <> ''
  AND EXISTS (
    SELECT 1 FROM products
    WHERE barcode = NEW.barcode AND id <> OLD.id
  )
BEGIN
  SELECT RAISE(ABORT, 'barcode_exists');
END;
