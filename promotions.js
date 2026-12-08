document.addEventListener('DOMContentLoaded', async () => {
  const { ipcRenderer } = require('electron');
  const $ = (id) => document.getElementById(id);
  let products = [], categories = [], promotions = [], selectedProducts = new Set(), selectedCategories = new Set();
  const form = $('promotion-form');

  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = (value) => window.MisterCasherCurrency ? MisterCasherCurrency.format(value) : Number(value).toFixed(2);
  const selectedScope = () => document.querySelector('input[name="promotion-scope"]:checked')?.value || 'all';

  function statusOf(promo) {
    if (promo.discountType !== 'percentage' || promo.isActive !== true) return 'inactive';
    const now = Date.now(), start = promo.startsAt ? new Date(promo.startsAt).getTime() : NaN, end = promo.endsAt ? new Date(promo.endsAt).getTime() : NaN;
    if (Number.isFinite(start) && now < start) return 'scheduled';
    if (Number.isFinite(end) && now > end) return 'inactive';
    return 'active';
  }
  const statusLabel = (status) => status === 'active' ? 'فعّال الآن' : status === 'scheduled' ? 'مجدول' : 'متوقف / منتهي';
  const scopeLabel = (p) => p.scope === 'all' ? 'كل الأصناف' : p.scope === 'category' ? (() => { const ids = Array.isArray(p.categoryIds) ? p.categoryIds : (p.categoryId != null ? [p.categoryId] : []); const names = ids.map(id => categories.find(c => String(c.id) === String(id))).filter(Boolean).map(c => c.nameAr || c.name || c.id); return ids.length + ' أقسام: ' + (names.join('، ') || 'أقسام محذوفة'); })() : (Array.isArray(p.productIds) ? p.productIds.length : 0) + ' صنف محدد';

  function updateScopeFields() {
    $('category-field').hidden = selectedScope() !== 'category';
    $('products-field').hidden = selectedScope() !== 'products';
    renderCategoryPicker($('category-search').value);
  }
  function renderCategoryPicker(filter) {
    const q = String(filter || '').trim().toLowerCase();
    const list = categories.filter(c => c && String(c.nameAr || c.name || '').toLowerCase().includes(q));
    $('promotion-categories').innerHTML = list.length ? list.map(c => `<label class="category-choice"><input type="checkbox" value="${esc(c.id)}" ${selectedCategories.has(String(c.id)) ? 'checked' : ''}><span>${esc(c.nameAr || c.name || c.id)}</span></label>`).join('') : '<div class="empty-state">لا توجد أقسام مطابقة</div>';
    $('selected-categories-count').textContent = selectedCategories.size + ' محدد';
    const visibleIds = list.map(c => String(c.id));
    $('select-all-categories').checked = visibleIds.length > 0 && visibleIds.every(id => selectedCategories.has(id));
    $('select-all-categories').indeterminate = visibleIds.some(id => selectedCategories.has(id)) && !$('select-all-categories').checked;
  }
  function renderPicker(filter) {
    const q = String(filter || '').trim().toLowerCase();
    const list = products.filter(p => p && p.isActive !== false && String(p.nameAr || '').toLowerCase().includes(q));
    $('promotion-products').innerHTML = list.length ? list.map(p => `
      <label class="product-choice"><input type="checkbox" value="${esc(p.id)}" ${selectedProducts.has(String(p.id)) ? 'checked' : ''}><span>${esc(p.nameAr || p.name || p.id)}</span><small>${money(p.price || 0)}</small></label>`).join('') : '<div class="empty-state">لا توجد أصناف مطابقة</div>';
    $('selected-products-count').textContent = selectedProducts.size + ' محدد';
  }
  function renderStats() {
    const now = promotions.map(p => statusOf(p));
    $('stat-total').textContent = promotions.length;
    $('stat-active').textContent = now.filter(s => s === 'active').length;
    $('stat-scheduled').textContent = now.filter(s => s === 'scheduled').length;
  }
  function renderPromotions() {
    const q = $('promotion-filter').value.trim().toLowerCase(), filter = $('status-filter').value;
    const list = promotions.filter(p => String(p.name || '').toLowerCase().includes(q) && (filter === 'all' || statusOf(p) === filter)).sort((a,b) => (Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0)));
    $('promotions-list').innerHTML = list.length ? list.map(p => {
      const supported = p.discountType === 'percentage';
      const status = supported ? statusOf(p) : 'inactive';
      const typeText = supported ? Number(p.discountValue) + '%' : 'غير متاح';
      const period = [p.startsAt ? new Date(p.startsAt).toLocaleString('ar-SA-u-nu-latn') : 'فوري', p.endsAt ? new Date(p.endsAt).toLocaleString('ar-SA-u-nu-latn') : 'بدون تاريخ نهاية'].join(' — ');
      const actions = supported
        ? `<button data-action="edit" data-id="${esc(p.id)}"><i class="ph ph-pencil-simple"></i> تعديل</button><button data-action="toggle" data-id="${esc(p.id)}">${p.isActive ? 'إيقاف العرض' : 'تفعيل العرض'}</button>`
        : '<span>عرض قديم غير مدعوم</span>';
      return `<article class="promotion-card"><div><span class="promo-status ${status}">${supported ? statusLabel(status) : 'غير مدعوم'}</span><h3>${esc(p.name)}</h3><p>${esc(p.description || scopeLabel(p))}</p><div class="promotion-meta"><span>${esc(scopeLabel(p))}</span><span>${esc(period)}</span></div><div class="promotion-actions">${actions}<button class="delete" data-action="delete" data-id="${esc(p.id)}"><i class="ph ph-trash"></i> حذف</button></div></div><div class="promo-discount">${esc(typeText)}<small>${supported ? 'خصم نسبي' : 'نوع عرض قديم'}</small></div></article>`;
    }).join('') : '<div class="empty-state"><i class="ph ph-tag"></i><p>لا توجد عروض تطابق البحث أو الفلتر.</p></div>';
    renderStats();
  }
  function resetForm() {
    form.reset(); $('promotion-id').value = ''; $('promotion-active').checked = true;
    document.querySelector('input[name="promotion-scope"][value="all"]').checked = true;
    selectedProducts = new Set(); selectedCategories = new Set(); $('category-search').value = ''; $('form-title').textContent = 'إنشاء عرض جديد'; $('save-promotion').innerHTML = '<i class="ph ph-floppy-disk"></i> حفظ العرض';
    $('form-message').textContent = ''; $('form-message').className = 'form-message';
    if (typeof $('promotion-start')?.refreshModernDate === 'function') $('promotion-start').refreshModernDate();
    if (typeof $('promotion-end')?.refreshModernDate === 'function') $('promotion-end').refreshModernDate();
    updateScopeFields(); renderPicker($('product-search').value);
  }
  function editPromotion(id) {
    const p = promotions.find(x => String(x.id) === String(id)); if (!p || p.discountType !== 'percentage') return;
    $('promotion-id').value = p.id; $('promotion-name').value = p.name || ''; $('promotion-description').value = p.description || '';
    document.querySelectorAll('input[name="promotion-scope"]').forEach(el => el.checked = el.value === p.scope);
    selectedCategories = new Set((Array.isArray(p.categoryIds) ? p.categoryIds : (p.categoryId != null ? [p.categoryId] : [])).map(String));
    $('discount-value').value = p.discountValue; $('promotion-start').value = p.startsAt || ''; $('promotion-end').value = p.endsAt || '';
    $('promotion-active').checked = p.isActive === true; selectedProducts = new Set((p.productIds || []).map(String));
    $('form-title').textContent = 'تعديل العرض'; $('save-promotion').innerHTML = '<i class="ph ph-check"></i> حفظ التعديلات';
    $('form-message').textContent = ''; $('form-message').className = 'form-message';
    if (typeof $('promotion-start')?.refreshModernDate === 'function') $('promotion-start').refreshModernDate();
    if (typeof $('promotion-end')?.refreshModernDate === 'function') $('promotion-end').refreshModernDate();
    updateScopeFields(); renderPicker($('product-search').value);
    $('promotion-form').scrollIntoView({behavior:'smooth',block:'start'});
  }
  async function loadData() {
    try {
      const result = await Promise.all([ipcRenderer.invoke('db-get-products'), ipcRenderer.invoke('db-get-categories'), ipcRenderer.invoke('db-get-promotions')]);
      products = Array.isArray(result[0]) ? result[0] : []; categories = Array.isArray(result[1]) ? result[1] : []; promotions = Array.isArray(result[2]) ? result[2] : [];
      renderCategoryPicker($('category-search').value); renderPicker($('product-search').value); renderPromotions();
    } catch (error) {
      $('promotions-list').innerHTML = '<div class="empty-state">تعذر تحميل بيانات العروض. تحقق من اتصال قاعدة البيانات ثم أعد المحاولة.</div>';
      console.error('[Promotions] load failed:', error);
    }
  }

  document.querySelectorAll('input[name="promotion-scope"]').forEach(el => el.addEventListener('change', updateScopeFields));
  $('promotion-categories').addEventListener('change', e => {
    const input = e.target.closest('input[type="checkbox"]'); if (!input) return;
    if (input.checked) selectedCategories.add(String(input.value)); else selectedCategories.delete(String(input.value));
    renderCategoryPicker($('category-search').value);
  });
  $('select-all-categories').addEventListener('change', e => {
    categories.filter(c => c && c.id != null).forEach(c => e.target.checked ? selectedCategories.add(String(c.id)) : selectedCategories.delete(String(c.id)));
    renderCategoryPicker($('category-search').value);
  });
  $('category-search').addEventListener('input', () => renderCategoryPicker($('category-search').value));
  $('promotion-products').addEventListener('change', e => {
    const input = e.target.closest('input[type="checkbox"]'); if (!input) return;
    if (input.checked) selectedProducts.add(String(input.value)); else selectedProducts.delete(String(input.value));
    $('selected-products-count').textContent = selectedProducts.size + ' محدد';
  });
  $('product-search').addEventListener('input', () => renderPicker($('product-search').value));
  $('promotion-filter').addEventListener('input', renderPromotions); $('status-filter').addEventListener('change', renderPromotions);
  $('refresh-promotions').addEventListener('click', loadData); $('reset-promotion').addEventListener('click', resetForm);
  const presetsRow = $('discount-presets-row');
  if (presetsRow) {
    presetsRow.addEventListener('click', e => {
      const chip = e.target.closest('.discount-preset-chip');
      if (!chip) return;
      const val = chip.dataset.pct;
      if (val && $('discount-value')) {
        $('discount-value').value = val;
        $('discount-value').focus();
      }
    });
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const scope = selectedScope(), value = Number($('discount-value').value);
    const startsAt = $('promotion-start').value || '', endsAt = $('promotion-end').value || '';
    if (!Number.isFinite(value) || value <= 0 || value > 100) return showMessage('أدخل نسبة خصم صحيحة من 0.01 إلى 100%.', true);
    if (scope === 'category' && !selectedCategories.size) return showMessage('اختر قسماً واحداً على الأقل أو حدد جميع الأقسام.', true);
    if (scope === 'products' && !selectedProducts.size) return showMessage('حدد صنفاً واحداً على الأقل.', true);
    if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) return showMessage('تاريخ ووقت النهاية يجب أن يكونا بعد البداية.', true);
    const id = $('promotion-id').value || ('PROMO_' + Date.now() + '_' + Math.random().toString(36).slice(2,7));
    const promo = { id, name: $('promotion-name').value.trim(), description: $('promotion-description').value.trim(), scope, categoryIds: scope === 'category' ? Array.from(selectedCategories) : [], productIds: scope === 'products' ? Array.from(selectedProducts) : [], discountType: 'percentage', discountValue: value, startsAt, endsAt, isActive: $('promotion-active').checked, updatedAt: Date.now(), createdAt: promotions.find(p => String(p.id) === String(id))?.createdAt || Date.now() };
    if (!promo.name) return showMessage('اكتب اسم العرض أولاً.', true);
    $('save-promotion').disabled = true;
    try {
      const result = await ipcRenderer.invoke('db-save-promotion', promo);
      if (!result || !result.success) return showMessage('لم يتم حفظ العرض: ' + (result?.error || 'خطأ غير معروف'), true);
      await loadData(); resetForm(); showMessage('تم حفظ العرض وربطه بقاعدة البيانات بنجاح.', false);
    } catch (error) { showMessage('تعذر حفظ العرض: ' + error.message, true); }
    finally { $('save-promotion').disabled = false; }
  });

  function showMessage(message, isError) { $('form-message').textContent = message; $('form-message').className = 'form-message ' + (isError ? 'error' : 'success'); }
  $('promotions-list').addEventListener('click', async e => {
    const btn = e.target.closest('button[data-action]'); if (!btn) return;
    const id = btn.dataset.id, action = btn.dataset.action;
    if (action === 'edit') return editPromotion(id);
    if (action === 'delete') {
      const ok = (window.ModernDialog && typeof window.ModernDialog.confirm === 'function')
        ? await window.ModernDialog.confirm('هل تريد حذف هذا العرض نهائياً؟')
        : confirm('هل تريد حذف هذا العرض نهائياً؟');
      if (!ok) return;
    }
    const promo = promotions.find(p => String(p.id) === String(id)); if (!promo) return;
    if (action === 'toggle') {
      const result = await ipcRenderer.invoke('db-save-promotion', { ...promo, isActive: !promo.isActive, updatedAt: Date.now() });
      if (!result?.success) return alert('تعذر تغيير حالة العرض.');
    } else if (action === 'delete') {
      const result = await ipcRenderer.invoke('db-delete-promotion', id);
      if (!result?.success) return alert('تعذر حذف العرض.');
    }
    await loadData();
  });

  updateScopeFields(); await loadData();
  if (typeof window.registerPosDatabaseRefresh === 'function') {
    window.registerPosDatabaseRefresh(() => loadData());
  } else {
    ipcRenderer.on('db-file-updated', () => loadData());
  }
});
