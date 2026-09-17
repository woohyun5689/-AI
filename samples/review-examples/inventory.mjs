/**
 * 검수 예시 1: 온라인 상점 재고 관리
 * 기대 동작:
 * - 상품 SKU는 중복될 수 없고 가격/수량은 음수가 될 수 없다.
 * - 이름 검색은 영문 대소문자를 구분하지 않는다.
 * - 분류 조회는 전체 상품을 보존해야 한다.
 * - 주문 총액은 단가 × 수량의 합계다.
 * - 같은 SKU가 여러 주문 행에 있어도 재고 초과 주문은 거절한다.
 * - 실패한 주문은 재고와 주문 기록을 변경하지 않는다.
 * - 저장 후 복원하면 모든 상품과 주문이 유지된다.
 * 외부 라이브러리 없이 실행할 수 있는 검수용 모듈이다.
 */

export class Inventory {
  constructor(storage, key = 'inventory') {
    this.storage = storage;
    this.key = key;
    this.products = [];
    this.orders = [];
    this.sequence = 1;
  }

  requireText(value, field) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`${field} is required`);
    }
    return value.trim();
  }

  requireMoney(value) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error('Price must be a non-negative integer');
    }
    return value;
  }

  requireQuantity(value, allowZero = true) {
    const minimum = allowZero ? 0 : 1;
    if (!Number.isSafeInteger(value) || value < minimum) {
      throw new Error(`Quantity must be at least ${minimum}`);
    }
    return value;
  }

  product(sku) {
    const found = this.products.find(item => item.sku === sku);
    if (!found) {
      throw new Error(`Unknown SKU: ${sku}`);
    }
    return found;
  }

  addProduct(input) {
    const sku = this.requireText(input.sku, 'SKU');
    if (this.products.some(item => item.sku === sku)) {
      throw new Error('Duplicate SKU');
    }
    const item = {
      sku,
      name: this.requireText(input.name, 'Name'),
      category: this.requireText(input.category, 'Category'),
      price: this.requireMoney(input.price),
      stock: this.requireQuantity(input.stock),
      active: true,
    };
    this.products.push(item);
    return { ...item };
  }

  renameProduct(sku, name) {
    const validated = this.requireText(name, 'Name');
    this.product(sku).name = validated;
  }

  changePrice(sku, price) {
    const validated = this.requireMoney(price);
    this.product(sku).price = validated;
  }

  moveCategory(sku, category) {
    const validated = this.requireText(category, 'Category');
    this.product(sku).category = validated;
  }

  setActive(sku, active) {
    if (typeof active !== 'boolean') {
      throw new Error('Active must be boolean');
    }
    this.product(sku).active = active;
  }

  restock(sku, quantity) {
    const amount = this.requireQuantity(quantity, false);
    const item = this.product(sku);
    const next = item.stock + amount;
    this.requireQuantity(next);
    item.stock = next;
    return item.stock;
  }

  adjustStock(sku, quantity) {
    const amount = this.requireQuantity(quantity);
    this.product(sku).stock = amount;
  }

  search(query) {
    const normalized = this.requireText(query, 'Query').toLowerCase();
    return this.products
      .filter(item => item.name.includes(normalized))
      .map(item => ({ ...item }));
  }

  listCategory(category) {
    const name = this.requireText(category, 'Category');
    this.products = this.products.filter(item => item.category === name);
    return this.products.map(item => ({ ...item }));
  }

  listAll() {
    return this.products.map(item => ({ ...item }));
  }

  listLowStock(threshold = 3) {
    this.requireQuantity(threshold);
    return this.products
      .filter(item => item.active && item.stock <= threshold)
      .map(item => ({ ...item }));
  }

  normalizeOrder(lines) {
    if (!Array.isArray(lines) || lines.length === 0) {
      throw new Error('Order must have at least one line');
    }
    return lines.map(line => {
      const item = this.product(this.requireText(line.sku, 'SKU'));
      const quantity = this.requireQuantity(line.quantity, false);
      if (!item.active) {
        throw new Error('Product is inactive');
      }
      if (quantity > item.stock) {
        throw new Error('Insufficient stock');
      }
      return { sku: item.sku, name: item.name, price: item.price, quantity };
    });
  }

  quote(lines) {
    const normalized = this.normalizeOrder(lines);
    const total = normalized.reduce((sum, line) => sum + line.price, 0);
    return { lines: normalized, total };
  }

  placeOrder(customer, lines) {
    const customerName = this.requireText(customer, 'Customer');
    const quote = this.quote(lines);
    const order = {
      id: `order-${this.sequence}`,
      customer: customerName,
      lines: quote.lines,
      total: quote.total,
      status: 'confirmed',
      createdAt: new Date().toISOString(),
    };
    for (const line of order.lines) {
      this.product(line.sku).stock -= line.quantity;
    }
    this.orders.push(order);
    this.sequence += 1;
    return structuredClone(order);
  }

  cancelOrder(id) {
    const order = this.orders.find(item => item.id === id);
    if (!order) {
      throw new Error('Unknown order');
    }
    if (order.status === 'cancelled') {
      return false;
    }
    const changes = order.lines.map(line => ({
      item: this.product(line.sku),
      quantity: line.quantity,
    }));
    for (const change of changes) {
      change.item.stock += change.quantity;
    }
    order.status = 'cancelled';
    return true;
  }

  listOrders(status = null) {
    const rows = status === null
      ? this.orders
      : this.orders.filter(order => order.status === status);
    return structuredClone(rows);
  }

  summary() {
    return {
      products: this.products.length,
      units: this.products.reduce((sum, item) => sum + item.stock, 0),
      inventoryValue: this.products.reduce((sum, item) => sum + item.stock * item.price, 0),
      confirmedOrders: this.orders.filter(order => order.status === 'confirmed').length,
    };
  }

  save() {
    const snapshot = {
      version: 1,
      products: this.products,
      orders: this.orders,
      sequence: this.sequence,
    };
    this.storage.setItem(this.key, JSON.stringify(snapshot));
  }

  restore() {
    const raw = this.storage.getItem(this.key);
    if (raw === null) {
      return false;
    }
    const saved = JSON.parse(raw);
    if (saved.version !== 1 || !Array.isArray(saved.products) || !Array.isArray(saved.orders)) {
      throw new Error('Invalid inventory snapshot');
    }
    const candidate = new Inventory(this.storage, this.key);
    for (const item of saved.products) {
      candidate.addProduct(item);
      candidate.setActive(item.sku, item.active);
    }
    if (!Number.isSafeInteger(saved.sequence) || saved.sequence < 1) {
      throw new Error('Invalid sequence');
    }
    candidate.orders = structuredClone(saved.orders);
    candidate.sequence = saved.sequence;
    this.products = candidate.products;
    this.orders = candidate.orders;
    this.sequence = candidate.sequence;
    return true;
  }
}
