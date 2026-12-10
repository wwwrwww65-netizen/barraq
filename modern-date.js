/**
 * Modern 2027 Glassmorphic Custom Date & 12-Hour (AM/PM) DateTime Picker (Reusable)
 * Usage: Add `data-modern-date` to any <input type="date"> or <input type="datetime-local">,
 *        or call `window.initModernDates()`.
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

    function to12Hour(h24) {
        var period = h24 >= 12 ? 'PM' : 'AM';
        var h12 = h24 % 12;
        if (h12 === 0) h12 = 12;
        return { h12: h12, period: period };
    }

    function to24Hour(h12, period) {
        if (period === 'AM') return h12 === 12 ? 0 : h12;
        return h12 === 12 ? 12 : h12 + 12;
    }

    function parseValue(str, isDateTime) {
        if (!str || typeof str !== 'string') return null;
        var clean = str.trim();
        var m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(clean);
        if (!m) return null;
        return {
            year: Number(m[1]),
            month: Number(m[2]) - 1,
            day: Number(m[3]),
            hour24: m[4] != null ? Number(m[4]) : 0,
            minute: m[5] != null ? Number(m[5]) : 0,
            isoDate: m[1] + '-' + m[2] + '-' + m[3],
            isDateTime: isDateTime
        };
    }

    function formatArabicDisplay(str, isDateTime) {
        var p = parseValue(str, isDateTime);
        if (!p) return isDateTime ? 'اختر التاريخ والوقت' : 'اختر التاريخ';
        var base = p.day + ' ' + MONTHS_AR[p.month] + ' ' + p.year;
        if (isDateTime) {
            var t12 = to12Hour(p.hour24);
            return base + ' • ' + pad(t12.h12) + ':' + pad(p.minute) + ' ' + t12.period;
        }
        return base;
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
        var isDateTime = nativeInput.type === 'datetime-local';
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

        var popover = document.createElement('div');
        popover.className = 'modern-date-popover';
        document.body.appendChild(popover);

        var viewYear = new Date().getFullYear();
        var viewMonth = new Date().getMonth();
        var draftDateIso = '';
        var draftHour12 = 12;
        var draftMinute = 0;
        var draftPeriod = 'PM';

        function syncLabel() {
            label.textContent = formatArabicDisplay(nativeInput.value, isDateTime);
        }

        function currentDateTimeIso() {
            if (!draftDateIso) return '';
            var h24 = to24Hour(draftHour12, draftPeriod);
            return draftDateIso + 'T' + pad(h24) + ':' + pad(draftMinute);
        }

        function emitValue(val, shouldClose) {
            nativeInput.value = val;
            nativeInput.dispatchEvent(new Event('input', { bubbles: true }));
            nativeInput.dispatchEvent(new Event('change', { bubbles: true }));
            syncLabel();
            if (shouldClose) closeAllPopovers();
        }

        function renderCalendar() {
            var today = new Date();
            var todayIso = toIsoDate(today.getFullYear(), today.getMonth(), today.getDate());
            var selectedIso = draftDateIso || (parseValue(nativeInput.value, isDateTime) || {}).isoDate || '';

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
            html += '</div>';

            if (isDateTime) {
                html += '' +
                    '<div class="modern-date-time-row">' +
                        '<div class="modern-date-time-top">' +
                            '<span class="modern-date-time-label"><i class="ph-fill ph-clock" style="color:#60a5fa;"></i> الوقت</span>' +
                            '<div class="modern-date-ampm-toggle">' +
                                '<button type="button" class="modern-date-ampm-btn' + (draftPeriod === 'AM' ? ' active' : '') + '" data-ampm="AM">AM</button>' +
                                '<button type="button" class="modern-date-ampm-btn' + (draftPeriod === 'PM' ? ' active' : '') + '" data-ampm="PM">PM</button>' +
                            '</div>' +
                        '</div>' +
                        '<div class="modern-date-steppers">' +
                            '<div class="modern-time-box">' +
                                '<button type="button" class="modern-time-step-btn" data-step="hour-dec" aria-label="تقليل الساعة"><i class="ph ph-minus"></i></button>' +
                                '<span class="modern-time-val" data-time-display="hour">' + pad(draftHour12) + '</span>' +
                                '<button type="button" class="modern-time-step-btn" data-step="hour-inc" aria-label="زيادة الساعة"><i class="ph ph-plus"></i></button>' +
                            '</div>' +
                            '<span class="modern-date-time-sep">:</span>' +
                            '<div class="modern-time-box">' +
                                '<button type="button" class="modern-time-step-btn" data-step="min-dec" aria-label="تقليل الدقيقة"><i class="ph ph-minus"></i></button>' +
                                '<span class="modern-time-val" data-time-display="min">' + pad(draftMinute) + '</span>' +
                                '<button type="button" class="modern-time-step-btn" data-step="min-inc" aria-label="زيادة الدقيقة"><i class="ph ph-plus"></i></button>' +
                            '</div>' +
                        '</div>' +
                        '<div class="modern-time-presets">' +
                            [0, 15, 30, 45].map(function (m) {
                                return '<button type="button" class="modern-time-preset-btn' + (draftMinute === m ? ' active' : '') + '" data-min-preset="' + m + '">:' + pad(m) + '</button>';
                            }).join('') +
                        '</div>' +
                    '</div>';
            }

            html += '<div class="modern-date-footer">' +
                '<div style="display:flex; gap:6px;">' +
                    '<button type="button" class="modern-date-today-btn" data-today="1">' + (isDateTime ? 'الآن' : 'اليوم') + '</button>' +
                    (isDateTime ? '<button type="button" class="modern-date-clear-btn" data-clear="1">مسح</button>' : '') +
                '</div>' +
                (isDateTime
                    ? '<button type="button" class="modern-date-apply-btn" data-apply="1">تأكيد</button>'
                    : '<span style="font-size:0.75rem; color:var(--text-muted, #94a3b8);" dir="ltr">' + (selectedIso || '') + '</span>') +
            '</div>';

            popover.innerHTML = html;

            popover.querySelector('[data-nav="prev"]').addEventListener('click', function (e) {
                e.stopPropagation();
                viewMonth--;
                if (viewMonth < 0) { viewMonth = 11; viewYear--; }
                renderCalendar();
                if (popover.classList.contains('open')) positionPopover();
            });
            popover.querySelector('[data-nav="next"]').addEventListener('click', function (e) {
                e.stopPropagation();
                viewMonth++;
                if (viewMonth > 11) { viewMonth = 0; viewYear++; }
                renderCalendar();
                if (popover.classList.contains('open')) positionPopover();
            });
            popover.querySelector('[data-today="1"]').addEventListener('click', function (e) {
                e.stopPropagation();
                var now = new Date();
                var isoToday = toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
                if (isDateTime) {
                    draftDateIso = isoToday;
                    var t12 = to12Hour(now.getHours());
                    draftHour12 = t12.h12;
                    draftPeriod = t12.period;
                    draftMinute = now.getMinutes();
                    emitValue(currentDateTimeIso(), true);
                } else {
                    emitValue(isoToday, true);
                }
            });

            var clearBtn = popover.querySelector('[data-clear="1"]');
            if (clearBtn) {
                clearBtn.addEventListener('click', function (e) {
                    e.stopPropagation();
                    draftDateIso = '';
                    emitValue('', true);
                });
            }

            var applyBtn = popover.querySelector('[data-apply="1"]');
            if (applyBtn) {
                applyBtn.addEventListener('click', function (e) {
                    e.stopPropagation();
                    if (!draftDateIso) {
                        var now = new Date();
                        draftDateIso = toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
                    }
                    emitValue(currentDateTimeIso(), true);
                });
            }

            // AM / PM toggle buttons
            popover.querySelectorAll('[data-ampm]').forEach(function (btn) {
                btn.addEventListener('click', function (e) {
                    e.stopPropagation();
                    draftPeriod = btn.getAttribute('data-ampm');
                    if (draftDateIso) emitValue(currentDateTimeIso(), false);
                    renderCalendar();
                });
            });

            // Hour & Minute tactile steppers (supports both single tap & press-and-hold auto-repeat!)
            function syncTimeDisplayInPlace() {
                var hDisp = popover.querySelector('[data-time-display="hour"]');
                var mDisp = popover.querySelector('[data-time-display="min"]');
                if (hDisp) hDisp.textContent = pad(draftHour12);
                if (mDisp) mDisp.textContent = pad(draftMinute);
                popover.querySelectorAll('[data-min-preset]').forEach(function (pBtn) {
                    pBtn.classList.toggle('active', Number(pBtn.getAttribute('data-min-preset')) === draftMinute);
                });
                if (draftDateIso) emitValue(currentDateTimeIso(), false);
            }

            function applyStepAction(action) {
                if (action === 'hour-inc') draftHour12 = draftHour12 >= 12 ? 1 : draftHour12 + 1;
                else if (action === 'hour-dec') draftHour12 = draftHour12 <= 1 ? 12 : draftHour12 - 1;
                else if (action === 'min-inc') draftMinute = draftMinute >= 59 ? 0 : draftMinute + 1;
                else if (action === 'min-dec') draftMinute = draftMinute <= 0 ? 59 : draftMinute - 1;
                syncTimeDisplayInPlace();
            }

            popover.querySelectorAll('[data-step]').forEach(function (btn) {
                var holdTimeout = null;
                var holdInterval = null;
                var action = btn.getAttribute('data-step');

                function stopHold() {
                    if (holdTimeout) { clearTimeout(holdTimeout); holdTimeout = null; }
                    if (holdInterval) { clearInterval(holdInterval); holdInterval = null; }
                }

                btn.addEventListener('pointerdown', function (e) {
                    if (e.button && e.button !== 0) return;
                    e.stopPropagation();
                    e.preventDefault();
                    stopHold();
                    applyStepAction(action);
                    holdTimeout = setTimeout(function () {
                        holdInterval = setInterval(function () {
                            applyStepAction(action);
                        }, 75);
                    }, 340);
                });

                btn.addEventListener('pointerup', stopHold);
                btn.addEventListener('pointerleave', stopHold);
                btn.addEventListener('pointercancel', stopHold);
                btn.addEventListener('click', function (e) { e.stopPropagation(); });
            });

            // Quick Minute Presets (:00 / :15 / :30 / :45)
            popover.querySelectorAll('[data-min-preset]').forEach(function (btn) {
                btn.addEventListener('click', function (e) {
                    e.stopPropagation();
                    draftMinute = Number(btn.getAttribute('data-min-preset')) || 0;
                    if (draftDateIso) emitValue(currentDateTimeIso(), false);
                    renderCalendar();
                });
            });

            // Calendar Days
            popover.querySelectorAll('.modern-date-day[data-iso]').forEach(function (btn) {
                btn.addEventListener('click', function (e) {
                    e.stopPropagation();
                    var pickedIso = btn.getAttribute('data-iso');
                    if (isDateTime) {
                        draftDateIso = pickedIso;
                        emitValue(currentDateTimeIso(), false);
                        renderCalendar();
                    } else {
                        emitValue(pickedIso, true);
                    }
                });
            });
        }

        function positionPopover() {
            var rect = trigger.getBoundingClientRect();
            var popW = Math.min(popover.offsetWidth || 296, window.innerWidth - 20);
            var popH = Math.min(popover.offsetHeight || (isDateTime ? 445 : 330), window.innerHeight - 20);
            var left = rect.left + (rect.width - popW) / 2;
            if (left < 10) left = 10;
            if (left + popW > window.innerWidth - 10) left = Math.max(10, window.innerWidth - popW - 10);

            var top = rect.bottom + 8;
            if (top + popH > window.innerHeight - 10) {
                var aboveTop = rect.top - popH - 8;
                if (aboveTop >= 10) {
                    top = aboveTop;
                } else {
                    top = Math.max(10, window.innerHeight - popH - 10);
                }
            }
            popover.style.left = left + 'px';
            popover.style.top = top + 'px';
        }

        trigger.addEventListener('click', function (e) {
            e.stopPropagation();
            var wasOpen = popover.classList.contains('open');
            closeAllPopovers();
            if (!wasOpen) {
                var parsed = parseValue(nativeInput.value, isDateTime);
                var now = new Date();
                viewYear = parsed ? parsed.year : now.getFullYear();
                viewMonth = parsed ? parsed.month : now.getMonth();
                draftDateIso = parsed ? parsed.isoDate : '';
                var t12 = to12Hour(parsed ? parsed.hour24 : now.getHours());
                draftHour12 = t12.h12;
                draftPeriod = t12.period;
                draftMinute = parsed ? parsed.minute : now.getMinutes();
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
        scope.querySelectorAll('input[type="date"][data-modern-date], input[type="datetime-local"][data-modern-date]').forEach(buildModernDate);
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
