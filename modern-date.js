/**
 * Modern 2027 Glassmorphic Custom Date Picker (Reusable)
 * Usage: Add `data-modern-date` to any <input type="date">, or call `window.initModernDates()`.
 */
(function () {
    var MONTHS_AR = [
        'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
        'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
    ];
    var WEEKDAYS_AR = ['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];

    function pad(n) {
        return n < 10 ? '0' + n : String(n);
    }

    function toIsoDate(y, m, d) {
        return y + '-' + pad(m + 1) + '-' + pad(d);
    }

    function parseIsoDate(str) {
        if (!str || typeof str !== 'string') return null;
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str.trim());
        if (!m) return null;
        return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    }

    function formatArabicDisplay(str) {
        var dt = parseIsoDate(str);
        if (!dt) return 'اختر التاريخ';
        return dt.getDate() + ' ' + MONTHS_AR[dt.getMonth()] + ' ' + dt.getFullYear();
    }

    var activePopover = null;
    var activeTrigger = null;

    function closeAllPopovers() {
        if (activePopover) {
            activePopover.classList.remove('open');
            activePopover = null;
        }
        if (activeTrigger) {
            activeTrigger.classList.remove('open');
            activeTrigger = null;
        }
    }

    function buildModernDate(nativeInput) {
        if (!nativeInput || nativeInput.dataset.modernDateInitialized === '1') return;
        nativeInput.dataset.modernDateInitialized = '1';
        nativeInput.style.display = 'none';
        nativeInput.setAttribute('aria-hidden', 'true');

        var wrap = document.createElement('div');
        wrap.className = 'modern-date-wrap';

        var trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'modern-date-trigger';

        var textWrap = document.createElement('span');
        textWrap.className = 'modern-date-trigger-text';

        var calIcon = document.createElement('i');
        calIcon.className = 'ph-fill ph-calendar-blank modern-date-trigger-icon';

        var label = document.createElement('span');
        label.className = 'modern-date-label';

        textWrap.appendChild(calIcon);
        textWrap.appendChild(label);

        var arrow = document.createElement('i');
        arrow.className = 'ph ph-caret-down modern-date-trigger-arrow';

        trigger.appendChild(textWrap);
        trigger.appendChild(arrow);
        wrap.appendChild(trigger);

        nativeInput.parentNode.insertBefore(wrap, nativeInput.nextSibling);

        // Popover attached to body so it never clips inside modals
        var popover = document.createElement('div');
        popover.className = 'modern-date-popover';
        document.body.appendChild(popover);

        var viewYear = new Date().getFullYear();
        var viewMonth = new Date().getMonth();

        function syncLabel() {
            label.textContent = formatArabicDisplay(nativeInput.value);
        }

        function renderCalendar() {
            var selectedIso = nativeInput.value || '';
            var today = new Date();
            var todayIso = toIsoDate(today.getFullYear(), today.getMonth(), today.getDate());

            var firstDay = new Date(viewYear, viewMonth, 1).getDay();
            var daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

            var html = '' +
                '<div class="modern-date-header">' +
                    '<button type="button" class="modern-date-nav-btn" data-nav="prev" aria-label="الشهر السابق"><i class="ph ph-caret-right"></i></button>' +
                    '<span class="modern-date-month-label">' + MONTHS_AR[viewMonth] + ' ' + viewYear + '</span>' +
                    '<button type="button" class="modern-date-nav-btn" data-nav="next" aria-label="الشهر التالي"><i class="ph ph-caret-left"></i></button>' +
                '</div>' +
                '<div class="modern-date-weekdays">' +
                    WEEKDAYS_AR.map(function (w) { return '<span>' + w + '</span>'; }).join('') +
                '</div>' +
                '<div class="modern-date-days">';

            for (var i = 0; i < firstDay; i++) {
                html += '<button type="button" class="modern-date-day empty" tabindex="-1"></button>';
            }
            for (var d = 1; d <= daysInMonth; d++) {
                var iso = toIsoDate(viewYear, viewMonth, d);
                var cls = 'modern-date-day';
                if (iso === todayIso) cls += ' today';
                if (iso === selectedIso) cls += ' selected';
                html += '<button type="button" class="' + cls + '" data-iso="' + iso + '">' + d + '</button>';
            }

            html += '</div>' +
                '<div class="modern-date-footer">' +
                    '<button type="button" class="modern-date-today-btn" data-today="1">اليوم</button>' +
                    '<span style="font-size:0.75rem; color:var(--text-muted, #94a3b8);" dir="ltr">' + (selectedIso || '') + '</span>' +
                '</div>';

            popover.innerHTML = html;

            popover.querySelector('[data-nav="prev"]').addEventListener('click', function (e) {
                e.stopPropagation();
                viewMonth--;
                if (viewMonth < 0) { viewMonth = 11; viewYear--; }
                renderCalendar();
            });
            popover.querySelector('[data-nav="next"]').addEventListener('click', function (e) {
                e.stopPropagation();
                viewMonth++;
                if (viewMonth > 11) { viewMonth = 0; viewYear++; }
                renderCalendar();
            });
            popover.querySelector('[data-today="1"]').addEventListener('click', function (e) {
                e.stopPropagation();
                var now = new Date();
                setValue(toIsoDate(now.getFullYear(), now.getMonth(), now.getDate()));
            });
            popover.querySelectorAll('.modern-date-day[data-iso]').forEach(function (btn) {
                btn.addEventListener('click', function (e) {
                    e.stopPropagation();
                    setValue(btn.getAttribute('data-iso'));
                });
            });
        }

        function setValue(iso) {
            nativeInput.value = iso;
            nativeInput.dispatchEvent(new Event('input', { bubbles: true }));
            nativeInput.dispatchEvent(new Event('change', { bubbles: true }));
            syncLabel();
            closeAllPopovers();
        }

        function positionPopover() {
            var rect = trigger.getBoundingClientRect();
            var popW = 296;
            var popH = 330;
            var left = rect.left + (rect.width - popW) / 2;
            if (left < 12) left = 12;
            if (left + popW > window.innerWidth - 12) left = window.innerWidth - popW - 12;

            var top = rect.bottom + 8;
            if (top + popH > window.innerHeight - 12) {
                top = Math.max(12, rect.top - popH - 8);
            }
            popover.style.left = left + 'px';
            popover.style.top = top + 'px';
        }

        trigger.addEventListener('click', function (e) {
            e.stopPropagation();
            var wasOpen = popover.classList.contains('open');
            closeAllPopovers();
            if (!wasOpen) {
                var parsed = parseIsoDate(nativeInput.value) || new Date();
                viewYear = parsed.getFullYear();
                viewMonth = parsed.getMonth();
                renderCalendar();
                positionPopover();
                popover.classList.add('open');
                trigger.classList.add('open');
                activePopover = popover;
                activeTrigger = trigger;
            }
        });

        nativeInput.addEventListener('change', syncLabel);
        nativeInput.refreshModernDate = syncLabel;
        syncLabel();
    }

    function initModernDates(root) {
        var scope = root || document;
        scope.querySelectorAll('input[type="date"][data-modern-date]').forEach(buildModernDate);
    }

    document.addEventListener('click', function (e) {
        if (activePopover && !activePopover.contains(e.target) && activeTrigger && !activeTrigger.contains(e.target)) {
            closeAllPopovers();
        }
    });

    document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') closeAllPopovers();
    });

    window.addEventListener('resize', closeAllPopovers);

    document.addEventListener('DOMContentLoaded', function () {
        initModernDates(document);
    });

    window.initModernDates = initModernDates;
    window.buildModernDate = buildModernDate;
})();
