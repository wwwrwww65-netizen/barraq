const { ipcRenderer } = require('electron');

async function saveDB(db) {
    await window.dbWrite(db);
    try { ipcRenderer.send('notify-db-changed'); } catch(e) {}
}

document.addEventListener('DOMContentLoaded', async () => {

    const xf = (n) => (window.MisterCasherCurrency ? MisterCasherCurrency.format(n) : Number(n).toFixed(2) + ' ر.س');

    const pTbody = document.getElementById('products-table-body');
    const cTbody = document.getElementById('categories-table-body');
    if (pTbody) {
        pTbody.innerHTML = Array(6).fill(`
            <tr class="skeleton-row">
                <td><div class="skeleton-img" style="width:50px; height:50px; border-radius:6px;"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line short"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line short"></div></td>
                <td><div class="skeleton-line short"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line short"></div></td>
            </tr>
        `).join('');
    }
    if (cTbody) {
        cTbody.innerHTML = Array(6).fill(`
            <tr class="skeleton-row">
                <td><div class="skeleton-img" style="width:40px; height:40px; border-radius:8px;"></div></td>
                <td><div class="skeleton-line medium"></div></td>
                <td><div class="skeleton-line short"></div></td>
                <td><div class="skeleton-line short"></div></td>
                <td><div class="skeleton-line medium"></div></td>
            </tr>
        `).join('');
    }

    let db = await window.dbReadSlice(['categories', 'products']);
    if(!db.categories) db.categories = [];
    if(!db.products) db.products = [];

    let categories = db.categories;
    let products = db.products;

    // We no longer inject dummy fallback data so users can have a completely empty menu.

    // Also sync to localStorage for pos.js (which reads menu from localStorage)
    localStorage.setItem('pos_categories', JSON.stringify(categories));
    localStorage.setItem('pos_products', JSON.stringify(products));

    // --- Tab Switching ---
    const tabBtns = document.querySelectorAll('.menu-tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => b.classList.remove('active'));
            tabContents.forEach(c => c.style.display='none');
            btn.classList.add('active');
            document.getElementById('tab-' + btn.dataset.tab).style.display = 'block';
        });
    });

    // ── Infinite Scroll State for Products ─────────────────────
    const PROD_INIT = 50;
    const PROD_MORE = 20;
    let _prodFiltered = [];
    let _prodRendered = 0;
    let _prodLoading  = false;

    // --- Render Products Table ---
    const pTableBody = document.getElementById('products-table-body');
    const searchProdInput = document.getElementById('search-products-input');

    function renderProducts(query = '') {
        if(!pTableBody) return;
        pTableBody.innerHTML = '';
        _prodRendered = 0;

        _prodFiltered = products.filter(p => p.nameAr.toLowerCase().includes(query.toLowerCase()));
        
        if(_prodFiltered.length === 0) {
            pTableBody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 20px;">لا توجد أصناف مطابقة.</td></tr>`;
            return;
        }
        
        _appendMenuProducts(PROD_INIT);
    }

    function _appendMenuProducts(count) {
        if(!pTableBody) return;
        const fragment = document.createDocumentFragment();
        const end = Math.min(_prodRendered + count, _prodFiltered.length);

        for (let i = _prodRendered; i < end; i++) {
            const p = _prodFiltered[i];
            const cat = categories.find(c => c.id === p.categoryId);
            const catName = cat ? cat.nameAr : 'غير مصنف';
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><img src="${p.image||'placeholder.svg'}" style="width:50px; height:50px; border-radius:6px; object-fit:cover;"></td>
                <td style="font-weight:700;">${p.nameAr}</td>
                <td><span style="font-family:monospace; font-size:12px; color:var(--accent-blue); background:rgba(59,130,246,0.1); padding:2px 6px; border-radius:4px;">${p.sku||'-'}</span></td>
                <td><i class="ph ${cat ? cat.icon : 'ph-folder'}"></i> ${catName}</td>
                <td style="color:var(--accent-green); font-weight:800;">${xf(p.price)}</td>
                <td style="color:var(--accent-orange); font-weight:700;">${(p.cost||0) > 0 ? xf(p.cost) : '-'}</td>
                <td>
                    ${p.isActive ? '<span class="status-badge available" style="position:static; display:inline-flex;">متاح <i class="ph-fill ph-check-circle"></i></span>' : '<span class="status-badge hidden-badge" style="position:static; display:inline-flex;">مخفي <i class="ph-fill ph-eye-slash"></i></span>'}
                </td>
                <td style="text-align:center;">
                    <button class="action-btn edit-prod-btn" style="color:var(--accent-blue);" data-id="${p.id}"><i class="ph ph-pencil-simple"></i> تعديل</button>
                    ${!p.isActive
                        ? `<button class="action-btn toggle-prod-btn" style="color:var(--accent-green);" data-id="${p.id}" title="تفعيل"><i class="ph ph-eye"></i></button>`
                        : `<button class="action-btn toggle-prod-btn" style="color:var(--text-muted);" data-id="${p.id}" title="إخفاء"><i class="ph ph-eye-slash"></i></button>`}
                    <button class="action-btn del-prod-btn" style="color:var(--accent-red);" data-id="${p.id}" title="حذف"><i class="ph ph-trash"></i></button>
                </td>
            `;
            fragment.appendChild(tr);
        }

        pTableBody.appendChild(fragment);
        _prodRendered = end;
        _bindProdActions(pTableBody);
    }

    function _bindProdActions(container) {
        container.querySelectorAll('.edit-prod-btn:not([data-bound])').forEach(btn => {
            btn.dataset.bound = '1';
            btn.addEventListener('click', (e) => openEditProduct(e.target.closest('button').dataset.id));
        });
        container.querySelectorAll('.toggle-prod-btn:not([data-bound])').forEach(btn => {
            btn.dataset.bound = '1';
            btn.addEventListener('click', (e) => toggleProductStatus(e.target.closest('button').dataset.id));
        });
        container.querySelectorAll('.del-prod-btn:not([data-bound])').forEach(btn => {
            btn.dataset.bound = '1';
            btn.addEventListener('click', (e) => deleteProduct(e.target.closest('button').dataset.id));
        });
    }

    // Intersection Observer للمنتجات
    const _menuSentinel = document.createElement('tr');
    _menuSentinel.innerHTML = '<td colspan="8"></td>';
    const _menuObserver = new IntersectionObserver((entries) => {
        if (!entries[0].isIntersecting || _prodLoading || _prodRendered >= _prodFiltered.length) return;
        _prodLoading = true;
        requestAnimationFrame(() => {
            _appendMenuProducts(PROD_MORE);
            _prodLoading = false;
        });
    }, { threshold: 0.1 });

    const _origRenderProducts = renderProducts;
    renderProducts = function(query = '') {
        _menuObserver.unobserve(_menuSentinel);
        _origRenderProducts(query);
        if (_prodFiltered.length > PROD_INIT) {
            pTableBody.appendChild(_menuSentinel);
            _menuObserver.observe(_menuSentinel);
        }
    };

    let _menuProdSearchTimer;
    if(searchProdInput) {
        searchProdInput.addEventListener('input', (e) => {
            clearTimeout(_menuProdSearchTimer);
            _menuProdSearchTimer = setTimeout(() => renderProducts(e.target.value.trim()), 300);
        });
    }

    // --- Render Categories Table ---
    const cTableBody = document.getElementById('categories-table-body');
    const searchCatInput = document.getElementById('search-categories-input');

    function renderCategories(query = '') {
        if(!cTableBody) return;
        cTableBody.innerHTML = '';
        let sortedCats = [...categories].sort((a,b) => (a.order||0) - (b.order||0));
        const filtered = sortedCats.filter(c => c.nameAr.toLowerCase().includes(query.toLowerCase()));
        if(filtered.length === 0) {
            cTableBody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding: 20px;">لا توجد أقسام مطابقة.</td></tr>`;
            return;
        }
        
        const fragment = document.createDocumentFragment();
        filtered.forEach(c => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><div style="width:40px; height:40px; border-radius:8px; background:rgba(255,255,255,0.1); display:flex; align-items:center; justify-content:center; font-size:24px; color:var(--accent-${c.color||'blue'});"><i class="ph ${c.icon}"></i></div></td>
                <td style="font-weight:700; font-size:16px;">${c.nameAr}</td>
                <td><span style="display:inline-block; padding:4px 10px; border-radius:12px; background:rgba(255,255,255,0.1); color:var(--accent-${c.color});">${c.color}</span></td>
                <td>${c.order || '-'}</td>
                <td style="text-align:center;">
                    <button class="action-btn edit-cat-btn" style="color:var(--accent-green);" data-id="${c.id}"><i class="ph ph-pencil-simple"></i> تعديل</button>
                    <button class="action-btn del-cat-btn" style="color:var(--accent-red);" data-id="${c.id}"><i class="ph ph-trash"></i> حذف</button>
                </td>
            `;
            fragment.appendChild(tr);
        });
        
        cTableBody.appendChild(fragment);

        cTableBody.querySelectorAll('.edit-cat-btn').forEach(btn => {
            btn.addEventListener('click', (e) => openEditCategory(e.target.closest('button').dataset.id));
        });
        cTableBody.querySelectorAll('.del-cat-btn').forEach(btn => {
            btn.addEventListener('click', (e) => deleteCategory(e.target.closest('button').dataset.id));
        });
    }

    let _menuCatSearchTimer;
    if(searchCatInput) {
        searchCatInput.addEventListener('input', (e) => {
            clearTimeout(_menuCatSearchTimer);
            _menuCatSearchTimer = setTimeout(() => renderCategories(e.target.value.trim()), 300);
        });
    }

    // --- Product Edit ---
    function openEditProduct(id) {
        window.location.href = `add-item.html?edit=${id}`;
    }

    async function toggleProductStatus(id) {
        const prod = products.find(p => p.id === id);
        if(prod) {
            prod.isActive = !prod.isActive;
            db.products = products;
            try {
                const { ipcRenderer } = require('electron');
                await ipcRenderer.invoke('db-save-product', prod);
            } catch (_) {
                await saveDB(db);
            }
            Object.getPrototypeOf(localStorage).setItem.call(localStorage, 'pos_products', JSON.stringify(products));
            renderProducts(searchProdInput?.value || '');
            showNotice(prod.isActive ? 'تم تفعيل الصنف ✅' : 'تم إخفاء الصنف');
        }
    }

    async function deleteProduct(id) {
        if(confirm('هل أنت متأكد من الحذف النهائي لهذا الصنف؟')) {
            products = products.filter(p => p.id !== id);
            db.products = products;
            await saveDB(db);
            localStorage.setItem('pos_products', JSON.stringify(products));
            renderProducts(searchProdInput?.value || '');
            showNotice('تم حذف الصنف بنجاح');
        }
    }

    // --- Category Edit ---
    function openEditCategory(id) {
        window.location.href = `add-category.html?edit=${id}`;
    }

    async function deleteCategory(id) {
        const inUse = products.some(p => p.categoryId === id);
        if(inUse) { 
            alert('لا يمكن حذف القسم! يوجد أصناف مسجلة بداخله. الرجاء مسح هذه الأصناف أولاً لتتمكن من حذفه.'); 
            return; 
        }
        if(confirm('هل أنت متأكد من حذف هذا القسم نهائياً؟')) {
            categories = categories.filter(c => c.id !== id);
            db.categories = categories;
            await saveDB(db);
            localStorage.setItem('pos_categories', JSON.stringify(categories));
            renderCategories(searchCatInput?.value || '');
            showNotice('تم الحذف بنجاح');
        }
    }

    // --- Toast Notification ---
    function showNotice(msg) {
        const notif = document.createElement('div');
        Object.assign(notif.style, {
            position:'fixed', bottom:'20px', right:'20px',
            background:'var(--accent-green)', color:'white',
            padding:'12px 24px', borderRadius:'8px',
            boxShadow:'0 5px 15px rgba(0,0,0,0.3)',
            zIndex:'9999', fontWeight:'bold', transition:'opacity 0.5s'
        });
        notif.innerHTML = `<i class="ph ph-check-circle"></i> ${msg}`;
        document.body.appendChild(notif);
        setTimeout(() => { notif.style.opacity = '0'; setTimeout(()=>notif.remove(), 500); }, 3000);
    }

    async function reloadMenuFromDb() {
        db = await window.dbReadSlice(['categories', 'products']);
        if (!db.categories) db.categories = [];
        if (!db.products) db.products = [];
        categories = db.categories;
        products = db.products;
        try {
            localStorage.setItem('pos_categories', JSON.stringify(categories));
            localStorage.setItem('pos_products', JSON.stringify(products));
        } catch (e) {}
        renderProducts(searchProdInput?.value || '');
        renderCategories(searchCatInput?.value || '');
    }

    renderProducts();
    renderCategories();

    if (typeof window.registerPosDatabaseRefresh === 'function') {
        window.registerPosDatabaseRefresh(() => reloadMenuFromDb());
    }
});
