/**
 * Modern 2027 Glassmorphic Custom Select Component (Reusable)
 * Usage: Add `data-modern-select` to any <select> element, or call `window.initModernSelects()`.
 */
(function () {
    function buildModernSelect(nativeSelect) {
        if (!nativeSelect || nativeSelect.dataset.modernSelectInitialized === '1') return;
        nativeSelect.dataset.modernSelectInitialized = '1';
        nativeSelect.style.display = 'none';
        nativeSelect.setAttribute('aria-hidden', 'true');

        var wrap = document.createElement('div');
        wrap.className = 'modern-select-wrap';

        var trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'modern-select-trigger';
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');

        var label = document.createElement('span');
        label.className = 'modern-select-label';

        var arrow = document.createElement('i');
        arrow.className = 'ph ph-caret-down modern-select-arrow';

        trigger.appendChild(label);
        trigger.appendChild(arrow);

        var menu = document.createElement('div');
        menu.className = 'modern-select-menu';
        menu.setAttribute('role', 'listbox');

        function renderOptions() {
            menu.innerHTML = '';
            var selectedOpt = nativeSelect.options[nativeSelect.selectedIndex];
            label.textContent = selectedOpt ? selectedOpt.textContent.trim() : '';

            Array.from(nativeSelect.options).forEach(function (opt) {
                var btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'modern-select-option' + (opt.selected ? ' active' : '');
                btn.setAttribute('data-value', opt.value);
                btn.setAttribute('role', 'option');
                btn.setAttribute('aria-selected', opt.selected ? 'true' : 'false');

                var span = document.createElement('span');
                span.textContent = opt.textContent.trim();
                btn.appendChild(span);

                btn.addEventListener('click', function (e) {
                    e.stopPropagation();
                    if (nativeSelect.value !== opt.value) {
                        nativeSelect.value = opt.value;
                        nativeSelect.dispatchEvent(new Event('change', { bubbles: true }));
                    }
                    renderOptions();
                    closeMenu();
                });

                menu.appendChild(btn);
            });
        }

        function closeMenu() {
            wrap.classList.remove('open');
            trigger.setAttribute('aria-expanded', 'false');
        }

        trigger.addEventListener('click', function (e) {
            e.stopPropagation();
            document.querySelectorAll('.modern-select-wrap.open').forEach(function (other) {
                if (other !== wrap) {
                    other.classList.remove('open');
                    var t = other.querySelector('.modern-select-trigger');
                    if (t) t.setAttribute('aria-expanded', 'false');
                }
            });
            var isOpen = wrap.classList.toggle('open');
            trigger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        });

        nativeSelect.addEventListener('change', renderOptions);

        wrap.appendChild(trigger);
        wrap.appendChild(menu);
        nativeSelect.parentNode.insertBefore(wrap, nativeSelect.nextSibling);
        renderOptions();

        // Expose refresh helper in case options are populated dynamically via JS
        nativeSelect.refreshModernSelect = renderOptions;
    }

    function initModernSelects(root) {
        var scope = root || document;
        scope.querySelectorAll('select[data-modern-select]').forEach(buildModernSelect);
    }

    document.addEventListener('click', function (e) {
        document.querySelectorAll('.modern-select-wrap.open').forEach(function (wrap) {
            if (!wrap.contains(e.target)) {
                wrap.classList.remove('open');
                var t = wrap.querySelector('.modern-select-trigger');
                if (t) t.setAttribute('aria-expanded', 'false');
            }
        });
    });

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modern-select-wrap.open').forEach(function (wrap) {
                wrap.classList.remove('open');
                var t = wrap.querySelector('.modern-select-trigger');
                if (t) t.setAttribute('aria-expanded', 'false');
            });
        }
    });

    document.addEventListener('DOMContentLoaded', function () {
        initModernSelects(document);
    });

    window.initModernSelects = initModernSelects;
    window.buildModernSelect = buildModernSelect;
})();
