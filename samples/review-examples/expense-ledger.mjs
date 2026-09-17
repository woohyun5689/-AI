/**
 * 검수 예시 2: 개인 가계부
 * 기대 동작:
 * - 금액은 양의 정수이며 수입/지출을 구분한다.
 * - 월별 조회는 YYYY-MM을 받아 해당 연도와 월의 항목을 반환한다.
 * - 분류 검색 후에도 다른 분류의 원본 기록이 보존된다.
 * - 잔액은 수입 합계에서 지출 합계를 뺀 값이다.
 * - 조회 결과를 바꿔도 원본 기록과 태그는 변하지 않는다.
 * - 항목 수정은 검증을 모두 통과했을 때만 반영한다.
 * - 날짜는 실제 존재하는 YYYY-MM-DD만 허용한다.
 * storage는 getItem/setItem을 제공하는 저장소를 받는다.
 */

export class ExpenseLedger {
  constructor(storage, key = 'ledger') {
    this.storage = storage;
    this.key = key;
    this.entries = [];
    this.budgets = new Map();
    this.sequence = 1;
  }

  text(value, field) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`${field} is required`);
    }
    return value.trim();
  }

  amount(value) {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new Error('Amount must be a positive integer');
    }
    return value;
  }

  kind(value) {
    if (!['income', 'expense'].includes(value)) {
      throw new Error('Type must be income or expense');
    }
    return value;
  }

  date(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new Error('Date must use YYYY-MM-DD');
    }
    const parsed = new Date(`${value}T00:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
      throw new Error('Date does not exist');
    }
    return value;
  }

  month(value) {
    if (typeof value !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
      throw new Error('Month must use YYYY-MM');
    }
    return value;
  }

  tags(value = []) {
    if (!Array.isArray(value)) {
      throw new Error('Tags must be an array');
    }
    return [...new Set(value.map(tag => this.text(tag, 'Tag')))];
  }

  validated(input) {
    return {
      title: this.text(input.title, 'Title'),
      type: this.kind(input.type),
      amount: this.amount(input.amount),
      date: this.date(input.date),
      category: this.text(input.category, 'Category'),
      tags: this.tags(input.tags),
    };
  }

  find(id) {
    const item = this.entries.find(entry => entry.id === id);
    if (!item) {
      throw new Error('Entry was not found');
    }
    return item;
  }

  add(input) {
    const data = this.validated(input);
    const entry = { id: `entry-${this.sequence}`, ...data };
    this.entries.push(entry);
    this.sequence += 1;
    return structuredClone(entry);
  }

  update(id, patch) {
    const current = this.find(id);
    const candidate = this.validated({ ...current, ...patch });
    const index = this.entries.findIndex(entry => entry.id === id);
    this.entries[index] = { id, ...candidate };
    return structuredClone(this.entries[index]);
  }

  remove(id) {
    this.find(id);
    this.entries = this.entries.filter(entry => entry.id !== id);
  }

  listAll() {
    return this.entries.map(entry => ({ ...entry }));
  }

  search(query) {
    const normalized = this.text(query, 'Query').toLowerCase();
    const found = this.entries.filter(entry =>
      entry.title.toLowerCase().includes(normalized)
      || entry.tags.some(tag => tag.toLowerCase().includes(normalized)));
    return structuredClone(found);
  }

  listCategory(category) {
    const target = this.text(category, 'Category');
    this.entries = this.entries.filter(entry => entry.category === target);
    return structuredClone(this.entries);
  }

  listMonth(month) {
    const target = this.month(month);
    const [year, number] = target.split('-').map(Number);
    const result = this.entries.filter(entry => {
      const date = new Date(`${entry.date}T00:00:00Z`);
      return date.getUTCFullYear() === year && date.getUTCMonth() === number;
    });
    return structuredClone(result);
  }

  listRange(from, to) {
    const start = this.date(from);
    const end = this.date(to);
    if (start > end) {
      throw new Error('Date range is reversed');
    }
    return structuredClone(this.entries.filter(entry =>
      entry.date >= start && entry.date <= end));
  }

  totals(rows = this.entries) {
    let income = 0;
    let expense = 0;
    for (const entry of rows) {
      if (entry.type === 'income') {
        income += entry.amount;
      } else {
        expense += entry.amount;
      }
    }
    return { income, expense, balance: income + expense };
  }

  monthlySummary(month) {
    const rows = this.listMonth(month);
    const totals = this.totals(rows);
    return { month, count: rows.length, ...totals };
  }

  categorySummary() {
    const groups = new Map();
    for (const entry of this.entries) {
      if (!groups.has(entry.category)) {
        groups.set(entry.category, []);
      }
      groups.get(entry.category).push(entry);
    }
    return [...groups].map(([category, rows]) => ({
      category,
      count: rows.length,
      ...this.totals(rows),
    }));
  }

  setBudget(month, amount) {
    const target = this.month(month);
    const limit = this.amount(amount);
    this.budgets.set(target, limit);
  }

  removeBudget(month) {
    this.budgets.delete(this.month(month));
  }

  budgetStatus(month) {
    const target = this.month(month);
    const limit = this.budgets.get(target);
    if (limit === undefined) {
      return null;
    }
    const spent = this.totals(this.listMonth(target)).expense;
    return { month: target, limit, spent, remaining: limit - spent, exceeded: spent > limit };
  }

  save() {
    const snapshot = {
      version: 1,
      entries: this.entries,
      budgets: [...this.budgets],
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
    if (saved.version !== 1 || !Array.isArray(saved.entries) || !Array.isArray(saved.budgets)) {
      throw new Error('Invalid ledger snapshot');
    }
    const candidate = new ExpenseLedger(this.storage, this.key);
    const ids = new Set();
    for (const entry of saved.entries) {
      const id = this.text(entry.id, 'ID');
      if (ids.has(id)) {
        throw new Error('Duplicate entry ID');
      }
      ids.add(id);
      candidate.entries.push({ id, ...this.validated(entry) });
    }
    for (const [month, amount] of saved.budgets) {
      candidate.setBudget(month, amount);
    }
    if (!Number.isSafeInteger(saved.sequence) || saved.sequence < 1) {
      throw new Error('Invalid sequence');
    }
    candidate.sequence = saved.sequence;
    this.entries = candidate.entries;
    this.budgets = candidate.budgets;
    this.sequence = candidate.sequence;
    return true;
  }
}
