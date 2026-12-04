// ==========================================
// Модуль векторной визуализации OptiBox M (SVG)
// ==========================================

function setPreviewMode(mode) {
    previewMode = mode === 'inner' ? 'inner' : 'front';
    const btn = document.getElementById('preview-mode-toggle');
    if (btn) {
        btn.classList.toggle('is-inner', previewMode === 'inner');
        const titleText = (previewMode === 'front') ? 'Вид: Фасад' : 'Вид: Внутренний монтаж';
        btn.title = titleText;
        btn.setAttribute('aria-label', titleText);
    }
}

function togglePreviewMode() {
    setPreviewMode(previewMode === 'front' ? 'inner' : 'front');
    if (typeof render === 'function') render();
    else renderCabinetPreview();
}

// Вспомогательная функция отрисовки ячейки выкатного выключателя OptiMat A
function drawAcbCompartmentSvg(x, y, w, h, showZoning = true) {
    const vW = (w >= 1000) ? 440 : 390;
    const vH = (h === 450) ? 360 : 440;
    const vX = x + (w - vW) / 2;
    const vY = y + (h - vH) / 2 + 10;

    const zoningMetaSvg = showZoning ? `
    <!-- Металлоконструкция отсека зонирования КЭАЗ -->
    <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#e2e8f0" stroke="#334155" stroke-width="2.5"/>
    <text x="${x + 20}" y="${y + 36}" fill="#0f172a" font-size="32" font-family="sans-serif" font-weight="800">Отсек OptiMat A (${h} мм)</text>
    ` : '';

    return `
    ${zoningMetaSvg}

    <!-- Направляющие шасси корзины по бокам -->
    <rect x="${vX - 22}" y="${vY - 10}" width="${vW + 44}" height="${vH + 20}" fill="#94a3b8" stroke="#475569" stroke-width="2" rx="4"/>
    <rect x="${vX - 16}" y="${vY - 4}" width="12" height="${vH + 8}" fill="#cbd5e1"/>
    <rect x="${vX + vW + 4}" y="${vY - 4}" width="12" height="${vH + 8}" fill="#cbd5e1"/>

    <!-- Корпус аппарата (RAL 7035) -->
    <rect x="${vX}" y="${vY}" width="${vW}" height="${vH - 42}" fill="#e5e7eb" stroke="#475569" stroke-width="2" rx="4"/>

    <!-- 1. Левая секция: Блок расцепителя MR -->
    <g transform="translate(${vX + 16}, ${vY + 16})">
    <rect x="0" y="0" width="${vW * 0.34}" height="${(vH - 42) * 0.38}" fill="#475569" stroke="#1e293b" stroke-width="1.5" rx="3"/>
    <text x="10" y="20" fill="#f8fafc" font-size="11" font-family="sans-serif" font-weight="800">MR7 / MR10</text>
    <circle cx="${(vW * 0.34) - 18}" cy="18" r="7" fill="#0f172a" stroke="#94a3b8" stroke-width="1"/>

    <rect x="0" y="${(vH - 42) * 0.41}" width="${vW * 0.34}" height="${(vH - 42) * 0.40}" fill="#334155" stroke="#1e293b" stroke-width="1.5" rx="3"/>
    <circle cx="24" cy="${(vH - 42) * 0.52}" r="11" fill="#1e293b" stroke="#cbd5e1" stroke-width="1.5"/>
    <line x1="24" y1="${(vH - 42) * 0.52 - 8}" x2="24" y2="${(vH - 42) * 0.52}" stroke="#ffffff" stroke-width="2"/>
    <circle cx="${(vW * 0.34) - 24}" cy="${(vH - 42) * 0.52}" r="11" fill="#1e293b" stroke="#cbd5e1" stroke-width="1.5"/>
    <line x1="${(vW * 0.34) - 24}" y1="${(vH - 42) * 0.52 - 8}" x2="${(vW * 0.34) - 24}" y2="${(vH - 42) * 0.52}" stroke="#ffffff" stroke-width="2"/>
    <circle cx="${(vW * 0.17)}" cy="${(vH - 42) * 0.70}" r="11" fill="#1e293b" stroke="#cbd5e1" stroke-width="1.5"/>
    <line x1="${(vW * 0.17)}" y1="${(vH - 42) * 0.70 - 8}" x2="${(vW * 0.17)}" y2="${(vH - 42) * 0.70}" stroke="#ffffff" stroke-width="2"/>

    <rect x="0" y="${(vH - 42) * 0.84}" width="${vW * 0.34}" height="24" fill="#0f172a" stroke="#94a3b8" stroke-width="1.5" rx="3"/>
    <text x="${(vW * 0.17)}" y="${(vH - 42) * 0.84 + 17}" fill="#ffffff" font-size="14" font-family="monospace" font-weight="800" letter-spacing="4" text-anchor="middle">00001</text>
    </g>

    <!-- 2. Центральная секция: Кнопки ВКЛ/ОТКЛ и индикаторы -->
    <g transform="translate(${vX + vW * 0.39}, ${vY + 16})">
    <circle cx="34" cy="46" r="24" fill="#dc2626" stroke="#991b1b" stroke-width="3"/>
    <text x="34" y="56" fill="#ffffff" font-size="28" font-family="sans-serif" font-weight="900" text-anchor="middle">0</text>
    <text x="34" y="86" fill="#475569" font-size="14" font-family="sans-serif" font-weight="800" text-anchor="middle">OFF</text>

    <circle cx="94" cy="46" r="24" fill="#16a34a" stroke="#166534" stroke-width="3"/>
    <text x="94" y="56" fill="#ffffff" font-size="26" font-family="sans-serif" font-weight="900" text-anchor="middle">I</text>
    <text x="94" y="86" fill="#475569" font-size="14" font-family="sans-serif" font-weight="800" text-anchor="middle">ON</text>

    <rect x="12" y="104" width="44" height="24" fill="#16a34a" stroke="#15803d" stroke-width="1.5" rx="3"/>
    <text x="34" y="121" fill="#ffffff" font-size="13" font-family="sans-serif" font-weight="900" text-anchor="middle">OFF</text>

    <rect x="68" y="104" width="56" height="24" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5" rx="3"/>
    <text x="96" y="120" fill="#0f172a" font-size="10" font-family="sans-serif" font-weight="800" text-anchor="middle">CHARGED</text>
    </g>

    <!-- 3. Правая секция: Рукоятка взвода и шильдик КЭАЗ -->
    <g transform="translate(${vX + vW * 0.74}, ${vY + 16})">
    <rect x="0" y="0" width="34" height="${(vH - 42) * 0.88}" fill="#cbd5e1" stroke="#94a3b8" stroke-width="1.5" rx="6"/>
    <rect x="5" y="10" width="24" height="${(vH - 42) * 0.74}" fill="#ffffff" stroke="#94a3b8" stroke-width="1.5" rx="6"/>
    <line x1="17" y1="26" x2="17" y2="${(vH - 42) * 0.68}" stroke="#cbd5e1" stroke-width="4" stroke-linecap="round"/>

    <g transform="translate(42, 0)">
    <rect x="0" y="0" width="56" height="105" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5" rx="3"/>
    <text x="6" y="16" fill="#e11d48" font-size="12" font-family="sans-serif" font-weight="900">КЭАЗ</text>
    <text x="6" y="32" fill="#0f172a" font-size="10" font-family="sans-serif" font-weight="800">OptiMat A</text>
    <text x="6" y="47" fill="#64748b" font-size="9" font-family="sans-serif">In 1600A</text>
    <text x="6" y="60" fill="#64748b" font-size="9" font-family="sans-serif">Ue 690V</text>
    <text x="6" y="73" fill="#64748b" font-size="9" font-family="sans-serif">Icu 85kA</text>
    <rect x="6" y="81" width="20" height="16" fill="#0f172a" rx="2"/>
    <text x="16" y="93" fill="#ffffff" font-size="9" font-family="sans-serif" font-weight="800" text-anchor="middle">EAC</text>
    </g>
    </g>

    <!-- 4. Нижняя панель выкатного шасси -->
    <g transform="translate(${vX}, ${vY + vH - 40})">
    <rect x="0" y="0" width="${vW}" height="38" fill="#d1d5db" stroke="#475569" stroke-width="2" rx="3"/>
    <circle cx="26" cy="19" r="9" fill="#94a3b8" stroke="#475569" stroke-width="2"/>
    <circle cx="${vW * 0.44}" cy="19" r="8" fill="#1e293b"/>
    <text x="${vW * 0.44}" y="10" fill="#334155" font-size="8" font-family="sans-serif" font-weight="800" text-anchor="middle">TEST</text>
    <circle cx="${vW * 0.68}" cy="19" r="10" fill="#0f172a" stroke="#f8fafc" stroke-width="2"/>
    <rect x="${vW * 0.82}" y="10" width="18" height="18" fill="#475569" rx="3"/>
    </g>
    `;
}

function renderCabinetPreview(config, result) {
    const roots = Array.from(document.querySelectorAll('#cabinet-preview-root, #tier-preview-root'));
    if (!roots.length) return;
    const setAll = html => roots.forEach(root => { root.innerHTML = html; });

    if (!config) {
        setAll('');
        return;
    }

    const w = parseInt(config.w) || 800;
    const h = parseInt(config.h) || 2000;
    const d = parseInt(config.d) || 600;
    const plinthH = parseInt(config.plinth) || 0;
    const effectiveWidth = parseInt(result?.meta?.effectiveWidth) || w;
    const cableWidth = parseInt(config.cableWidth) || 0;
    const capacityMax = parseInt(result?.meta?.capacity?.max) || 0;

    const key = `${h}x${w}x${d}`;
    if (!DB || !DB.frames[key]) {
        setAll(`<span style="font-size:0.8rem; color:var(--text-muted);">Эскиз недоступен для данного типоразмера</span>`);
        return;
    }

    const doorType = (config.mode === 'pro') ? (config.doorType || 'solid') : 'solid';
    const isExternal = doorType === 'front_panels' || doorType === 'sectional';
    const basicMounting = (config.mode === 'basic') ? (config.basicMounting || 'mp') : null;
    let mountType = 'none';
    if (config.mode === 'pro') {
        mountType = config.mountingType || 'mp_2mm';
    } else {
        if (basicMounting === 'mp') mountType = 'mp_2mm';
        else if (basicMounting === 'rails') mountType = 'basic_rails';
        else mountType = 'none';
    }
    const hasDividerShelf = (config.mode === 'pro') && config.dividerShelf;

    const totalH = h + plinthH;
    const vbW = w + 200;
    const vbH = totalH + 130;
    const offX = 110;
    const offY = 40;

    // 1. Цоколь
    let plinthSvg = '';
    if (plinthH > 0) {
        const plY = offY + h;
        plinthSvg = `
        <rect x="${offX}" y="${plY}" width="${w}" height="${plinthH}" fill="#334155" stroke="#1e293b" stroke-width="2"/>
        <rect x="${offX}" y="${plY}" width="35" height="${plinthH}" fill="#1e293b"/>
        <rect x="${offX + w - 35}" y="${plY}" width="35" height="${plinthH}" fill="#1e293b"/>
        `;
    }

    // 2. Рым-болты М12
    const eyeboltsSvg = `
    <circle cx="${offX + 45}" cy="${offY - 14}" r="11" fill="none" stroke="#64748b" stroke-width="4"/>
    <rect x="${offX + 41}" y="${offY - 5}" width="8" height="5" fill="#475569"/>
    <circle cx="${offX + w - 45}" cy="${offY - 14}" r="11" fill="none" stroke="#64748b" stroke-width="4"/>
    <rect x="${offX + w - 49}" y="${offY - 5}" width="8" height="5" fill="#475569"/>
    `;

    // 3. Размерные стрелки
    const dimLeftX = offX - 50;
    const dimBotY = offY + totalH + 35;
    const dimSvg = `
    <line x1="${dimLeftX}" y1="${offY}" x2="${dimLeftX}" y2="${offY + totalH}" stroke="#64748b" stroke-width="2"/>
    <line x1="${dimLeftX - 10}" y1="${offY}" x2="${dimLeftX + 10}" y2="${offY}" stroke="#64748b" stroke-width="2"/>
    <line x1="${dimLeftX - 10}" y1="${offY + totalH}" x2="${dimLeftX + 10}" y2="${offY + totalH}" stroke="#64748b" stroke-width="2"/>
    <text x="${dimLeftX - 22}" y="${offY + totalH / 2}" fill="#334155" font-size="44" font-family="sans-serif" font-weight="800" text-anchor="middle" transform="rotate(-90 ${dimLeftX - 22} ${offY + totalH / 2})">${totalH} мм</text>

    <line x1="${offX}" y1="${dimBotY}" x2="${offX + w}" y2="${dimBotY}" stroke="#64748b" stroke-width="2"/>
    <line x1="${offX}" y1="${dimBotY - 10}" x2="${offX}" y2="${dimBotY + 10}" stroke="#64748b" stroke-width="2"/>
    <line x1="${offX + w}" y1="${dimBotY - 10}" x2="${offX + w}" y2="${dimBotY + 10}" stroke="#64748b" stroke-width="2"/>
    <text x="${offX + w / 2}" y="${dimBotY + 50}" fill="#334155" font-size="44" font-family="sans-serif" font-weight="800" text-anchor="middle">${w} мм</text>
    `;

    let innerOrFrontSvg = '';

    if (previewMode === 'front') {
        const frameSvg = `<rect x="${offX}" y="${offY}" width="${w}" height="${h}" fill="#f1f5f9" stroke="#64748b" stroke-width="3" rx="2"/>`;

        let doorSvg = '';
        const dX = offX + 10;
        const dY = offY + 10;
        const dW = w - 20;
        const dH = h - 20;

        if (doorType === 'front_panels') {
            let lines = '';
            for (let y = dY + 150; y < dY + dH; y += 200) {
                lines += `<line x1="${dX}" y1="${y}" x2="${dX + dW}" y2="${y}" stroke="#94a3b8" stroke-width="2"/>`;
            }
            doorSvg = `
            <rect x="${dX}" y="${dY}" width="${dW}" height="${dH}" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2"/>
            ${lines}
            `;
        } else if (doorType === 'double' || w === 1200) {
            const mid = dX + dW / 2;
            doorSvg = `
            <rect x="${dX}" y="${dY}" width="${dW / 2 - 2}" height="${dH}" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2"/>
            <rect x="${mid + 2}" y="${dY}" width="${dW / 2 - 2}" height="${dH}" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2"/>
            <line x1="${mid}" y1="${dY}" x2="${mid}" y2="${dY + dH}" stroke="#64748b" stroke-width="3"/>
            <rect x="${mid - 16}" y="${offY + h / 2 - 25}" width="10" height="50" rx="3" fill="#1e293b"/>
            `;
        } else if (doorType === 'glass') {
            doorSvg = `
            <rect x="${dX}" y="${dY}" width="${dW}" height="${dH}" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2"/>
            <rect x="${dX + 45}" y="${dY + 50}" width="${dW - 90}" height="${dH - 100}" fill="#1e293b" fill-opacity="0.65" stroke="#475569" stroke-width="3"/>
            <line x1="${dX + 55}" y1="${dY + 70}" x2="${dX + dW - 65}" y2="${dY + dH - 80}" stroke="#ffffff" stroke-width="2" stroke-opacity="0.25"/>
            <rect x="${offX + w - 25}" y="${offY + h / 2 - 25}" width="10" height="50" rx="3" fill="#1e293b"/>
            `;
        } else if (doorType === 'part_glass') {
            const gH = dH * 0.45;
            doorSvg = `
            <rect x="${dX}" y="${dY}" width="${dW}" height="${dH}" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2"/>
            <rect x="${dX + 45}" y="${dY + 45}" width="${dW - 90}" height="${gH}" fill="#1e293b" fill-opacity="0.65" stroke="#475569" stroke-width="3"/>
            <rect x="${offX + w - 25}" y="${offY + h / 2 - 25}" width="10" height="50" rx="3" fill="#1e293b"/>
            `;
        } else if (doorType === 'none') {
            doorSvg = `
            <rect x="${dX}" y="${dY}" width="${dW}" height="${dH}" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="8,6"/>
            <text x="${offX + w / 2}" y="${offY + h / 2}" fill="#94a3b8" font-size="22" font-family="sans-serif" font-weight="700" text-anchor="middle">Без внешней двери (открытый каркас)</text>
            `;
        } else {
            doorSvg = `
            <rect x="${dX}" y="${dY}" width="${dW}" height="${dH}" fill="#e2e8f0" stroke="#94a3b8" stroke-width="2"/>
            <rect x="${dX + 15}" y="${dY + 15}" width="${dW - 30}" height="${dH - 30}" fill="none" stroke="#cbd5e1" stroke-width="1.5"/>
            <rect x="${offX + w - 25}" y="${offY + h / 2 - 25}" width="10" height="50" rx="3" fill="#1e293b"/>
            `;
        }

        innerOrFrontSvg = frameSvg + doorSvg;
    } else {
        // Внутренний монтаж
        let interiorSvg = `
        <rect x="${offX}" y="${offY}" width="${w}" height="${h}" fill="#f8fafc" stroke="#475569" stroke-width="3"/>
        <rect x="${offX + 10}" y="${offY + 10}" width="${w - 20}" height="${h - 20}" fill="#f1f5f9"/>
        `;

        if (mountType === 'mp_2mm' || mountType === 'mp_3mm') {
            const mpX = offX + 25;
            const mpW = w - 50;
            const acbH = config.acb ? (parseInt(config.acbHeight) || 600) : 0;

            if (acbH > 0) {
                const mpH = h - acbH - 30;
                interiorSvg += `
                <rect x="${mpX}" y="${offY + 20}" width="${mpW}" height="${mpH}" fill="#fed7aa" fill-opacity="0.85" stroke="#ea580c" stroke-width="2"/>
                <text x="${mpX + mpW / 2}" y="${offY + 20 + mpH / 2 + 10}" fill="#9a3412" font-size="32" font-family="sans-serif" font-weight="800" text-anchor="middle">Частичные МП (${mpH} мм)</text>
                `;
                interiorSvg += drawAcbCompartmentSvg(offX + 25, offY + h - acbH - 15, w - 50, acbH);
            } else {
                interiorSvg += `
                <rect x="${mpX}" y="${offY + 20}" width="${mpW}" height="${h - 40}" fill="#fed7aa" fill-opacity="0.85" stroke="#ea580c" stroke-width="2"/>
                <text x="${mpX + mpW / 2}" y="${offY + h / 2}" fill="#9a3412" font-size="34" font-family="sans-serif" font-weight="800" text-anchor="middle">
                Монтажная панель ${mountType === 'mp_3mm' ? '3 мм (усиленная)' : '2 мм'}
                </text>
                `;
            }
        } else if (mountType === 'modular') {
            let curY = offY + 15;
            const tierW = Math.max(effectiveWidth - 60, 20);
            const tierX = offX + 30;
            const capacityH = Math.max(capacityMax, 0);

            if (!isExternal) {
                // 1. Верхний компенсатор 65 мм
                interiorSvg += `
                <rect x="${tierX}" y="${curY}" width="${tierW}" height="65" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.5"/>
                <text x="${tierX + tierW / 2}" y="${curY + 42}" fill="#334155" font-size="28" font-family="sans-serif" font-weight="700" text-anchor="middle">Компенсатор 65 мм</text>
                `;
                curY += 65;

                // 2. Верхний добор 85 мм
                interiorSvg += `
                <rect x="${tierX}" y="${curY}" width="${tierW}" height="85" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.5"/>
                <text x="${tierX + tierW / 2}" y="${curY + 54}" fill="#334155" font-size="30" font-family="sans-serif" font-weight="700" text-anchor="middle">Добор 85 мм</text>
                `;
                curY += 85;
            }

            // Высота функционального блока ограничена стойкой ФБ.
            const usedTiersH = modularTiers.reduce((sum, t) => sum + t.height, 0);
            const remainingSpaceH = Math.max(0, capacityH - usedTiersH);

            if (cableWidth > 0) {
                const cableX = offX + effectiveWidth;
                interiorSvg += `
                <rect x="${cableX}" y="${offY + 15}" width="${Math.max(cableWidth - 10, 0)}" height="${h - 30}" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.5" stroke-dasharray="7,5"/>
                <text x="${cableX + Math.max(cableWidth - 10, 0) / 2}" y="${offY + h / 2}" fill="#0369a1" font-size="24" font-family="sans-serif" font-weight="700" text-anchor="middle" transform="rotate(-90 ${cableX + Math.max(cableWidth - 10, 0) / 2} ${offY + h / 2})">Кабельный отсек ${cableWidth} мм</text>
                `;
            }

            const acbIndex = modularTiers.findIndex(t => t.type === 'acb');
            const isAcbAtBottom = (acbIndex !== -1 && acbIndex === modularTiers.length - 1);

            let freeSpaceRendered = false;

            for (let i = 0; i < modularTiers.length; i++) {
                const t = modularTiers[i];

                // Свободная зона перед ACB, если он внизу
                if (isAcbAtBottom && i === acbIndex && remainingSpaceH > 10 && !freeSpaceRendered) {
                    interiorSvg += `
                    <rect x="${tierX}" y="${curY}" width="${tierW}" height="${remainingSpaceH}" fill="#ffffff" fill-opacity="0.6" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="8,6"/>
                    <text x="${tierX + tierW / 2}" y="${curY + remainingSpaceH / 2 + 8}" fill="#94a3b8" font-size="28" font-family="sans-serif" font-weight="700" text-anchor="middle">
                    Свободная зона (${remainingSpaceH} мм)
                    </text>
                    `;
                    curY += remainingSpaceH;
                    freeSpaceRendered = true;
                }

                // Разделительная полка сверху над ACB
                if (hasDividerShelf && t.type === 'acb') {
                    interiorSvg += `
                    <rect x="${tierX - 10}" y="${curY - 8}" width="${tierW + 20}" height="14" fill="#64748b" stroke="#334155" stroke-width="1.5" rx="2"/>
                    <text x="${tierX + tierW / 2}" y="${curY - 12}" fill="#334155" font-size="18" font-family="sans-serif" font-weight="800" text-anchor="middle">Разделительная полка зонирования</text>
                    `;
                }

                const tH = t.height;

                if (t.type === 'acb') {
                    interiorSvg += `
                    <g class="svg-tier-group" data-id="${t.id}">
                    ${drawAcbCompartmentSvg(tierX, curY, tierW, tH)}
                    </g>
                    `;
                } else if (t.type === 'din150' || t.type === 'din200') {
                    const cutH = 45;
                    const cutY = curY + (tH - cutH) / 2;
                    const cutW = tierW - 80;
                    const cutX = tierX + 40;

                    let breakersSvg = '';
                    const mCount = Math.floor(cutW / 18);
                    for (let m = 0; m < mCount; m++) {
                        breakersSvg += `<rect x="${cutX + m * 18}" y="${cutY + 4}" width="16" height="${cutH - 8}" fill="#ffffff" stroke="#cbd5e1" stroke-width="1"/>`;
                        breakersSvg += `<rect x="${cutX + m * 18 + 4}" y="${cutY + 14}" width="8" height="12" fill="#475569" rx="1"/>`;
                    }

                    interiorSvg += `
                    <g class="svg-tier-group" data-id="${t.id}">
                    <rect x="${tierX}" y="${curY}" width="${tierW}" height="${tH}" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>
                    <rect x="${cutX}" y="${cutY}" width="${cutW}" height="${cutH}" fill="#334155" stroke="#475569" stroke-width="1"/>
                    <rect x="${cutX - 10}" y="${cutY + cutH / 2 - 4}" width="${cutW + 20}" height="8" fill="#94a3b8"/>
                    ${breakersSvg}
                    <text x="${tierX + 20}" y="${curY + 34}" fill="#1d4ed8" font-size="30" font-family="sans-serif" font-weight="800">DIN ${tH} мм</text>
                    </g>
                    `;
                } else if (t.type === 'partial_mp') {
                    interiorSvg += `
                    <g class="svg-tier-group" data-id="${t.id}">
                    <rect x="${tierX}" y="${curY}" width="${tierW}" height="${tH}" fill="#fed7aa" stroke="#ea580c" stroke-width="1.5"/>
                    <text x="${tierX + tierW / 2}" y="${curY + tH / 2 + 10}" fill="#9a3412" font-size="32" font-family="sans-serif" font-weight="800" text-anchor="middle">Частичная МП ${tH} мм</text>
                    </g>
                    `;
                } else if (t.type === 'sectional_door') {
                    // Секционная дверь с ручкой-замком
                    const lockX = tierX + tierW - 45;
                    const lockY = curY + tH / 2;
                    interiorSvg += `
                    <g class="svg-tier-group" data-id="${t.id}">
                    <rect x="${tierX}" y="${curY}" width="${tierW}" height="${tH}" fill="#e2e8f0" stroke="#64748b" stroke-width="2"/>
                    <rect x="${tierX + 10}" y="${curY + 8}" width="${tierW - 20}" height="${tH - 16}" fill="none" stroke="#cbd5e1" stroke-width="1.5"/>
                    <!-- Ручка-замок секционной двери -->
                    <rect x="${lockX - 8}" y="${lockY - 22}" width="16" height="44" rx="4" fill="#1e293b" stroke="#0f172a" stroke-width="1.5"/>
                    <circle cx="${lockX}" cy="${lockY - 8}" r="5" fill="#94a3b8"/>
                    <rect x="${lockX - 3}" y="${lockY + 2}" width="6" height="14" rx="2" fill="#94a3b8"/>
                    <text x="${tierX + tierW / 2 - 20}" y="${curY + tH / 2 + 10}" fill="#1e293b" font-size="32" font-family="sans-serif" font-weight="800" text-anchor="middle">Секционная дверь ${tH} мм</text>
                    </g>
                    `;
                } else if (t.type === 'perf') {
                    // Перфорированный пластрон (сетка мелких точек)
                    let perfDots = '';
                    const startDotX = tierX + 35;
                    const endDotX = tierX + tierW - 35;
                    const startDotY = curY + 20;
                    const endDotY = curY + tH - 20;
                    for (let py = startDotY; py <= endDotY; py += 22) {
                        for (let px = startDotX; px <= endDotX; px += 26) {
                            perfDots += `<circle cx="${px}" cy="${py}" r="2.5" fill="#64748b"/>`;
                        }
                    }
                    interiorSvg += `
                    <g class="svg-tier-group" data-id="${t.id}">
                    <rect x="${tierX}" y="${curY}" width="${tierW}" height="${tH}" fill="#f1f5f9" stroke="#94a3b8" stroke-width="1.5"/>
                    ${perfDots}
                    <circle cx="${tierX + 12}" cy="${curY + 12}" r="5" fill="#94a3b8"/>
                    <circle cx="${tierX + tierW - 12}" cy="${curY + 12}" r="5" fill="#94a3b8"/>
                    <circle cx="${tierX + 12}" cy="${curY + tH - 12}" r="5" fill="#94a3b8"/>
                    <circle cx="${tierX + tierW - 12}" cy="${curY + tH - 12}" r="5" fill="#94a3b8"/>
                    <!-- Плашка для читаемости текста поверх перфорации -->
                    <rect x="${tierX + tierW / 2 - 240}" y="${curY + tH / 2 - 18}" width="480" height="38" rx="6" fill="#f1f5f9" fill-opacity="0.9" stroke="#cbd5e1" stroke-width="1"/>
                    <text x="${tierX + tierW / 2}" y="${curY + tH / 2 + 9}" fill="#334155" font-size="30" font-family="sans-serif" font-weight="800" text-anchor="middle">${isExternal ? 'Лицевая панель перфорированная' : 'Пластрон перфорированный'} ${tH} мм</text>
                    </g>
                    `;
                } else {
                    interiorSvg += `
                    <g class="svg-tier-group" data-id="${t.id}">
                    <rect x="${tierX}" y="${curY}" width="${tierW}" height="${tH}" fill="#e2e8f0" stroke="#94a3b8" stroke-width="1.5"/>
                    <circle cx="${tierX + 12}" cy="${curY + 12}" r="5" fill="#94a3b8"/>
                    <circle cx="${tierX + tierW - 12}" cy="${curY + 12}" r="5" fill="#94a3b8"/>
                    <circle cx="${tierX + 12}" cy="${curY + tH - 12}" r="5" fill="#94a3b8"/>
                    <circle cx="${tierX + tierW - 12}" cy="${curY + tH - 12}" r="5" fill="#94a3b8"/>
                    <text x="${tierX + tierW / 2}" y="${curY + tH / 2 + 10}" fill="#334155" font-size="32" font-family="sans-serif" font-weight="800" text-anchor="middle">${isExternal ? 'Лицевая панель глухая' : 'Пластрон глухой'} ${tH} мм</text>
                    </g>
                    `;
                }

                curY += tH;

                // Разделительная полка снизу под ACB (если под ним ещё есть ярусы)
                if (hasDividerShelf && t.type === 'acb' && i < modularTiers.length - 1) {
                    interiorSvg += `
                    <rect x="${tierX - 10}" y="${curY - 6}" width="${tierW + 20}" height="14" fill="#64748b" stroke="#334155" stroke-width="1.5" rx="2"/>
                    `;
                }
            }

            // Свободная зона в конце, если ACB был не внизу
            if (!freeSpaceRendered && remainingSpaceH > 10) {
                interiorSvg += `
                <rect x="${tierX}" y="${curY}" width="${tierW}" height="${remainingSpaceH}" fill="#ffffff" fill-opacity="0.6" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="8,6"/>
                <text x="${tierX + tierW / 2}" y="${curY + remainingSpaceH / 2 + 8}" fill="#94a3b8" font-size="28" font-family="sans-serif" font-weight="700" text-anchor="middle">
                Свободная зона (${remainingSpaceH} мм)
                </text>
                `;
            }

        } else if (mountType === 'basic_rails') {
            // Базовый режим: Монтаж на рейках (боковые, поперечные, полка OptiMat A)
            const sideQty = parseInt(config.basicSideRailsQty) || 0;
            const crossQty = parseInt(config.basicCrossRailsQty) || 0;
            const hasAcbShelf = (w >= 600 && d >= 600) && !!config.basicAcbShelf;
            const railProfile = config.railProfile || '49';
            const isHeavyRail = (railProfile === '74');

            const acbShelfH = 450;
            const shelfBottomOffset = 480;
            const shelfY = offY + h - shelfBottomOffset;
            const acbY = shelfY - acbShelfH + 50;

            if (sideQty === 0 && crossQty === 0 && !hasAcbShelf) {
                interiorSvg += `
                <text x="${offX + w / 2}" y="${offY + h / 2}" fill="#94a3b8" font-size="22" font-family="sans-serif" font-weight="600" text-anchor="middle">
                    Монтаж на рейках (выберите полку OptiMat A или добавьте рейки)
                </text>
                `;
            }

            // 1. Боковые рейки (по глубине шкафа, 49 мм или 74 мм)
            if (sideQty > 0) {
                const railW = 48;
                const railH = isHeavyRail ? 34 : 24;
                const positions = [];
                if (hasAcbShelf) {
                    positions.push(shelfY + 4);
                    const remaining = sideQty - 1;
                    if (remaining > 0) {
                        const topAreaH = shelfY - offY - 140;
                        const step = topAreaH / (remaining + 1);
                        for (let i = 1; i <= remaining; i++) {
                            positions.push(offY + 80 + i * step);
                        }
                    }
                } else {
                    const usableH = h - 180;
                    const step = usableH / (sideQty + 1);
                    for (let i = 1; i <= sideQty; i++) {
                        positions.push(offY + 80 + i * step);
                    }
                }

                positions.forEach((ry) => {
                    // Левая рейка
                    interiorSvg += `
                    <g>
                        <rect x="${offX + 16}" y="${ry}" width="${railW}" height="${railH}" fill="#64748b" stroke="#334155" stroke-width="1.5" rx="2"/>
                        <rect x="${offX + 22}" y="${ry + 6}" width="8" height="${isHeavyRail ? 20 : 12}" fill="#1e293b" rx="1"/>
                        <rect x="${offX + 36}" y="${ry + 6}" width="8" height="${isHeavyRail ? 20 : 12}" fill="#1e293b" rx="1"/>
                        ${isHeavyRail ? `<rect x="${offX + 44}" y="${ry + 6}" width="4" height="20" fill="#94a3b8" rx="1"/>` : ''}
                    </g>
                    `;
                    // Правая рейка
                    interiorSvg += `
                    <g>
                        <rect x="${offX + w - 16 - railW}" y="${ry}" width="${railW}" height="${railH}" fill="#64748b" stroke="#334155" stroke-width="1.5" rx="2"/>
                        <rect x="${offX + w - 16 - railW + 6}" y="${ry + 6}" width="8" height="${isHeavyRail ? 20 : 12}" fill="#1e293b" rx="1"/>
                        <rect x="${offX + w - 16 - railW + 20}" y="${ry + 6}" width="8" height="${isHeavyRail ? 20 : 12}" fill="#1e293b" rx="1"/>
                        ${isHeavyRail ? `<rect x="${offX + w - 16 - railW + 34}" y="${ry + 6}" width="8" height="20" fill="#1e293b" rx="1"/>` : ''}
                    </g>
                    `;
                });
            }

            // 2. Поперечные рейки (по ширине шкафа, 49 мм или 74 мм)
            if (crossQty > 0) {
                const railH = isHeavyRail ? 34 : 26;
                const railX = offX + 20;
                const railW = w - 40;
                const crossPositions = [];
                if (hasAcbShelf) {
                    crossPositions.push(shelfY - 4);
                    const remaining = crossQty - 1;
                    if (remaining > 0) {
                        const topAreaH = shelfY - offY - 160;
                        const step = topAreaH / (remaining + 1);
                        for (let i = 1; i <= remaining; i++) {
                            crossPositions.push(offY + 90 + i * step);
                        }
                    }
                } else {
                    const usableH = h - 200;
                    const step = usableH / (crossQty + 1);
                    for (let i = 1; i <= crossQty; i++) {
                        crossPositions.push(offY + 90 + i * step);
                    }
                }

                crossPositions.forEach((ry) => {
                    let perfRects = '';
                    for (let px = railX + 30; px < railX + railW - 30; px += 45) {
                        if (isHeavyRail) {
                            perfRects += `<rect x="${px}" y="${ry + 6}" width="10" height="9" fill="#1e293b" rx="1"/>`;
                            perfRects += `<rect x="${px}" y="${ry + 18}" width="10" height="9" fill="#1e293b" rx="1"/>`;
                        } else {
                            perfRects += `<rect x="${px}" y="${ry + 7}" width="10" height="12" fill="#1e293b" rx="1"/>`;
                        }
                    }
                    interiorSvg += `
                    <g>
                        <!-- Поперечная рейка ${railProfile} мм -->
                        <rect x="${railX}" y="${ry}" width="${railW}" height="${railH}" fill="#64748b" stroke="#334155" stroke-width="2" rx="2"/>
                        <rect x="${railX + 6}" y="${ry + 4}" width="${railW - 12}" height="${isHeavyRail ? 7 : 5}" fill="#94a3b8"/>
                        ${perfRects}
                    </g>
                    `;
                });
            }

            // 3. Металлическая полка и выключатель OptiMat A (при наличии)
            if (hasAcbShelf) {
                const shelfX = offX + 22;
                const shelfW = w - 44;
                interiorSvg += `
                <!-- Горизонтальная металлическая полка OptiMat A -->
                <rect x="${shelfX}" y="${shelfY}" width="${shelfW}" height="22" fill="#475569" stroke="#1e293b" stroke-width="2" rx="3"/>
                <rect x="${shelfX + 8}" y="${shelfY + 4}" width="${shelfW - 16}" height="5" fill="#94a3b8"/>
                <text x="${shelfX + shelfW / 2}" y="${shelfY + 40}" fill="#475569" font-size="20" font-family="sans-serif" font-weight="700" text-anchor="middle">
                    Полка OptiMat A на рейках (без МП)
                </text>
                `;

                // Выключатель OptiMat A (открытый, без зонирования)
                interiorSvg += drawAcbCompartmentSvg(offX + 25, acbY, w - 50, acbShelfH, false);
            }
        }

        // Вертикальные стойки
        const postW = 20;
        let perfCirclesLeft = '';
        let perfCirclesRight = '';
        for (let py = offY + 25; py < offY + h - 25; py += 30) {
            perfCirclesLeft += `<rect x="${offX + 12}" y="${py}" width="4" height="6" fill="#94a3b8"/>`;
            perfCirclesRight += `<rect x="${offX + w - 16}" y="${py}" width="4" height="6" fill="#94a3b8"/>`;
        }

        const postsSvg = `
        <rect x="${offX + 5}" y="${offY + 5}" width="${postW}" height="${h - 10}" fill="#cbd5e1" stroke="#94a3b8" stroke-width="1"/>
        ${perfCirclesLeft}
        <rect x="${offX + w - postW - 5}" y="${offY + 5}" width="${postW}" height="${h - 10}" fill="#cbd5e1" stroke="#94a3b8" stroke-width="1"/>
        ${perfCirclesRight}
        `;

        innerOrFrontSvg = interiorSvg + postsSvg;
    }

    setAll(`
    <svg class="cabinet-svg" viewBox="0 0 ${vbW} ${vbH}" xmlns="http://www.w3.org/2000/svg">
    ${eyeboltsSvg}
    ${innerOrFrontSvg}
    ${plinthSvg}
    ${dimSvg}
    </svg>
    `);
}
