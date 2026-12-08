import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const engine = require('../../promotion-engine.js');

describe('PromotionEngine.calculate', () => {
  const now = new Date('2026-11-11T12:00:00');
  const product = { id: 'p1', categoryId: 'c1', price: 100 };

  it('applies an active percentage campaign to all products', () => {
    const result = engine.calculate(product, [{
      id: 'a', name: 'عرض 10%', isActive: true, scope: 'all',
      discountType: 'percentage', discountValue: 10,
      startsAt: '2026-11-11T00:00', endsAt: '2026-11-12T00:00'
    }], now);
    expect(result.price).toBe(90);
    expect(result.discountAmount).toBe(10);
    expect(result.promotionId).toBe('a');
  });

  it('ignores legacy fixed-price promotions', () => {
    const result = engine.calculate(product, [{
      id: 'b', name: 'عرض قديم', isActive: true, scope: 'category', categoryId: 'c1',
      discountType: 'fixed_price', discountValue: 65
    }], now);
    expect(result.price).toBe(100);
    expect(result.discountAmount).toBe(0);
  });

  it('ignores inactive, expired, and non-matching campaigns', () => {
    const list = [
      { id: 'x', isActive: false, scope: 'all', discountType: 'percentage', discountValue: 50 },
      { id: 'y', isActive: true, scope: 'category', categoryId: 'other', discountType: 'percentage', discountValue: 50 },
      { id: 'z', isActive: true, scope: 'all', discountType: 'percentage', discountValue: 50, endsAt: '2026-11-10T23:59' }
    ];
    expect(engine.calculate(product, list, now).price).toBe(100);
  });

  it('never stacks discounts and selects the greatest saving', () => {
    const result = engine.calculate({ ...product, discountEnabled: true, discountType: 'percentage', discountValue: 10 }, [
      { id: 'c', name: 'عرض 25%', isActive: true, scope: 'all', discountType: 'percentage', discountValue: 25 },
      { id: 'd', name: 'عرض 5%', isActive: true, scope: 'all', discountType: 'percentage', discountValue: 5 }
    ], now);
    expect(result.price).toBe(75);
    expect(result.discountAmount).toBe(25);
    expect(result.promotionId).toBe('c');
  });

  it('ignores invalid zero-value product discounts', () => {
    const result = engine.calculate({
      ...product, discountEnabled: true, discountType: 'fixed_price', discountValue: 0
    }, [], now);
    expect(result.price).toBe(100);
    expect(result.discountAmount).toBe(0);
  });

  it('applies a valid product-level percentage discount', () => {
    const result = engine.calculate({ ...product, discountEnabled: true, discountType: 'percentage', discountValue: 20 }, [], now);
    expect(result.price).toBe(80);
    expect(result.discountAmount).toBe(20);
    expect(result.discountSource).toBe('product');
  });

  it('applies a campaign to any number of selected categories only', () => {
    const promo = { id:'multi-category', isActive:true, scope:'category', categoryIds:['c1','c3','c7'], discountType:'percentage', discountValue:15 };
    expect(engine.calculate({ ...product, categoryId:'c1' }, [promo], now).price).toBe(85);
    expect(engine.calculate({ ...product, categoryId:'c7' }, [promo], now).price).toBe(85);
    expect(engine.calculate({ ...product, categoryId:'c2' }, [promo], now).price).toBe(100);
  });

  it('supports legacy single-category promotions', () => {
    const promo = { id:'legacy-category', isActive:true, scope:'category', categoryId:'c1', discountType:'percentage', discountValue:12 };
    expect(engine.calculate(product, [promo], now).price).toBe(88);
  });

  it('applies a campaign only to explicitly selected products', () => {
    const promo = { id:'only-p2', isActive:true, scope:'products', productIds:['p2'], discountType:'percentage', discountValue:30 };
    expect(engine.calculate(product, [promo], now).price).toBe(100);
    expect(engine.calculate({ ...product, id:'p2' }, [promo], now).price).toBe(70);
  });
});
