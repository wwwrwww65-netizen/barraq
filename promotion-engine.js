(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.PromotionEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function isWithinPeriod(startAt, endAt, now) {
        const time = now instanceof Date ? now.getTime() : Number(now);
        const start = startAt ? new Date(startAt).getTime() : NaN;
        const end = endAt ? new Date(endAt).getTime() : NaN;
        if (startAt && (!Number.isFinite(start) || time < start)) return false;
        if (endAt && (!Number.isFinite(end) || time > end)) return false;
        return true;
    }

    function calculate(product, promotions, now) {
        const basePrice = Math.max(0, Number(product && product.price) || 0);
        if (!product || !Number.isFinite(basePrice) || basePrice <= 0) {
            return { originalPrice: basePrice, price: basePrice, discountAmount: 0, promotionId: null, promotionName: '' };
        }

        const candidates = [];
        const addCandidate = (source, id, name, type, value, priority) => {
            const amount = Number(value);
            if (!Number.isFinite(amount) || amount <= 0) return;
            let price = type === 'percentage' ? basePrice * (1 - Math.min(amount, 100) / 100) : Math.min(basePrice, amount);
            price = Math.max(0, Math.min(basePrice, Math.round((price + Number.EPSILON) * 100) / 100));
            const saving = Math.round((basePrice - price + Number.EPSILON) * 100) / 100;
            if (saving > 0) candidates.push({ source, id: id || null, name: name || '', price, saving, priority: Number(priority) || 0 });
        };

        if (product.discountEnabled === true && isWithinPeriod(product.discountStartAt, product.discountEndAt, now)) {
            addCandidate('product', product.id, 'خصم الصنف', product.discountType, product.discountValue, 0);
        }

        for (const promo of Array.isArray(promotions) ? promotions : []) {
            if (!promo || promo.discountType !== 'percentage' || promo.isActive !== true || !isWithinPeriod(promo.startsAt, promo.endsAt, now)) continue;
            const applies = promo.scope === 'all'
                || (promo.scope === 'category' && (Array.isArray(promo.categoryIds) ? promo.categoryIds : (promo.categoryId != null ? [promo.categoryId] : [])).some(id => String(id) === String(product.categoryId)))
                || (promo.scope === 'products' && Array.isArray(promo.productIds) && promo.productIds.some(id => String(id) === String(product.id)));
            if (!applies) continue;
            addCandidate('promotion', promo.id, promo.name, promo.discountType, promo.discountValue, promo.priority);
        }

        candidates.sort((a, b) => b.saving - a.saving || b.priority - a.priority || String(a.id || '').localeCompare(String(b.id || '')));
        const best = candidates[0];
        if (!best) return { originalPrice: basePrice, price: basePrice, discountAmount: 0, promotionId: null, promotionName: '' };
        return {
            originalPrice: basePrice,
            price: best.price,
            discountAmount: best.saving,
            promotionId: best.id,
            promotionName: best.name,
            discountSource: best.source
        };
    }

    return { isWithinPeriod, calculate };
});
