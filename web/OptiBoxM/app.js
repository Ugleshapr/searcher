let DB = null;
let PRICES = null;

async function init() {
  if (!DB) {
    try {
      const res = await fetch('./data.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      DB = await res.json();
    } catch(e) {
      console.error("Ошибка загрузки данных", e);
      const emptyEl = document.getElementById('spec-empty');
      const tableWrap = document.getElementById('spec-table-wrap');
      if (tableWrap) tableWrap.style.display = 'none';
      if (emptyEl) {
        emptyEl.style.display = 'block';
        emptyEl.innerText = 'Не удалось загрузить данные каталога OptiBox M. Обновите страницу.';
      }
      return;
    }
  }

  const savedLayout = localStorage.getItem('plOptiboxProLayout');
  if (savedLayout === 'pro' || savedLayout === 'standard') proLayout = savedLayout;

  const widths = [300, 400, 600, 800, 1000, 1200];
  const wSelect = document.getElementById('sel-w');
  wSelect.innerHTML = widths.map(w => `<option value="${w}" ${w === 800 ? 'selected' : ''}>${w}</option>`).join('');

  const sEl = document.getElementById('basic-side-rails-qty');
  const cEl = document.getElementById('basic-cross-rails-qty');
  if (sEl) sEl.innerText = basicSideRailsQty;
  if (cEl) cEl.innerText = basicCrossRailsQty;

  const chkOpresh = document.getElementById('chk-opresh');
  if (chkOpresh) {
    if (localStorage.getItem('plOpreshMode') === '1') {
      chkOpresh.checked = true;
    }
    chkOpresh.addEventListener('change', () => {
      if (chkOpresh.checked) {
        localStorage.setItem('plOpreshMode', '1');
      } else {
        localStorage.removeItem('plOpreshMode');
      }
    });
  }

  document.body.classList.add('mode-basic');
  applyBasicStep();
  updateDimensions();
  updateFbDepthOptions();
  updateCableCompartmentOptions();
  updateServiceCableOptions();
  updateSectioningControls();
  updateSectioningDegreeNote();
  updateLineupVisibility();
  initAccordions();
  initProRail();
  const savedLineup = loadLineup();
  if (savedLineup) {
    lineupCabinets = savedLineup.cabinets;
    activeCabinetIndex = savedLineup.active;
    specScope = savedLineup.scope;
    lineupReady = true;
    syncLineupPositions();
    syncFormPosition();
    applyCabinet(lineupCabinets[activeCabinetIndex]);
  } else {
    const narrow = window.matchMedia('(max-width: 640px)').matches;
    applyModeUI(narrow ? 'basic' : 'pro');
    lineupCabinets = [captureCabinetConfig()];
    activeCabinetIndex = 0;
    specScope = 'per-cabinet';
    lineupReady = true;
    syncLineupPositions();
    syncFormPosition();
    render();
  }

  const narrowQuery = window.matchMedia('(max-width: 640px)');
  if (narrowQuery.matches && lineupCabinets.length <= 1 && currentMode === 'pro') {
    setMode('basic');
  }
  let wasNarrow = narrowQuery.matches;
  narrowQuery.addEventListener('change', event => {
    if (event.matches && !wasNarrow && lineupCabinets.length <= 1 && currentMode === 'pro') {
      setMode('basic');
    }
    wasNarrow = event.matches;
  });
}

function updateServiceCableOptions() {
  const side = document.getElementById('sel-service-side')?.value || 'front';
  const sel = document.getElementById('sel-service-cable');
  if (!sel) return;
  const current = parseInt(sel.value) || 400;
  const allowed = side === 'both' ? [600, 800] : [400, 600];
  sel.innerHTML = allowed.map(v => `<option value="${v}">${v} мм</option>`).join('');
  sel.value = String(allowed.includes(current) ? current : allowed[0]);
}

function onServiceSideChange() {
  updateServiceCableOptions();
  render();
}

function openTierDrawer() {
  const drawer = document.getElementById('tier-drawer');
  const overlay = document.getElementById('tier-drawer-overlay');
  if (!drawer || !overlay) return;
  drawer.classList.add('is-open');
  drawer.setAttribute('aria-hidden', 'false');
  overlay.classList.add('is-open');
  document.body.classList.add('drawer-open');
  if (tierPreviewPrevMode === null) tierPreviewPrevMode = previewMode;
  if (typeof setPreviewMode === 'function') setPreviewMode('inner');
  renderTierList();
  render();
}

function closeTierDrawer() {
  const drawer = document.getElementById('tier-drawer');
  const overlay = document.getElementById('tier-drawer-overlay');
  const wasOpen = !!drawer?.classList.contains('is-open');
  if (drawer) {
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
  }
  if (overlay) overlay.classList.remove('is-open');
  document.body.classList.remove('drawer-open');
  if (wasOpen && tierPreviewPrevMode !== null) {
    if (typeof setPreviewMode === 'function') setPreviewMode(tierPreviewPrevMode);
    tierPreviewPrevMode = null;
    render();
  }
}

function initAccordions() {
  document.querySelectorAll('.accordion-header').forEach(header => {
    header.tabIndex = 0;
    header.setAttribute('role', 'button');
    const item = header.closest('.accordion-item');
    header.setAttribute('aria-expanded', item && item.classList.contains('open') ? 'true' : 'false');
    header.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        toggleAccordion(header);
        header.setAttribute('aria-expanded', item && item.classList.contains('open') ? 'true' : 'false');
      }
    });
    header.addEventListener('click', () => {
      header.setAttribute('aria-expanded', item && item.classList.contains('open') ? 'true' : 'false');
    });
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeTierDrawer();
  });
}

function onWidthChange() {
  const sEl = document.getElementById('basic-side-rails-qty');
  const cEl = document.getElementById('basic-cross-rails-qty');
  if (sEl) sEl.innerText = basicSideRailsQty;
  if (cEl) cEl.innerText = basicCrossRailsQty;

  updateDimensions();
  render();
}

function updateDimensions() {
  const w = parseInt(document.getElementById('sel-w').value);

  const heights = (w === 300) ? [1800, 2000] : [1600, 1800, 2000, 2200];
  const hSelect = document.getElementById('sel-h');
  const curH = parseInt(hSelect.value) || 2000;
  hSelect.innerHTML = heights.map(h => `<option value="${h}" ${h === curH || (curH === 1600 && w === 300 && h === 1800) ? 'selected' : ''}>${h}</option>`).join('');

  let depths = [400, 500, 600, 800, 1000];
  if (w === 1000) depths.push(1200);
  const dSelect = document.getElementById('sel-d');
  const curD = parseInt(dSelect.value) || 600;
  dSelect.innerHTML = depths.map(d => `<option value="${d}" ${d === curD ? 'selected' : ''}>${d}</option>`).join('');

  const plinthSelect = document.getElementById('sel-plinth');
  if (w === 300 && plinthSelect.value === '200') plinthSelect.value = '100';

  updateBasicRailsAvailability();
  updateProOptionsAvailability();
}

function updateFbDepthOptions() {
  const dEl = document.getElementById('sel-d');
  const sel = document.getElementById('sel-fb-depth');
  if (!dEl || !sel) return;
  const d = parseInt(dEl.value) || 600;
  const allowed = d <= 500 ? [400] : [400, 600];
  const defaultValue = d <= 500 ? 400 : 600;
  const depthChanged = sel.dataset.lastD && sel.dataset.lastD !== String(d);
  const keepUserChoice = sel.dataset.userSet === '1' && !depthChanged;
  const current = parseInt(sel.value);
  sel.innerHTML = allowed.map(v => `<option value="${v}">${v} мм</option>`).join('');
  const next = keepUserChoice && allowed.includes(current) ? current : defaultValue;
  sel.value = String(next);
  sel.dataset.lastD = String(d);
  sel.disabled = false;
}

function onFbDepthChange() {
  const sel = document.getElementById('sel-fb-depth');
  if (sel) sel.dataset.userSet = '1';
  render();
}

function updateCableCompartmentOptions() {
  const wEl = document.getElementById('sel-w');
  const sel = document.getElementById('sel-cable-comp');
  if (!wEl || !sel) return;
  const w = parseInt(wEl.value) || 800;
  const current = parseInt(sel.value) || 0;
  const allowed = [0, 200, 400].filter(v => {
    if (v === 0) return true;
    const rest = w - v;
    return rest >= 400 && [400, 600, 800, 1000, 1200].includes(rest);
  });
  const options = [
    { value: '0', label: 'Не требуется' },
    { value: '200', label: 'Отсек шириной 200 мм (полноразмерная секционная дверь)' },
    { value: '400', label: 'Отсек шириной 400 мм (полноразмерная секционная дверь)' }
  ];
  if (current === 600) {
    options.push({ value: '600', label: '600 мм (не поддерживается новым подбором)', disabled: true });
  }
  sel.innerHTML = options.map(o => `<option value="${o.value}" ${o.disabled || !allowed.includes(Number(o.value)) ? 'disabled' : ''}>${o.label}</option>`).join('');
  sel.value = String(allowed.includes(current) || current === 600 ? current : 0);
}

function onCableCompChange() {
  updateProOptionsAvailability();
}

var currentMode = 'basic';
var proLayout = 'standard';
var previewMode = 'front';
let tierPreviewPrevMode = null;
var basicSideRailsQty = 4;
var basicCrossRailsQty = 2;

let lineupCabinets = [];
let activeCabinetIndex = 0;
let nextCabinetId = 1;
let lineupDragIndex = null;
let applyingCabinet = false;
let specScope = 'per-cabinet';
let lineupReady = false;
let activeProSection = 'corpus';
const LINEUP_KEY = 'plOptiboxLineup';
const MAX_LINEUP = 10;

function applyBasicStep() {
  const isBasic = currentMode === 'basic';
  const params = document.getElementById('cabinet-params');
  const paramsTitle = document.getElementById('cabinet-params-title');
  const step1 = document.getElementById('basic-step-1');
  const step2 = document.getElementById('basic-step-2');
  const cardHeader = document.getElementById('config-card-header');
  const wrapBasic = document.getElementById('wrap-basic-mounting');
  if (params) params.style.display = 'block';
  if (step1) step1.style.display = 'grid';
  if (step2) step2.style.display = 'block';
  if (cardHeader) {
    cardHeader.style.display = (currentMode === 'pro' && proLayout === 'pro') ? 'block' : 'none';
  }
  if (paramsTitle) paramsTitle.innerText = 'Параметры шкафа';
  if (wrapBasic) wrapBasic.style.display = isBasic ? 'block' : 'none';
}

function showProSection(section) {
  activeProSection = section || 'corpus';
  const titles = {
    corpus: 'Корпус и двери',
    sectioning: 'Секционирование',
    mounting: 'Монтаж',
    cable: 'Ввод кабеля и заземление',
    door: 'Дверь и аксессуары'
  };
  const title = document.getElementById('config-card-title');
  if (title && currentMode === 'pro') title.innerText = titles[activeProSection] || 'Параметры';
  document.querySelectorAll('.pro-nav__item').forEach(button => {
    button.classList.toggle('is-active', button.dataset.section === activeProSection);
  });
  document.querySelectorAll('.pro-accordions .accordion-item').forEach(item => {
    const active = item.id === 'pro-section-' + activeProSection;
    item.classList.toggle('is-active', active);
    if (active) item.classList.add('open');
  });
}

function createDefaultCabinetConfig(mode) {
  return {
    mode: mode === 'pro' ? 'pro' : 'basic',
    h: 2000,
    w: 800,
    d: 600,
    plinth: '100',
    hasSides: true,
    lineup: 'single',
    basicMounting: 'mp',
    railProfile: '49',
    basicSideRailsQty: 4,
    basicCrossRailsQty: 2,
    basicAcbShelf: false,
    interMp: false,
    interTransport: false,
    doorType: 'solid',
    mountingType: 'mp_2mm',
    sectioningForm: '3a',
    sectioningService: 'front',
    compType: 'perf',
    acb: false,
    acbHeight: 600,
    serviceSide: 'front',
    serviceCable: 400,
    fbDepth: window.OptiboxBom?.defaultFbDepth ? window.OptiboxBom.defaultFbDepth(600) : 600,
    cableWidth: 0,
    secondCabinetDepth: 0,
    busCabinetWidth: 0,
    cableCabinetWidth: 0,
    mpTraverses: false,
    seismicPlinth: false,
    seismicAmp: false,
    dividerShelf: false,
    cableEntry: 'standard',
    glandType: '3',
    cableTray: false,
    emcRail: false,
    busbarRails: false,
    peBus: false,
    groundPoint: false,
    docPocket: 'none',
    handle: false,
    limiter: false,
    doorRails: false,
    tiers: []
  };
}

function resetConfigurator() {
  if (!window.confirm('Сбросить все шкафы и вернуться к базовому шкафу?')) return;
  const preservedMode = currentMode === 'pro' ? 'pro' : 'basic';

  // Закрываем панель ярусов без сохранения старой конфигурации.
  const prevApplying = applyingCabinet;
  applyingCabinet = true;
  try {
    closeTierDrawer();
  } finally {
    applyingCabinet = prevApplying;
  }

  try {
    localStorage.removeItem(LINEUP_KEY);
  } catch (e) {}

  const cabinet = createDefaultCabinetConfig(preservedMode);
  cabinet.id = 'cab-' + (nextCabinetId++);
  cabinet.name = 'Шкаф 1';
  lineupCabinets = [cabinet];
  activeCabinetIndex = 0;
  specScope = 'active';
  modularTiers = [];
  nextTierId = 1;
  basicSideRailsQty = 4;
  basicCrossRailsQty = 2;
  syncLineupPositions();
  applyCabinet(cabinet);
}

function initProRail() {
  const nav = document.getElementById('pro-nav');
  const grid = document.querySelector('.main-grid');
  if (!nav || !grid) return;
  const expand = () => grid.classList.add('rail-expanded');
  const collapse = () => {
    if (nav.matches(':hover') || nav.contains(document.activeElement)) return;
    grid.classList.remove('rail-expanded');
  };
  nav.addEventListener('mouseenter', expand);
  nav.addEventListener('mouseleave', collapse);
  nav.addEventListener('focusin', expand);
  nav.addEventListener('focusout', () => requestAnimationFrame(collapse));
  nav.querySelectorAll('.pro-nav__item').forEach(item => {
    item.addEventListener('click', () => {
      item.blur();
      requestAnimationFrame(collapse);
    });
  });
}

function updateSectioningControls() {
  const service = document.getElementById('sel-sectioning-service')?.value || 'front';
  const both = service === 'both';
  const secondBox = document.getElementById('box-second-cabinet');
  const busBox = document.getElementById('box-bus-cabinet');
  const cableBox = document.getElementById('box-cable-cabinet');
  const second = document.getElementById('sel-second-cabinet-depth');
  const bus = document.getElementById('sel-bus-cabinet-width');
  const cable = document.getElementById('sel-cable-cabinet-width');
  if (secondBox) secondBox.style.display = both ? 'block' : 'none';
  if (busBox) busBox.style.display = both ? 'none' : 'block';
  if (cableBox) cableBox.style.display = both ? 'none' : 'block';
  if (!both) {
    if (second) second.value = '0';
  } else {
    if (bus) bus.value = '0';
    if (cable) cable.value = '0';
  }

  const summary = document.getElementById('sectioning-added-summary');
  if (summary) {
    const parts = [];
    if (both && second && Number(second.value) > 0) parts.push('второй шкаф, глубина ' + second.value + ' мм');
    if (!both && bus && Number(bus.value) > 0) parts.push('шинный шкаф, ширина ' + bus.value + ' мм');
    if (!both && cable && Number(cable.value) > 0) parts.push('кабельный шкаф, ширина ' + cable.value + ' мм');
    summary.innerText = parts.length
      ? 'Добавочные шкафы: ' + parts.join('; ') + '. В спецификации — отдельная группа.'
      : 'Добавочные шкафы не выбраны.';
  }
}

function updateSectioningDegreeNote() {
  const form = document.getElementById('sel-sectioning-form')?.value || '3a';
  const note = document.getElementById('sectioning-degree-note');
  if (!note) return;
  if (form === '3b' || form === '4a') {
    note.innerText = 'Добавляются ограждения сборной шины.';
  } else if (form === '4b') {
    note.innerText = 'Добавляются ограждения сборной шины и коммутационные коробки.';
  } else {
    note.innerText = 'Состав как у базовой степени; меняется только маркировка.';
  }
}

function onSectioningServiceChange() {
  updateSectioningControls();
  updateSectioningDegreeNote();
  render();
}

function onSectioningChange() {
  updateSectioningControls();
  updateSectioningDegreeNote();
  render();
}

function applyModeUI(mode) {
  currentMode = mode;
  const isPro = mode === 'pro';
  const isStandard = isPro && proLayout === 'standard';
  const isWorkbench = isPro && proLayout === 'pro';
  document.body.classList.toggle('mode-pro', isWorkbench);
  document.body.classList.toggle('mode-standard', isStandard);
  document.body.classList.toggle('mode-basic', mode === 'basic');
  applyBasicStep();
  if (isPro) showProSection(activeProSection);

  document.getElementById('btn-mode-basic')?.classList.toggle('active', mode === 'basic');
  document.getElementById('btn-mode-standard')?.classList.toggle('active', isStandard);
  document.getElementById('btn-mode-pro')?.classList.toggle('active', isWorkbench);
  const tierTitle = document.querySelector('.tier-summary__title');
  if (tierTitle) tierTitle.innerText = isStandard ? 'Функциональные блоки' : 'Ярусы';

  const wrapBasicMount = document.getElementById('wrap-basic-mounting');
  const subBasicRails = document.getElementById('sub-basic-rails');
  const selBasicMount = document.getElementById('sel-basic-mounting');
  const proAccs = document.getElementById('pro-accordions');
  const sidesGroup = document.getElementById('sides-group');
  const step2 = document.getElementById('basic-step-2');
  const configCard = document.getElementById('cabinet-params')?.closest('.card');

  if (mode === 'pro') {
    if (wrapBasicMount) wrapBasicMount.style.display = 'none';
    if (proAccs) proAccs.style.display = 'flex';
  } else {
    if (wrapBasicMount) wrapBasicMount.style.display = 'block';
    if (subBasicRails) {
      subBasicRails.style.display = (selBasicMount && selBasicMount.value === 'rails') ? 'block' : 'none';
    }
    if (proAccs) proAccs.style.display = 'none';
  }

  // В Pro «связи линейки» показываем после активного раздела, в Basic — внутри шага 2.
  if (sidesGroup) {
    if (mode === 'pro' && configCard) {
      configCard.appendChild(sidesGroup);
    } else if (step2) {
      step2.appendChild(sidesGroup);
    }
  }

  updateSectioningControls();
  updateSectioningDegreeNote();
  updateLineupVisibility();
}

function setMode(mode) {
  if (currentMode === mode) return;
  if (mode === 'basic' && lineupCabinets.length > 1 && lineupCabinets.some(c => c.mode === 'pro')) {
    flashLineupHint('В сборке есть шкафы в режиме Стандарт/PRO. Базовый режим доступен только для базовой сборки.');
    return;
  }
  applyModeUI(mode);
  updateProOptionsAvailability();
  render();
}

function setInterfaceMode(kind) {
  if (kind === 'basic') {
    setMode('basic');
    return;
  }
  proLayout = kind === 'pro' ? 'pro' : 'standard';
  try {
    localStorage.setItem('plOptiboxProLayout', proLayout);
  } catch (e) {}
  if (currentMode !== 'pro') {
    setMode('pro');
    return;
  }
  applyModeUI('pro');
  updateProOptionsAvailability();
  render();
}

function updateLineupVisibility() {
  const isPro = currentMode === 'pro';
  const wrap = document.getElementById('wrap-lineup');
  const lblSides = document.getElementById('lbl-sides');
  const sub = document.getElementById('sub-inter-cabinet');
  const lineupEl = document.getElementById('sel-lineup');
  const lineup = lineupEl?.value || 'single';
  const sides = document.getElementById('chk-sides');
  if (wrap) wrap.style.display = 'none';
  if (lblSides) lblSides.style.display = (isPro || lineupCabinets.length > 1) ? 'none' : 'flex';
  if (sides) {
    const auto = !isPro && lineupCabinets.length > 1;
    sides.disabled = auto;
    sides.title = auto ? 'Положение определяется порядком в сборке' : '';
  }
  if (lineupEl) {
    lineupEl.disabled = true;
    lineupEl.title = 'Положение определяется порядком в сборке';
  }
  const basicBtn = document.getElementById('btn-mode-basic');
  if (basicBtn) {
    const blocked = lineupCabinets.length > 1 && lineupCabinets.some(c => c.mode === 'pro');
    basicBtn.disabled = blocked;
    basicBtn.title = blocked ? 'В сборке есть шкафы в режиме Стандарт/PRO' : '';
  }
  if (sub) {
    if (isPro) sub.style.display = lineup === 'single' ? 'none' : 'block';
    else sub.style.display = (sides && !sides.checked) ? 'block' : 'none';
  }
  const sidesGroup = document.getElementById('sides-group');
  if (sidesGroup) {
    sidesGroup.style.display = isPro ? ((sub && sub.style.display !== 'none') ? 'block' : 'none') : 'block';
  }
}

function onLineupChange() {
  updateLineupVisibility();
  render();
}

function onBasicMountingChange() {
  const sel = document.getElementById('sel-basic-mounting');
  const subRails = document.getElementById('sub-basic-rails');
  if (subRails) {
    const isRails = (sel && sel.value === 'rails');
    subRails.style.display = isRails ? 'block' : 'none';
    if (isRails && basicSideRailsQty === 0 && basicCrossRailsQty === 0) {
      basicSideRailsQty = 4;
      basicCrossRailsQty = 2;
      const sEl = document.getElementById('basic-side-rails-qty');
      const cEl = document.getElementById('basic-cross-rails-qty');
      if (sEl) sEl.innerText = basicSideRailsQty;
      if (cEl) cEl.innerText = basicCrossRailsQty;
    }
  }
  updateBasicRailsAvailability();
  render();
}

function changeBasicRailQty(type, delta) {
  if (type === 'side') {
    basicSideRailsQty = Math.max(0, basicSideRailsQty + delta);
    const el = document.getElementById('basic-side-rails-qty');
    if (el) el.innerText = basicSideRailsQty;
  } else if (type === 'cross') {
    basicCrossRailsQty = Math.max(0, basicCrossRailsQty + delta);
    const el = document.getElementById('basic-cross-rails-qty');
    if (el) el.innerText = basicCrossRailsQty;
  }
  render();
}

function onBasicAcbShelfChange() {
  const chk = document.getElementById('chk-basic-acb-shelf');
  if (chk && chk.checked) {
    // Согласно стр. 27 каталога КЭАЗ, для установки полки необходим комплект поперечных реек
    // и комплект боковых направляющих глубины. Если счетчики были на 0 - явно выставляем рекомендованный минимум.
    if (basicCrossRailsQty === 0) {
      basicCrossRailsQty = 1;
      const el = document.getElementById('basic-cross-rails-qty');
      if (el) el.innerText = basicCrossRailsQty;
    }
    if (basicSideRailsQty === 0) {
      basicSideRailsQty = 1;
      const el = document.getElementById('basic-side-rails-qty');
      if (el) el.innerText = basicSideRailsQty;
    }
  }
  render();
}

function updateBasicRailsAvailability() {
  const wEl = document.getElementById('sel-w');
  const dEl = document.getElementById('sel-d');
  if (!wEl || !dEl) return;
  const w = parseInt(wEl.value);
  const d = parseInt(dEl.value);

  const selBasicMount = document.getElementById('sel-basic-mounting');
  if (selBasicMount) {
    const optMp = selBasicMount.querySelector('option[value="mp"]');
    if (optMp) optMp.disabled = (w === 300);
    if (selBasicMount.value === 'mp' && w === 300) {
      selBasicMount.value = 'rails';
      const subRails = document.getElementById('sub-basic-rails');
      if (subRails) subRails.style.display = 'block';
    }
  }

  const isAcbAllowed = (w >= 600 && d >= 600);
  const chkAcb = document.getElementById('chk-basic-acb-shelf');
  const lblAcb = document.getElementById('lbl-basic-acb-shelf');

  if (chkAcb) {
    chkAcb.disabled = !isAcbAllowed;
    if (!isAcbAllowed && chkAcb.checked) {
      chkAcb.checked = false;
    }
  }
  if (lblAcb) {
    lblAcb.style.opacity = isAcbAllowed ? '1' : '0.5';
    lblAcb.title = isAcbAllowed ? '' : 'Требуются габариты Ш >= 600 и Г >= 600 мм';
  }
}

function toggleAccordion(headerEl) {
  const item = headerEl.closest('.accordion-item');
  if (item) {
    item.classList.toggle('open');
  }
}

function onSeismicPlinthChange() {
  const chk = document.getElementById('chk-seismic-plinth');
  const selPlinth = document.getElementById('sel-plinth');
  if (chk && chk.checked) {
    if (selPlinth.value === '200' || selPlinth.value === '0') {
      selPlinth.value = '100';
    }
  }
  updateProOptionsAvailability();
  render();
}

function onPlinthChange() {
  const selPlinth = document.getElementById('sel-plinth');
  const chk = document.getElementById('chk-seismic-plinth');
  if (selPlinth.value === '200' || selPlinth.value === '0') {
    if (chk) chk.checked = false;
  }
  updateProOptionsAvailability();
  render();
}

function onBasicDoorChange() {
  const basicDoor = document.getElementById('sel-basic-door');
  const proDoor = document.getElementById('sel-door-type');
  if (proDoor && basicDoor && proDoor.value !== basicDoor.value) {
    proDoor.value = basicDoor.value;
    onDoorTypeChange();
    return;
  }
  render();
}

function onDoorTypeChange() {
  const selDoor = document.getElementById('sel-door-type');
  const basicDoor = document.getElementById('sel-basic-door');
  if (selDoor && basicDoor && basicDoor.value !== selDoor.value) {
    basicDoor.value = selDoor.value;
  }
  if (selDoor && selDoor.value === 'none') {
    previewMode = 'inner';
    const btn = document.getElementById('preview-mode-toggle');
    if (btn) {
      btn.classList.add('is-inner');
      const titleText = 'Вид: Внутренний монтаж';
      btn.title = titleText;
      btn.setAttribute('aria-label', titleText);
    }
  }
  updateProOptionsAvailability();
  render();
}

function onSidesChange() {
  updateLineupVisibility();
  render();
}

function onCableEntryChange() {
  const selCable = document.getElementById('sel-cable-entry');
  const subGlands = document.getElementById('sub-cable-glands');
  if (subGlands) {
    subGlands.style.display = (selCable && selCable.value === 'gland') ? 'block' : 'none';
  }
  render();
}

function onDimensionChange() {
  updateBasicRailsAvailability();
  updateProOptionsAvailability();
  render();
}

// OptiMat A как ярус модульной системы
function onAcbToggle() {
  const chk = document.getElementById('chk-acb');
  const optBox = document.getElementById('acb-options');
  if (optBox) {
    optBox.style.display = chk?.checked ? 'block' : 'none';
  }

  const isChecked = chk?.checked;
  const acbH = parseInt(document.getElementById('sel-acb-height')?.value) || 600;

  if (isChecked) {
    const exists = modularTiers.some(t => t.type === 'acb');
    if (!exists) {
      const config = getConfig();
      const cap = window.OptiboxBom.getTierCapacity(config, DB);
      const used = modularTiers.reduce((sum, t) => sum + t.height, 0);
      if (cap.max && used + acbH > cap.max) {
        alert(`Отсек OptiMat A (${acbH} мм) не помещается: свободно ${Math.max(cap.max - used, 0)} мм.`);
        if (chk) chk.checked = false;
        if (optBox) optBox.style.display = 'none';
        renderTierList();
        updateModularHeightIndicator();
        render();
        return;
      }
      // Всегда ставим в самый низ стека (по умолчанию)
      modularTiers.push({
        id: nextTierId++,
        type: 'acb',
        height: acbH,
        name: `Отсек выключателя OptiMat A (${acbH} мм)`,
        badgeCls: 'tier-badge-acb'
      });
    }
  } else {
    modularTiers = modularTiers.filter(t => t.type !== 'acb');
  }

  renderTierList();
  updateModularHeightIndicator();
  updateProOptionsAvailability();
  render();
}

function onAcbHeightChange() {
  const sel = document.getElementById('sel-acb-height');
  const acbH = parseInt(sel?.value) || 600;
  const acbTier = modularTiers.find(t => t.type === 'acb');
  if (acbTier) {
    const config = getConfig();
    const cap = window.OptiboxBom.getTierCapacity(config, DB);
    const otherUsed = modularTiers.filter(t => t.type !== 'acb').reduce((sum, t) => sum + t.height, 0);
    if (cap.max && otherUsed + acbH > cap.max) {
      alert(`Отсек OptiMat A (${acbH} мм) не помещается: свободно ${Math.max(cap.max - otherUsed, 0)} мм.`);
      if (sel) sel.value = String(acbTier.height);
      return;
    }
    acbTier.height = acbH;
    acbTier.name = `Отсек выключателя OptiMat A (${acbH} мм)`;
  }
  renderTierList();
  updateModularHeightIndicator();
  render();
}

function updateAccessoryOptions() {
  const wEl = document.getElementById('sel-w');
  const w = parseInt(wEl?.value) || 800;
  const selCable = document.getElementById('sel-cable-entry');
  if (selCable) {
    const brush = selCable.querySelector('option[value="brush"]');
    const hasBrush = DB?.cable_and_service?.brush?.[w] !== undefined;
    if (brush) brush.disabled = !hasBrush;
    if (selCable.value === 'brush' && !hasBrush) selCable.value = 'standard';
  }

  const chkDoorRails = document.getElementById('chk-door-rails');
  const hasDoorRails = DB?.cable_and_service?.door_rails?.[w] !== undefined;
  if (chkDoorRails) {
    if (chkDoorRails.checked && !hasDoorRails) chkDoorRails.checked = false;
    chkDoorRails.disabled = !hasDoorRails;
    const label = chkDoorRails.closest('label');
    if (label) label.style.opacity = hasDoorRails ? '1' : '0.5';
  }

  const chkSeismic = document.getElementById('chk-seismic-plinth');
  if (chkSeismic && w === 300) {
    chkSeismic.checked = false;
    chkSeismic.disabled = true;
    const label = document.getElementById('lbl-seismic-plinth');
    if (label) label.style.opacity = '0.5';
  }
}

function updateProOptionsAvailability() {
  const wEl = document.getElementById('sel-w');
  const hEl = document.getElementById('sel-h');
  const dEl = document.getElementById('sel-d');
  if (!wEl || !hEl) return;
  const w = parseInt(wEl.value);
  const h = parseInt(hEl.value);
  const d = dEl ? parseInt(dEl.value) : 600;

  // Сейсмоусилители
  const chkAmp = document.getElementById('chk-seismic-amp');
  const lblAmp = document.getElementById('lbl-seismic-amp');
  if (chkAmp) {
    if (h === 2000) {
      chkAmp.disabled = false;
      if (lblAmp) lblAmp.style.opacity = '1';
    } else {
      chkAmp.checked = false;
      chkAmp.disabled = true;
      if (lblAmp) lblAmp.style.opacity = '0.5';
    }
  }

  // Сейсмоцоколь
  const selPlinth = document.getElementById('sel-plinth');
  const chkSeismicPlinth = document.getElementById('chk-seismic-plinth');
  const lblSeismicPlinth = document.getElementById('lbl-seismic-plinth');
  const optPlinth200 = selPlinth?.querySelector('option[value="200"]');

  if (selPlinth && chkSeismicPlinth) {
    if (chkSeismicPlinth.checked) {
      if (optPlinth200) optPlinth200.disabled = true;
      if (selPlinth.value === '200' || selPlinth.value === '0') {
        selPlinth.value = '100';
      }
    } else {
      if (optPlinth200) optPlinth200.disabled = (w === 300);
    }

    if (selPlinth.value === '200' || selPlinth.value === '0') {
      chkSeismicPlinth.checked = false;
      chkSeismicPlinth.disabled = true;
      if (lblSeismicPlinth) lblSeismicPlinth.style.opacity = '0.5';
    } else {
      chkSeismicPlinth.disabled = false;
      if (lblSeismicPlinth) lblSeismicPlinth.style.opacity = '1';
    }
  }

  // Двери
  const selDoor = document.getElementById('sel-door-type');
  if (selDoor) {
    const optSolid = selDoor.querySelector('option[value="solid"]');
    const optGlass = selDoor.querySelector('option[value="glass"]');
    const optPartGlass = selDoor.querySelector('option[value="part_glass"]');
    const optDouble = selDoor.querySelector('option[value="double"]');

    const hasGlass = (w !== 300 && w !== 1000 && w !== 1200) && (DB?.doors?.glass?.[w]?.[h] !== undefined);
    const hasPartGlass = DB?.doors?.part_glass?.[w]?.[h] !== undefined;
    const hasDouble = DB?.doors?.double?.[w]?.[h] !== undefined;

    if (w === 1200) {
      if (optSolid) optSolid.disabled = true;
      if (optGlass) optGlass.disabled = true;
      if (optPartGlass) optPartGlass.disabled = true;
      if (optDouble) optDouble.disabled = false;
      if (selDoor.value !== 'double' && selDoor.value !== 'none' && selDoor.value !== 'front_panels' && selDoor.value !== 'sectional') {
        selDoor.value = 'double';
      }
    } else {
      if (optSolid) optSolid.disabled = false;
      if (optGlass) optGlass.disabled = !hasGlass;
      if (optPartGlass) optPartGlass.disabled = !hasPartGlass;
      if (optDouble) optDouble.disabled = !hasDouble;

      if (selDoor.value === 'glass' && !hasGlass) selDoor.value = 'solid';
      if (selDoor.value === 'part_glass' && !hasPartGlass) selDoor.value = 'solid';
      if (selDoor.value === 'double' && !hasDouble) selDoor.value = 'solid';
    }

    selDoor.disabled = false;
  }

  // Ввод кабеля
  const selCable = document.getElementById('sel-cable-entry');
  if (selCable) {
    const optGland = selCable.querySelector('option[value="gland"]');
    const hasGland = DB?.cable_and_service?.gland_panel?.[w] !== undefined;
    if (optGland) optGland.disabled = !hasGland;
    if (selCable.value === 'gland' && !hasGland) selCable.value = 'standard';
  }

  // Карман для документов
  const selPocket = document.getElementById('sel-doc-pocket');
  if (selPocket) {
    const optMetal = selPocket.querySelector('option[value="metal"]');
    const hasMetal = DB?.cable_and_service?.pockets?.metal?.[w] !== undefined;
    if (optMetal) optMetal.disabled = !hasMetal;
    if (selPocket.value === 'metal' && !hasMetal) selPocket.value = 'none';
  }

  // Полка разделительная
  const chkShelf = document.getElementById('chk-divider-shelf');
  const lblShelf = document.getElementById('lbl-divider-shelf');
  const hasShelf = (w === 600 || w === 800) && DB?.divider_shelves?.[w]?.[d] !== undefined;
  if (chkShelf && lblShelf) {
    if (hasShelf) {
      lblShelf.style.display = 'flex';
      chkShelf.disabled = false;
    } else {
      chkShelf.checked = false;
      chkShelf.disabled = true;
      lblShelf.style.display = 'none';
    }
  }

  // Рейки шинодержателя
  const chkBusbar = document.getElementById('chk-busbar-rails');
  const lblBusbar = document.getElementById('lbl-busbar-rails');
  const hasBusbar = DB?.busbar_support_rails?.[d] !== undefined || DB?.busbar_support_rails?.rails?.[d] !== undefined;
  if (chkBusbar && lblBusbar) {
    if (hasBusbar) {
      lblBusbar.style.display = 'flex';
      chkBusbar.disabled = false;
    } else {
      chkBusbar.checked = false;
      chkBusbar.disabled = true;
      lblBusbar.style.display = 'none';
    }
  }

  // Отсек OptiMat A (ACB)
  const chkAcb = document.getElementById('chk-acb');
  const lblAcb = document.getElementById('lbl-acb');
  const acbHint = document.getElementById('acb-depth-hint');
  const acbOptBox = document.getElementById('acb-options');
  const selAcbH = document.getElementById('sel-acb-height');

  const isAcbAllowed = (w >= 600 && d >= 600 && h >= 1800);
  if (chkAcb) {
    if (isAcbAllowed) {
      chkAcb.disabled = false;
      if (lblAcb) lblAcb.style.opacity = '1';
      if (acbHint) acbHint.style.display = 'none';
      if (chkAcb.checked && acbOptBox) acbOptBox.style.display = 'block';
    } else {
      if (chkAcb.checked) {
        chkAcb.checked = false;
        modularTiers = modularTiers.filter(t => t.type !== 'acb');
        renderTierList();
      }
      chkAcb.disabled = true;
      if (lblAcb) lblAcb.style.opacity = '0.5';
      if (acbOptBox) acbOptBox.style.display = 'none';
      if (acbHint) acbHint.style.display = (w >= 600 && h >= 1800 && d < 600) ? 'block' : 'none';
    }
  }

  // Доступность высоты 450 мм у OptiMat A
  if (selAcbH) {
    const opt450 = selAcbH.querySelector('option[value="450"]');
    const has450 = (w === 600 || w === 800);
    if (opt450) {
      opt450.disabled = !has450;
      if (!has450 && selAcbH.value === '450') {
        selAcbH.value = '600';
      }
    }
  }

  updateFbDepthOptions();
  updateCableCompartmentOptions();
  updateAccessoryOptions();
  updateMountingOptionsAvailability();

  const selMount = document.getElementById('sel-mounting-type');
  const isModular = (selMount?.value || 'mp_2mm') === 'modular';
  const cableSel = document.getElementById('sel-cable-comp');
  const cableBefore = cableSel?.value;
  if (cableSel) {
    const cableAllowed = currentMode === 'pro' && isModular && !chkAcb?.checked;
    if (!cableAllowed) {
      cableSel.value = '0';
      cableSel.disabled = true;
    } else {
      cableSel.disabled = false;
    }
  }

  const effectiveWidth = window.OptiboxBom.getEffectiveWidth(getConfig());
  const dinAllowed = [600, 800, 1000].includes(effectiveWidth);
  ['btn-add-din150', 'btn-add-din200'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = !dinAllowed;
  });

  updateModularHeightIndicator();
  if (cableSel && cableSel.value !== cableBefore) render();
}

var modularTiers = [];
var nextTierId = 1;

function addModularTier(type, height) {
  const config = getConfig();
  const cap = window.OptiboxBom.getTierCapacity(config, DB);
  const maxUsefulH = cap.max || 0;
  const effectiveWidth = window.OptiboxBom.getEffectiveWidth(config);
  const isExternal = config.doorType === 'front_panels' || config.doorType === 'sectional';

  if ((type === 'din150' || type === 'din200') && ![600, 800, 1000].includes(effectiveWidth)) {
    alert('Комплекты DIN выпускаются только для ширины 600/800/1000 мм.');
    return;
  }

  let tierHeight = 0;
  let name = '';
  let badgeCls = '';

  if (type === 'din150') {
    tierHeight = 150;
    name = 'Комплект DIN 150 мм (окно)';
    badgeCls = 'tier-badge-din';
  } else if (type === 'din200') {
    tierHeight = 200;
    name = 'Комплект DIN 200 мм (окно, высокий)';
    badgeCls = 'tier-badge-din';
  } else if (type === 'plastron' || type === 'blind' || type === 'perf') {
    const selType = document.getElementById('sel-tier-plastron-type')?.value || 'blind';
    const plastronType = (type === 'blind' || type === 'perf') ? type : selType;
    const sel = document.getElementById('sel-tier-blind-h');
    tierHeight = parseInt(height || sel?.value) || 200;
    if (plastronType === 'perf') {
      type = 'perf';
      name = isExternal
        ? `Лицевая панель перфорированная ${tierHeight} мм`
        : `Пластрон перфорированный ${tierHeight} мм`;
      badgeCls = 'tier-badge-blind';
    } else {
      type = 'blind';
      name = isExternal
        ? `Лицевая панель глухая ${tierHeight} мм`
        : `Пластрон глухой ${tierHeight} мм`;
      badgeCls = 'tier-badge-blind';
    }
  } else if (type === 'sectional_door') {
    const sel = document.getElementById('sel-tier-sect-door-h');
    tierHeight = parseInt(height || sel?.value) || 200;
    name = `Секционная дверь ${tierHeight} мм`;
    badgeCls = 'tier-badge-din';
  } else if (type === 'partial_mp') {
    const sel = document.getElementById('sel-tier-partial-mp-h');
    tierHeight = parseInt(height || sel?.value) || 200;
    name = `Частичная монтажная плата ${tierHeight} мм`;
    badgeCls = 'tier-badge-mp';
  }

  const currentUsed = modularTiers.reduce((sum, t) => sum + t.height, 0);

  if (currentUsed + tierHeight > maxUsefulH) {
    const warnEl = document.getElementById('height-warning');
    if (warnEl) {
      warnEl.style.display = 'flex';
      warnEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Превышена высота стойки функционального блока`;
    }
    const barEl = document.getElementById('height-bar');
    if (barEl) barEl.classList.add('overflow');
    return;
  }

  const newTier = {
    id: nextTierId++,
    type,
    height: tierHeight,
    name,
    badgeCls
  };

  // Если OptiMat A в самом низу стека — добавляем новые пластроны над ним
  const acbIndex = modularTiers.findIndex(t => t.type === 'acb');
  if (acbIndex !== -1 && acbIndex === modularTiers.length - 1) {
    modularTiers.splice(acbIndex, 0, newTier);
  } else {
    modularTiers.push(newTier);
  }

  renderTierList();
  updateModularHeightIndicator();
  render();
  return newTier;
}

function addStandardBlock() {
  const height = parseInt(document.getElementById('sel-std-block-h')?.value) || 200;
  const purpose = document.getElementById('sel-std-block-purpose')?.value || 'panel';
  if (purpose === 'din150' || purpose === 'din200') {
    addModularTier(purpose);
    return;
  }
  const doorType = document.getElementById('sel-door-type')?.value || 'solid';
  const blockType = doorType === 'sectional' ? 'sectional_door' : 'blind';
  const tier = addModularTier(blockType, height);
  if (tier) {
    tier.name = purpose === 'free'
      ? `Свободное место ${height} мм (переднее закрытие)`
      : `Функциональный блок ${height} мм (${blockType === 'sectional_door' ? 'секционная дверь' : 'монтажная панель'})`;
    renderTierList();
    renderStandardBlockList();
  }
}

function renderStandardBlockList() {
  const list = document.getElementById('standard-block-list');
  if (!list) return;
  if (!modularTiers.length) {
    list.innerHTML = '<div class="standard-block-empty">Функциональные блоки не добавлены.</div>';
    return;
  }
  list.innerHTML = modularTiers.map((tier, index) => `
    <div class="standard-block-item">
      <span class="standard-block-item__name">${escapeHtml(tier.name)}</span>
      <span class="standard-block-item__h">${tier.height} мм</span>
      <div class="standard-block-item__actions">
        <button type="button" title="Выше" onclick="moveModularTier(${index}, -1)" ${index === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" title="Ниже" onclick="moveModularTier(${index}, 1)" ${index === modularTiers.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" title="Дублировать" onclick="duplicateModularTier(${tier.id})">⧉</button>
        <button type="button" title="Удалить" onclick="removeModularTier(${tier.id})">×</button>
      </div>
    </div>
  `).join('');
}

function removeModularTier(id) {
  const item = modularTiers.find(t => t.id === id);
  if (item && item.type === 'acb') {
    const chk = document.getElementById('chk-acb');
    if (chk) chk.checked = false;
    const optBox = document.getElementById('acb-options');
    if (optBox) optBox.style.display = 'none';
  }
  modularTiers = modularTiers.filter(t => t.id !== id);
  renderTierList();
  updateModularHeightIndicator();
  render();
}

function clearAllTiers() {
  const chk = document.getElementById('chk-acb');
  if (chk) chk.checked = false;
  const optBox = document.getElementById('acb-options');
  if (optBox) optBox.style.display = 'none';

  modularTiers = [];
  renderTierList();
  updateModularHeightIndicator();
  render();
}

function autoFillRemainingPlastrons() {
  const config = getConfig();
  const cap = window.OptiboxBom.getTierCapacity(config, DB);
  const maxUsefulH = cap.max || 0;
  const effectiveWidth = window.OptiboxBom.getEffectiveWidth(config);
  const isExternal = config.doorType === 'front_panels' || config.doorType === 'sectional';
  const currentUsed = modularTiers.reduce((sum, t) => sum + t.height, 0);
  const remaining = maxUsefulH - currentUsed;

  if (remaining <= 0) {
    const warnEl = document.getElementById('height-warning');
    if (warnEl) {
      warnEl.style.display = 'flex';
      warnEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Превышена высота стойки функционального блока`;
    }
    return;
  }

  const available = Object.keys(DB?.blind_plastrons?.[effectiveWidth] || {}).map(Number).sort((a, b) => b - a);
  if (!available.length) return;

  function solve(sizes) {
    const queue = [{ rem: remaining, items: [] }];
    const visited = new Set([remaining]);
    while (queue.length > 0) {
      const { rem, items } = queue.shift();
      if (rem === 0) return items;
      for (const sz of sizes) {
        if (sz <= rem && !visited.has(rem - sz)) {
          visited.add(rem - sz);
          queue.push({ rem: rem - sz, items: [...items, sz] });
        }
      }
    }
    return null;
  }

  let solution = solve([400, 300, 200, 150]);
  if (!solution) solution = solve(available);

  if (!solution) {
    alert(`Невозможно точно заполнить остаток ${remaining} мм (минимальный шаг пластрона 150 мм).`);
    return;
  }

  const sectional = config.doorType === 'sectional';
  for (const itemH of solution) {
    const blindTier = {
      id: nextTierId++,
      type: sectional ? 'sectional_door' : 'blind',
      height: itemH,
      name: sectional ? `Секционная дверь ${itemH} мм` : (isExternal ? `Лицевая панель глухая ${itemH} мм` : `Пластрон глухой ${itemH} мм`),
      badgeCls: sectional ? 'tier-badge-din' : 'tier-badge-blind'
    };

    const acbIndex = modularTiers.findIndex(t => t.type === 'acb');
    if (acbIndex !== -1 && acbIndex === modularTiers.length - 1) {
      modularTiers.splice(acbIndex, 0, blindTier);
    } else {
      modularTiers.push(blindTier);
    }
  }

  renderTierList();
  updateModularHeightIndicator();
  render();
}

let draggedTierIndex = null;

function moveModularTier(index, delta) {
  const targetIndex = index + delta;
  if (targetIndex < 0 || targetIndex >= modularTiers.length) return;
  const item = modularTiers.splice(index, 1)[0];
  modularTiers.splice(targetIndex, 0, item);
  renderTierList();
  render();
}

function duplicateModularTier(id) {
  const index = modularTiers.findIndex(t => t.id === id);
  if (index === -1) return;
  const tier = modularTiers[index];

  const config = getConfig();
  const cap = window.OptiboxBom.getTierCapacity(config, DB);
  const maxUsefulH = cap.max || 0;
  const currentUsed = modularTiers.reduce((sum, t) => sum + t.height, 0);

  if (currentUsed + tier.height > maxUsefulH) {
    alert('Недостаточно свободной высоты для дублирования яруса!');
    return;
  }

  const cloned = {
    id: nextTierId++,
    type: tier.type,
    height: tier.height,
    name: tier.name,
    badgeCls: tier.badgeCls
  };

  modularTiers.splice(index + 1, 0, cloned);
  renderTierList();
  updateModularHeightIndicator();
  render();
}

function renderTierList() {
  const listEl = document.getElementById('tier-stack-list');
  const clearBtn = document.getElementById('btn-clear-tiers');
  if (!listEl) return;

  if (clearBtn) {
    clearBtn.style.display = modularTiers.length > 0 ? 'inline' : 'none';
  }

  if (modularTiers.length === 0) {
    listEl.innerHTML = `<div class="tier-empty">Стек ярусов пуст. Добавьте ярусы кнопками выше или нажмите автозаполнение.</div>`;
    return;
  }

  listEl.innerHTML = modularTiers.map((t, index) => `
  <div class="tier-stack-item ${t.type === 'acb' ? 'is-acb-item' : ''}"
  draggable="true"
  data-index="${index}"
  ondragstart="onTierDragStart(event, ${index})"
  ondragover="onTierDragOver(event)"
  ondragleave="onTierDragLeave(event)"
  ondrop="onTierDrop(event, ${index})"
  ondragend="onTierDragEnd(event)">
  <div style="display: flex; align-items: center; gap: 0.45rem; min-width: 0; overflow: hidden;">
    <i class="fa-solid fa-grip-vertical tier-drag-handle" title="Потяните для изменения порядка"></i>
    <span class="tier-num-badge">#${index + 1}</span>
    <span class="tier-badge ${t.badgeCls}">${t.height} мм</span>
    <span class="tier-title" title="${t.name}">${t.type === 'acb' ? '<strong>' + t.name + '</strong>' : t.name}</span>
  </div>
  <div class="tier-actions">
    <button type="button" class="btn-tier-action" onclick="moveModularTier(${index}, -1)" title="Переместить выше" ${index === 0 ? 'disabled' : ''}>
      <i class="fa-solid fa-chevron-up"></i>
    </button>
    <button type="button" class="btn-tier-action" onclick="moveModularTier(${index}, 1)" title="Переместить ниже" ${index === modularTiers.length - 1 ? 'disabled' : ''}>
      <i class="fa-solid fa-chevron-down"></i>
    </button>
    <button type="button" class="btn-tier-action" onclick="duplicateModularTier(${t.id})" title="Клонировать ярус">
      <i class="fa-regular fa-clone"></i>
    </button>
    <button type="button" class="btn-tier-del" onclick="removeModularTier(${t.id})" title="Удалить ярус">
      <i class="fa-solid fa-xmark"></i>
    </button>
  </div>
  </div>
  `).join('');
}

function onTierDragStart(e, index) {
  draggedTierIndex = index;
  e.currentTarget.classList.add('is-dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', index);
}

function onTierDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  const target = e.currentTarget;
  const rect = target.getBoundingClientRect();
  const nextMid = rect.top + rect.height / 2;

  if (e.clientY < nextMid) {
    target.classList.add('drag-over-top');
    target.classList.remove('drag-over-bottom');
  } else {
    target.classList.add('drag-over-bottom');
    target.classList.remove('drag-over-top');
  }
}

function onTierDragLeave(e) {
  e.currentTarget.classList.remove('drag-over-top', 'drag-over-bottom');
}

function onTierDrop(e, targetIndex) {
  e.preventDefault();
  const target = e.currentTarget;
  target.classList.remove('drag-over-top', 'drag-over-bottom');

  if (draggedTierIndex === null || draggedTierIndex === targetIndex) return;

  const rect = target.getBoundingClientRect();
  const isTop = e.clientY < (rect.top + rect.height / 2);

  const movedItem = modularTiers.splice(draggedTierIndex, 1)[0];
  let newIndex = targetIndex;
  if (!isTop && draggedTierIndex < targetIndex) {
    // Вставка вниз
  } else if (!isTop && draggedTierIndex > targetIndex) {
    newIndex++;
  } else if (isTop && draggedTierIndex < targetIndex) {
    newIndex--;
  }

  modularTiers.splice(Math.max(0, newIndex), 0, movedItem);
  renderTierList();
  render();
}

function onTierDragEnd(e) {
  draggedTierIndex = null;
  document.querySelectorAll('.tier-stack-item').forEach(el => {
    el.classList.remove('is-dragging', 'drag-over-top', 'drag-over-bottom');
  });
}

function onMountingTypeChange() {
  const type = document.getElementById('sel-mounting-type')?.value || 'mp_2mm';

  const subMp = document.getElementById('sub-mp');
  const subModular = document.getElementById('sub-modular');

  if (subMp) subMp.style.display = (type === 'mp_2mm' || type === 'mp_3mm') ? 'block' : 'none';
  if (subModular) subModular.style.display = (type === 'modular') ? 'block' : 'none';
  if (type !== 'modular') closeTierDrawer();

  if (type === 'modular') {
    renderTierList();
    updateModularHeightIndicator();
  }

  render();
}

function updateModularHeightIndicator() {
  const config = getConfig();
  const cap = window.OptiboxBom.getTierCapacity(config, DB);
  const effectiveWidth = window.OptiboxBom.getEffectiveWidth(config);
  const used = modularTiers.reduce((sum, t) => sum + t.height, 0);
  const total = cap.max || 0;

  const textEl = document.getElementById('height-indicator-text');
  const barEl = document.getElementById('height-bar');
  const warnEl = document.getElementById('height-warning');
  const subtextEl = document.getElementById('height-subtext');

  const pct = total > 0 ? Math.round((used / total) * 100) : 0;
  if (textEl) {
    textEl.innerHTML = `<span>Занято: <strong>${used}</strong> из <strong>${total}</strong> мм</span><span>${pct}%</span>`;
  }
  if (subtextEl) {
    subtextEl.innerHTML = `(свободная высота: ${total} мм${cap.postHeight ? `, стойка ФБ: ${cap.postHeight} мм` : ''})`;
  }
  if (barEl) {
    barEl.style.width = `${Math.min(pct, 100)}%`;
    barEl.classList.toggle('overflow', used > total);
  }
  if (warnEl) {
    warnEl.style.display = used > total ? 'flex' : 'none';
    if (used > total) {
      warnEl.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> Превышена высота стойки функционального блока`;
    }
  }

  let modulesPerRow = 0;
  if (effectiveWidth === 600) modulesPerRow = 24;
  else if (effectiveWidth === 800) modulesPerRow = 35;
  else if (effectiveWidth === 1000) modulesPerRow = 46;

  const dinCount = modularTiers.filter(t => t.type === 'din150' || t.type === 'din200').length;
  const totalModules = dinCount * modulesPerRow;
  const capTextEl = document.getElementById('din-capacity-text');
  if (capTextEl) {
    capTextEl.innerText = `Суммарная емкость: ${totalModules} модулей`;
  }
  const summaryEl = document.getElementById('tier-summary-text');
  if (summaryEl) {
    summaryEl.innerText = `${modularTiers.length} · ${used} / ${total} мм`;
  }
}

var currentRightView = 'spec';

function setRightView(view) {
  currentRightView = view === 'preview' ? 'preview' : 'spec';
  const specCard = document.getElementById('spec-card');
  const previewCard = document.getElementById('preview-card');

  document.querySelectorAll('.view-tab').forEach(b => b.classList.remove('active'));
  const activeBtn = document.getElementById(`tab-view-${currentRightView}`);
  if (activeBtn) activeBtn.classList.add('active');

  if (specCard) specCard.style.display = currentRightView === 'spec' ? 'block' : 'none';
  if (previewCard) previewCard.style.display = currentRightView === 'preview' ? 'block' : 'none';
  document.body.classList.toggle('view-preview', currentRightView === 'preview');
}

function updateMountingOptionsAvailability() {
  const wEl = document.getElementById('sel-w');
  const hEl = document.getElementById('sel-h');
  const dEl = document.getElementById('sel-d');
  if (!wEl || !hEl) return;
  const w = parseInt(wEl.value);
  const h = parseInt(hEl.value);
  const d = dEl ? parseInt(dEl.value) : 600;
  const sel = document.getElementById('sel-mounting-type');
  if (!sel) return;

  const optMp2 = sel.querySelector('option[value="mp_2mm"]');
  const optMp3 = sel.querySelector('option[value="mp_3mm"]');
  const optMod = sel.querySelector('option[value="modular"]');

  const hasMp2 = w !== 300 && DB?.mounting_plates?.[`${h}x${w}`] !== undefined;
  const hasMp3 = DB?.internal_mounting?.mp_3mm?.[h]?.[w] !== undefined;
  const hasMod = [400, 600, 800, 1000, 1200].includes(w) && h >= 1800;

  // Базовый селект монтажа и доступность рейки / полки ACB
  updateBasicRailsAvailability();

  if (optMp2) optMp2.disabled = !hasMp2;
  if (optMp3) optMp3.disabled = !hasMp3;
  if (optMod) optMod.disabled = !hasMod;

  if (sel.value === 'mp_2mm' && !hasMp2) sel.value = 'none';
  if (sel.value === 'mp_3mm' && !hasMp3) sel.value = hasMp2 ? 'mp_2mm' : 'none';
  if (sel.value === 'modular' && !hasMod) sel.value = hasMp2 ? 'mp_2mm' : 'none';

  const isAcbChecked = document.getElementById('chk-acb')?.checked;
  const mpNotice = document.getElementById('mp-acb-notice');
  if (mpNotice) {
    mpNotice.style.display = (isAcbChecked && (sel.value === 'mp_2mm' || sel.value === 'mp_3mm')) ? 'block' : 'none';
  }

  onMountingTypeChange();
}

var currentSections = {
  base: [],
  mounting: [],
  plinth: [],
  accessories: [],
  sectioning: [],
  added: []
};

const SPEC_SECTION_ORDER = ['base', 'mounting', 'plinth', 'sectioning', 'added', 'accessories'];

let selectedBlocks = new Set();

function toggleBlockCheck(blockId) {
  if (selectedBlocks.has(blockId)) {
    selectedBlocks.delete(blockId);
  } else {
    selectedBlocks.add(blockId);
  }
  updateMultiSelectUI();
}

function updateMultiSelectUI() {
  const container = document.getElementById('spec-table-wrap');
  if (!container) return;
  const isMulti = selectedBlocks.size > 0;

  if (isMulti) {
    container.classList.add('multi-select-mode');
  } else {
    container.classList.remove('multi-select-mode');
  }

  ['base', 'mounting', 'plinth', 'accessories', 'sectioning', 'added'].forEach(id => {
    const btn = document.getElementById(`check-btn-${id}`);
    if (!btn) return;
    const isChecked = selectedBlocks.has(id);
    btn.classList.toggle('checked', isChecked);
    const icon = btn.querySelector('.check-icon');
    if (icon) icon.style.display = isChecked ? 'inline-block' : 'none';
  });

    const baseCopyBtn = document.getElementById('copy-btn-base');
    if (baseCopyBtn) {
      if (isMulti) {
        baseCopyBtn.title = `Скопировать выбранные блоки (${selectedBlocks.size})`;
      } else {
        baseCopyBtn.title = 'Скопировать каркас';
      }
    }
}

function onBlockCopyClick(blockId, ev) {
  const btn = ev?.currentTarget || ev?.target?.closest('button') || document.getElementById('copy-btn-' + blockId);
  if (selectedBlocks.size > 0) {
    copySelectedBlocks(btn);
  } else {
    copySection(blockId, btn);
  }
}

function formatQty(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 14) return `${n} штук`;
  if (mod10 === 1) return `${n} штука`;
  if (mod10 >= 2 && mod10 <= 4) return `${n} штуки`;
  return `${n} штук`;
}

function cabinetPositionLabel(cabinet, index) {
  const plinth = cabinet.plinth && cabinet.plinth !== '0'
    ? ` с цоколем ${cabinet.plinth} мм`
    : ' без цоколя';
  return `Панель${index + 1}. Шкаф ${cabinet.h}×${cabinet.w}×${cabinet.d} мм${plinth}`;
}

function formatOpreshLine(item, position) {
  const qty = parseInt(item.qty) || 1;
  return `${position}\t${item.name}\t${qty}\tОболочки\t${item.art}`;
}

function formatAssemblySpecItems(cabinets = lineupCabinets) {
  const lines = [];
  cabinets.forEach(cabinet => {
    const result = window.OptiboxBom.buildBom(cabinet, DB);
    const items = [];
    SPEC_SECTION_ORDER.forEach(section => {
      items.push(...(result.sections[section] || []));
    });
    if (!items.length) return;
    const order = Math.max(0, lineupCabinets.indexOf(cabinet));
    const position = cabinetPositionLabel(cabinet, order);
    items.forEach((item, index) => {
      lines.push(formatOpreshLine(item, index === 0 ? position : ''));
    });
  });
  return lines.join('\n');
}

function formatSpecItems(items) {
  if (!items || !items.length) return '';
  const isOpresh = document.getElementById('chk-opresh')?.checked;
  return items.map(i => {
    const qty = parseInt(i.qty) || 1;
    if (isOpresh) {
      // Формат ОПРЕШ: Наименование / Количество / Бренд / Артикул
      return `${i.name}\t${qty}\tОболочки\t${i.art}`;
    } else {
      // Стандартный формат: Наименование первым, затем Артикул
      if (qty > 1) {
        return `${i.name} (${formatQty(qty)})\t${i.art}`;
      }
      return `${i.name}\t${i.art}`;
    }
  }).join('\n');
}

function copySelectedBlocks(btn) {
  if (!selectedBlocks.size) return;

  const order = ['base', 'mounting', 'plinth', 'sectioning', 'added', 'accessories'];
  let allItems = [];
  order.forEach(id => {
    if (selectedBlocks.has(id) && currentSections[id]) {
      allItems.push(...currentSections[id]);
    }
  });

  if (!allItems.length) return;
  const text = formatSpecItems(allItems);
  doClipboardCopy(text, btn || document.getElementById('copy-btn-base'));
  resetMultiSelect();
}

function resetMultiSelect() {
  selectedBlocks.clear();
  updateMultiSelectUI();
}

function copySection(sectionKey, btn) {
  const items = currentSections[sectionKey];
  if (!items || !items.length) return;
  const text = formatSpecItems(items);
  doClipboardCopy(text, btn || document.getElementById('copy-btn-' + sectionKey));
}

function copyFullSpec(ev) {
  const btn = (ev instanceof HTMLElement) ? ev : (ev?.currentTarget || ev?.target?.closest('button') || document.getElementById('btn-main-copy'));
  const allItems = [
    ...currentSections.base,
    ...currentSections.mounting,
    ...currentSections.plinth,
    ...currentSections.sectioning,
    ...currentSections.added,
    ...currentSections.accessories
  ];
  if (!allItems.length) return;
  const isOpresh = !!document.getElementById('chk-opresh')?.checked;
  const useCabinetBlocks = isOpresh && specScope !== 'merged';
  const blockCabinets = (lineupCabinets.length > 1 && specScope === 'active')
    ? [lineupCabinets[activeCabinetIndex]]
    : lineupCabinets;
  const text = useCabinetBlocks ? formatAssemblySpecItems(blockCabinets) : formatSpecItems(allItems);
  if (!text) return;
  doClipboardCopy(text, btn);
}

function triggerCopyAnimation(btn) {
  if (!btn || btn.classList.contains('is-copied')) return;
  btn.classList.add('is-copied');
  const origHtml = btn.innerHTML;

  if (btn.classList.contains('btn-main') || btn.classList.contains('lineup-copy')) {
    btn.innerHTML = '<i class="fa-solid fa-check"></i> Скопировано!';
  } else {
    btn.innerHTML = '<i class="fa-solid fa-check"></i>';
  }

  setTimeout(() => {
    btn.classList.remove('is-copied');
    btn.innerHTML = origHtml;
  }, 1200);
}

function doClipboardCopy(text, btn) {
  const onDone = () => {
    if (btn) {
      triggerCopyAnimation(btn);
    } else {
      const active = document.activeElement?.closest('button');
      if (active) triggerCopyAnimation(active);
    }
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(onDone).catch(() => {
      fallbackCopy(text);
      onDone();
    });
  } else {
    fallbackCopy(text);
    onDone();
  }
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.top = '-9999px';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
  } catch (e) {}
  document.body.removeChild(ta);
}

function getConfig(options = {}) {
  const val = id => document.getElementById(id)?.value;
  const checked = id => !!document.getElementById(id)?.checked;
  const useProFields = currentMode === 'pro' || options.preservePro === true;
  const proVal = (id, fallback) => {
    if (!useProFields) return fallback;
    const v = val(id);
    return v === undefined || v === null || v === '' ? fallback : v;
  };
  const proInt = (id, fallback) => {
    if (!useProFields) return fallback;
    return parseInt(val(id)) || fallback;
  };
  const proChecked = id => (useProFields ? checked(id) : false);
  const h = parseInt(val('sel-h')) || 2000;
  const w = parseInt(val('sel-w')) || 800;
  const d = parseInt(val('sel-d')) || 600;
  const fbDepth = proInt('sel-fb-depth', window.OptiboxBom.defaultFbDepth(d));
  const lineup = val('sel-lineup') || 'single';
  const hasSides = currentMode === 'basic' ? checked('chk-sides') : lineup !== 'middle';
  return {
    mode: currentMode,
    h: h,
    w: w,
    d: d,
    plinth: val('sel-plinth') || '100',
    hasSides: hasSides,
    lineup: lineup,
    basicMounting: val('sel-basic-mounting') || 'mp',
    railProfile: val('sel-rail-profile') || '49',
    basicSideRailsQty: basicSideRailsQty,
    basicCrossRailsQty: basicCrossRailsQty,
    basicAcbShelf: checked('chk-basic-acb-shelf'),
    interMp: checked('chk-inter-mp'),
    interTransport: checked('chk-inter-transport'),
    doorType: useProFields ? (val('sel-door-type') || 'solid') : (val('sel-basic-door') || 'solid'),
    mountingType: proVal('sel-mounting-type', 'mp_2mm'),
    sectioningForm: proVal('sel-sectioning-form', '3a'),
    sectioningService: proVal('sel-sectioning-service', 'front'),
    compType: proVal('sel-comp-type', 'perf'),
    acb: proChecked('chk-acb'),
    acbHeight: proInt('sel-acb-height', 600),
    serviceSide: proVal('sel-service-side', 'front'),
    serviceCable: proInt('sel-service-cable', 400),
    fbDepth: fbDepth,
    cableWidth: proInt('sel-cable-comp', 0),
    secondCabinetDepth: proInt('sel-second-cabinet-depth', 0),
    busCabinetWidth: proInt('sel-bus-cabinet-width', 0),
    cableCabinetWidth: proInt('sel-cable-cabinet-width', 0),
    mpTraverses: proChecked('chk-mp-traverses'),
    seismicPlinth: proChecked('chk-seismic-plinth'),
    seismicAmp: proChecked('chk-seismic-amp'),
    dividerShelf: proChecked('chk-divider-shelf'),
    cableEntry: proVal('sel-cable-entry', 'standard'),
    glandType: proVal('sel-gland-type', '3'),
    cableTray: proChecked('chk-cable-tray'),
    emcRail: proChecked('chk-emc-rail'),
    busbarRails: proChecked('chk-busbar-rails'),
    peBus: proChecked('chk-pe-bus'),
    groundPoint: proChecked('chk-ground-point'),
    docPocket: proVal('sel-doc-pocket', 'none'),
    handle: proChecked('chk-handle'),
    limiter: proChecked('chk-limiter'),
    doorRails: proChecked('chk-door-rails'),
    tiers: useProFields ? modularTiers.map(t => ({ type: t.type, height: t.height })) : []
  };
}

function syncLineupHeights() {
  if (lineupCabinets.length <= 1) return;
  const h = parseInt(document.getElementById('sel-h')?.value) || 0;
  if (!h) return;
  lineupCabinets.forEach(cabinet => {
    if (cabinet) cabinet.h = h;
  });
}

function render() {
  if (!DB) return;

  if (!applyingCabinet) {
    if (!lineupCabinets.length) {
      lineupCabinets = [captureCabinetConfig()];
      activeCabinetIndex = 0;
    } else {
      lineupCabinets[activeCabinetIndex] = captureCabinetConfig();
    }
    syncLineupPositions();
    syncFormPosition();
    syncLineupHeights();
  }

  const config = getConfig();
  const result = window.OptiboxBom.buildBom(config, DB);
  const specLabel = document.getElementById('spec-cabinet-label');
  const scope = lineupCabinets.length > 1 ? (specScope || 'per-cabinet') : 'active';
  specScope = scope;
  const scopeSelect = document.getElementById('sel-spec-scope');
  if (scopeSelect) scopeSelect.value = scope;

  if (scope === 'merged') {
    const merged = buildMergedBom();
    currentSections = merged.sections;
    if (specLabel) specLabel.innerText = 'Вся сборка · сводная';
    renderConfigAlert(merged);
    renderSpecTable(merged);
  } else if (scope === 'per-cabinet') {
    const merged = buildMergedBom();
    currentSections = merged.sections;
    if (specLabel) specLabel.innerText = 'Вся сборка · по шкафам';
    renderConfigAlert(merged);
    renderPerCabinetSpecs();
  } else {
    currentSections = result.sections;
    if (specLabel) {
      specLabel.innerText = lineupCabinets.length > 1
        ? `Шкаф #${activeCabinetIndex + 1} · ${positionLabel(lineupCabinets[activeCabinetIndex]?.lineup)}`
        : '';
    }
    renderConfigAlert(result);
    renderSpecTable(result);
  }

  renderCabinetPreview(config, result);
  updateStatusBar(config, result);
  syncSpecActions();
  renderStandardBlockList();
  renderLineup();
  if (!applyingCabinet && lineupReady) saveLineup();
}

function isSectioningWarning(text) {
  return /^(4a:|4b:|Двустороннее обслуживание|Секционная дверь|Для двустороннего обслуживания|Для выбранной степени секционирования|Для части ярусов|Для яруса \d+ мм нет коммутационной|Для добавочного шкафа)/.test(text);
}

function renderSectioningNote(warnings) {
  const note = document.getElementById('sectioning-note');
  const badge = document.getElementById('nav-sectioning-badge');
  const header = document.getElementById('acc-sectioning-header');
  const has = warnings.length > 0;
  if (badge) badge.hidden = !has;
  if (header) header.classList.toggle('has-warning', has);
  if (!note) return;
  if (!has) {
    note.style.display = 'none';
    note.innerHTML = '';
    return;
  }
  note.style.display = 'block';
  note.innerHTML = `<div class="sectioning-note__title">Ручная проверка</div><ul>${warnings.map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul>`;
}

function renderConfigAlert(result) {
  const el = document.getElementById('config-alert');
  if (!el) return;
  const warnings = result.warnings || [];
  const isPro = currentMode === 'pro';
  const sectioning = isPro ? warnings.filter(isSectioningWarning) : [];
  const otherWarnings = warnings.filter(text => !isSectioningWarning(text));
  renderSectioningNote(sectioning);

  const items = [];
  (result.errors || []).forEach(text => items.push({ kind: 'error', text: text }));
  otherWarnings.forEach(text => items.push({ kind: 'warning', text: text }));
  if (!items.length) {
    el.style.display = 'none';
    el.innerHTML = '';
    return;
  }
  el.style.display = 'block';
  el.innerHTML = items.map(item => {
    const icon = item.kind === 'error' ? 'fa-circle-exclamation' : 'fa-triangle-exclamation';
    return `<div class="config-alert__item config-alert__item--${item.kind}"><i class="fa-solid ${icon}"></i><span>${escapeHtml(item.text)}</span></div>`;
  }).join('');
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function renderSpecTable(result) {
  const tbody = document.getElementById('spec-table-body');
  const tableWrap = document.getElementById('spec-table-wrap');
  const emptyEl = document.getElementById('spec-empty');
  const lineupSpecs = document.getElementById('lineup-specs');
  if (!tbody) return;
  if (lineupSpecs) lineupSpecs.style.display = 'none';
  tbody.innerHTML = '';

  const groups = [
    { id: 'base', title: 'каркас', cls: 'block-base', items: result.sections.base },
    { id: 'mounting', title: 'панели и плату', cls: 'block-mounting', items: result.sections.mounting },
    { id: 'plinth', title: 'цоколь', cls: 'block-plinth', items: result.sections.plinth },
    { id: 'sectioning', title: 'секционирование', cls: 'block-sectioning', items: result.sections.sectioning || [] },
    { id: 'added', title: 'добавочные шкафы', cls: 'block-added', items: result.sections.added || [] },
    { id: 'accessories', title: 'аксессуары', cls: 'block-accessories', items: result.sections.accessories }
  ];

  let totalItems = 0;
  let rowsHtml = '';
  groups.forEach(group => {
    if (!group.items.length) return;
    totalItems += group.items.length;
    group.items.forEach((item, index) => {
      const isFirstInBlock = index === 0;
      const startClass = isFirstInBlock ? ' block-start' : '';
      rowsHtml += `
      <tr class="${group.cls}${startClass}">
        <td>${escapeHtml(item.name)}</td>
        <td><span class="art-badge">${escapeHtml(item.art)}</span></td>
        <td class="qty-col${isFirstInBlock ? ' cell-with-actions' : ''}">
          <span>${item.qty}</span>
          ${isFirstInBlock ? `
            <div class="block-actions">
              <button type="button" class="btn-block-action btn-block-copy"
                id="copy-btn-${group.id}"
                title="Скопировать ${group.title}"
                onclick="onBlockCopyClick('${group.id}', event)">
                <i class="fa-regular fa-copy"></i>
              </button>
              <button type="button" class="btn-block-action btn-block-check"
                id="check-btn-${group.id}"
                title="Выбрать блок для копирования"
                onclick="toggleBlockCheck('${group.id}')">
                <i class="fa-solid fa-check check-icon"></i>
              </button>
            </div>
          ` : ''}
        </td>
      </tr>`;
    });
  });

  tbody.innerHTML = rowsHtml;
  const countEl = document.getElementById('items-count');
  if (countEl) countEl.innerText = `Позиций: ${totalItems}`;

  if (!totalItems) {
    if (tableWrap) tableWrap.style.display = 'none';
    if (emptyEl) {
      emptyEl.style.display = 'block';
      emptyEl.innerText = result.errors?.length
        ? result.errors[0]
        : `Типоразмер ${getConfig().h}x${getConfig().w}x${getConfig().d} отсутствует в каталоге OptiBox M`;
    }
  } else {
    if (tableWrap) tableWrap.style.display = '';
    if (emptyEl) emptyEl.style.display = 'none';
  }
  resetMultiSelect();
}

function syncSpecActions() {
  const src = document.getElementById('items-count');
  const count = (src?.innerText || '').replace(/[^0-9]/g, '') || '0';
  const positions = document.getElementById('lineup-positions');
  if (positions) positions.innerText = `${count} поз.`;
}

function updateStatusBar(config, result) {
  const dimEl = document.getElementById('status-dim');
  if (dimEl) {
    const plinthStr = (config.plinth && config.plinth !== '0') ? ` (+${config.plinth})` : '';
    dimEl.innerText = `${config.h}×${config.w}×${config.d}${plinthStr}`;
  }

  const heightEl = document.getElementById('status-height');
  const modEl = document.getElementById('status-modules');
  if (config.mode === 'pro') {
    if (config.mountingType === 'modular') {
      const cap = result.meta.capacity || {};
      const usedH = modularTiers.reduce((acc, t) => acc + t.height, 0);
      if (heightEl) heightEl.innerText = `${usedH} / ${cap.max ?? '—'} мм`;
      const perRow = result.meta.effectiveWidth === 600 ? 24 : result.meta.effectiveWidth === 800 ? 35 : result.meta.effectiveWidth === 1000 ? 46 : 0;
      const dinCount = modularTiers.filter(t => t.type === 'din150' || t.type === 'din200').length;
      if (modEl) modEl.innerText = perRow ? `${dinCount * perRow} мод.` : '—';
    } else if (config.mountingType === 'mp_2mm' || config.mountingType === 'mp_3mm') {
      if (heightEl) heightEl.innerText = (config.mountingType === 'mp_3mm') ? 'МП 3 мм' : 'Сплошная МП';
      if (modEl) modEl.innerText = '—';
    } else {
      if (heightEl) heightEl.innerText = 'Без монтажа';
      if (modEl) modEl.innerText = '—';
    }
  } else {
    if (config.basicMounting === 'mp') {
      if (heightEl) heightEl.innerText = (config.w === 300) ? '—' : 'Сплошная МП';
    } else if (config.basicMounting === 'rails') {
      const desc = [];
      if (config.basicAcbShelf) desc.push('Полка ACB');
      if (config.basicSideRailsQty) desc.push(`${config.basicSideRailsQty} бок.`);
      if (config.basicCrossRailsQty) desc.push(`${config.basicCrossRailsQty} попер.`);
      if (desc.length) desc.push(`(${config.railProfile} мм)`);
      if (heightEl) heightEl.innerText = desc.length ? desc.join(' ') : 'Рейки (0)';
    } else {
      if (heightEl) heightEl.innerText = 'Без монтажа';
    }
    if (modEl) modEl.innerText = '—';
  }
}


function captureCabinetConfig() {
  const config = getConfig({ preservePro: true });
  config.tiers = modularTiers.map(t => ({ ...t }));
  const existing = lineupCabinets[activeCabinetIndex];
  config.id = existing?.id || 'cab-' + (nextCabinetId++);
  config.name = existing?.name || 'Шкаф ' + (lineupCabinets.length + 1);
  return config;
}

function saveActiveCabinet() {
  if (!lineupCabinets.length) {
    lineupCabinets = [captureCabinetConfig()];
    activeCabinetIndex = 0;
    return;
  }
  lineupCabinets[activeCabinetIndex] = captureCabinetConfig();
}

function syncLineupPositions() {
  const n = lineupCabinets.length;
  lineupCabinets.forEach((cabinet, index) => {
    cabinet.name = 'Шкаф ' + (index + 1);
    if (n === 1) {
      cabinet.lineup = 'single';
      if (cabinet.mode === 'pro') cabinet.hasSides = true;
    } else {
      cabinet.lineup = index === 0 ? 'left' : index === n - 1 ? 'right' : 'middle';
      cabinet.hasSides = cabinet.lineup !== 'middle';
    }
  });
}

function syncFormPosition() {
  const cabinet = lineupCabinets[activeCabinetIndex];
  if (!cabinet) return;
  const lineup = document.getElementById('sel-lineup');
  if (lineup) lineup.value = cabinet.lineup || 'single';
  const sides = document.getElementById('chk-sides');
  if (sides) sides.checked = cabinet.hasSides !== false;
}

function positionLabel(lineup) {
  return { single: 'Одиночный', left: 'Левый', middle: 'Средний', right: 'Правый' }[lineup] || 'Одиночный';
}

function renderLineup() {
  const strip = document.getElementById('lineup-strip');
  const count = document.getElementById('lineup-count');
  if (!strip) return;
  const multi = lineupCabinets.length > 1;
  const scopeWrap = document.querySelector('.lineup-scope');
  const scopeSelect = document.getElementById('sel-spec-scope');
  if (scopeWrap) scopeWrap.style.display = multi ? 'inline-flex' : 'none';
  if (scopeSelect) {
    if (!multi) specScope = 'active';
    scopeSelect.value = specScope || 'per-cabinet';
  }
  if (count) {
    const n = lineupCabinets.length;
    const word = n % 10 === 1 && n % 100 !== 11 ? 'шкаф' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'шкафа' : 'шкафов');
    count.innerText = `${n} ${word}`;
  }
  strip.innerHTML = lineupCabinets.map((cabinet, index) => `
    <div class="lineup-item ${index === activeCabinetIndex ? 'is-active' : ''}"
      draggable="true"
      tabindex="0"
      role="button"
      aria-label="Шкаф ${index + 1}, ${positionLabel(cabinet.lineup)}"
      title="${escapeHtml(cabinet.name || ('Шкаф ' + (index + 1)))} — ${cabinet.h}×${cabinet.w}×${cabinet.d}"
      onclick="activateCabinet(${index})"
      onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activateCabinet(${index}); }"
      ondragstart="onLineupDragStart(event, ${index})"
      ondragover="onLineupDragOver(event)"
      ondrop="onLineupDrop(event, ${index})"
      ondragend="onLineupDragEnd(event)">
      <span class="lineup-num">#${index + 1}</span>
      <span class="lineup-dims">Ш ${cabinet.w}</span>
      <span class="lineup-pos">${positionLabel(cabinet.lineup)}</span>
      <button type="button" class="lineup-item__duplicate" title="Дублировать шкаф" aria-label="Дублировать шкаф ${index + 1}" onclick="duplicateCabinet(event, ${index})"><i class="fa-regular fa-clone"></i></button>
      ${lineupCabinets.length > 1 ? `<button type="button" class="lineup-item__remove" title="Удалить шкаф" aria-label="Удалить шкаф ${index + 1}" onclick="removeCabinet(event, ${index})">×</button>` : ''}
    </div>
  `).join('') + `
    <button type="button" class="lineup-add" onclick="addCabinet()" title="Добавить шкаф в сборку" aria-label="Добавить шкаф в сборку">+</button>
  `;
}

function activateCabinet(index) {
  if (index === activeCabinetIndex || !lineupCabinets[index]) return;
  saveActiveCabinet();
  activeCabinetIndex = index;
  syncLineupPositions();
  applyCabinet(lineupCabinets[activeCabinetIndex]);
}

function addCabinet() {
  if (lineupCabinets.length >= MAX_LINEUP) {
    flashLineupHint('Максимум ' + MAX_LINEUP + ' шкафов в одной сборке.');
    return;
  }
  saveActiveCabinet();
  const base = lineupCabinets[activeCabinetIndex] || captureCabinetConfig();
  const clone = JSON.parse(JSON.stringify(base));
  clone.id = 'cab-' + (nextCabinetId++);
  clone.name = 'Шкаф ' + (lineupCabinets.length + 1);
  lineupCabinets.push(clone);
  activeCabinetIndex = lineupCabinets.length - 1;
  specScope = 'per-cabinet';
  syncLineupPositions();
  applyCabinet(clone);
}

function duplicateCabinet(event, index) {
  if (event) event.stopPropagation();
  if (lineupCabinets.length >= MAX_LINEUP) {
    flashLineupHint('Максимум ' + MAX_LINEUP + ' шкафов в одной сборке.');
    return;
  }
  saveActiveCabinet();
  const source = lineupCabinets[index];
  if (!source) return;
  const clone = JSON.parse(JSON.stringify(source));
  clone.id = 'cab-' + (nextCabinetId++);
  clone.name = 'Шкаф ' + (lineupCabinets.length + 1);
  lineupCabinets.splice(index + 1, 0, clone);
  activeCabinetIndex = index + 1;
  specScope = 'per-cabinet';
  syncLineupPositions();
  applyCabinet(clone);
}

function removeCabinet(event, index) {
  if (event) event.stopPropagation();
  if (lineupCabinets.length <= 1) return;
  saveActiveCabinet();
  const activeId = lineupCabinets[activeCabinetIndex]?.id;
  lineupCabinets.splice(index, 1);
  let next = lineupCabinets.findIndex(c => c.id === activeId);
  if (next === -1) next = Math.min(activeCabinetIndex, lineupCabinets.length - 1);
  activeCabinetIndex = next;
  syncLineupPositions();
  applyCabinet(lineupCabinets[activeCabinetIndex]);
}

function onLineupDragStart(event, index) {
  lineupDragIndex = index;
  event.currentTarget.classList.add('is-dragging');
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', String(index));
}

function onLineupDragOver(event) {
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
}

function onLineupDrop(event, targetIndex) {
  event.preventDefault();
  if (lineupDragIndex === null) return;
  saveActiveCabinet();
  const activeId = lineupCabinets[activeCabinetIndex]?.id;
  const moved = lineupCabinets.splice(lineupDragIndex, 1)[0];
  lineupCabinets.splice(targetIndex, 0, moved);
  activeCabinetIndex = Math.max(0, lineupCabinets.findIndex(c => c.id === activeId));
  lineupDragIndex = null;
  syncLineupPositions();
  applyCabinet(lineupCabinets[activeCabinetIndex]);
}

function onLineupDragEnd() {
  lineupDragIndex = null;
  document.querySelectorAll('.lineup-item').forEach(el => el.classList.remove('is-dragging'));
  renderLineup();
}

function applyCabinet(cabinet) {
  if (!cabinet) return;
  applyingCabinet = true;
  try {
    applyModeUI(cabinet.mode || 'pro');

    const setValue = (id, value) => {
      const el = document.getElementById(id);
      if (el && value !== undefined && value !== null) el.value = String(value);
    };
    const setChecked = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.checked = !!value;
    };

    setValue('sel-w', cabinet.w || 800);
    updateDimensions();
    setValue('sel-h', cabinet.h || 2000);
    setValue('sel-d', cabinet.d || 600);
    setValue('sel-plinth', cabinet.plinth || '100');
    setValue('sel-basic-mounting', cabinet.basicMounting || 'mp');
    setValue('sel-rail-profile', cabinet.railProfile || '49');
    setChecked('chk-basic-acb-shelf', cabinet.basicAcbShelf);
    setChecked('chk-sides', cabinet.hasSides !== false);
    setChecked('chk-inter-mp', cabinet.interMp);
    setChecked('chk-inter-transport', cabinet.interTransport);
    setValue('sel-lineup', cabinet.lineup || 'single');
    setValue('sel-door-type', cabinet.doorType || 'solid');
    setValue('sel-basic-door', cabinet.doorType || 'solid');
    setValue('sel-mounting-type', cabinet.mountingType || 'mp_2mm');
    setValue('sel-sectioning-form', cabinet.sectioningForm || '3a');
    setValue('sel-sectioning-service', cabinet.sectioningService || 'front');
    setValue('sel-second-cabinet-depth', cabinet.secondCabinetDepth || 0);
    setValue('sel-bus-cabinet-width', cabinet.busCabinetWidth || 0);
    setValue('sel-cable-cabinet-width', cabinet.cableCabinetWidth || 0);
    setValue('sel-comp-type', cabinet.compType || 'perf');
    setChecked('chk-acb', cabinet.acb);
    setValue('sel-acb-height', cabinet.acbHeight || 600);
    setValue('sel-service-side', cabinet.serviceSide || 'front');
    updateServiceCableOptions();
    setValue('sel-service-cable', cabinet.serviceCable || 400);
    setChecked('chk-seismic-plinth', cabinet.seismicPlinth);
    setChecked('chk-seismic-amp', cabinet.seismicAmp);
    setChecked('chk-divider-shelf', cabinet.dividerShelf);
    setChecked('chk-mp-traverses', cabinet.mpTraverses);
    setValue('sel-cable-entry', cabinet.cableEntry || 'standard');
    setValue('sel-gland-type', cabinet.glandType || '3');
    setChecked('chk-cable-tray', cabinet.cableTray);
    setChecked('chk-emc-rail', cabinet.emcRail);
    setChecked('chk-busbar-rails', cabinet.busbarRails);
    setChecked('chk-pe-bus', cabinet.peBus);
    setChecked('chk-ground-point', cabinet.groundPoint);
    setValue('sel-doc-pocket', cabinet.docPocket || 'none');
    setChecked('chk-handle', cabinet.handle);
    setChecked('chk-limiter', cabinet.limiter);
    setChecked('chk-door-rails', cabinet.doorRails);

    basicSideRailsQty = Number(cabinet.basicSideRailsQty) || 0;
    basicCrossRailsQty = Number(cabinet.basicCrossRailsQty) || 0;
    const sideQtyEl = document.getElementById('basic-side-rails-qty');
    const crossQtyEl = document.getElementById('basic-cross-rails-qty');
    if (sideQtyEl) sideQtyEl.innerText = basicSideRailsQty;
    if (crossQtyEl) crossQtyEl.innerText = basicCrossRailsQty;

    modularTiers = (cabinet.tiers || []).map(tier => ({
      id: tier.id || nextTierId++,
      type: tier.type,
      height: tier.height,
      name: tier.name || '',
      badgeCls: tier.badgeCls || ''
    }));
    nextTierId = Math.max(nextTierId, ...modularTiers.map(t => t.id + 1), 1);

    updateFbDepthOptions();
    setValue('sel-fb-depth', cabinet.fbDepth || window.OptiboxBom.defaultFbDepth(cabinet.d || 600));
    updateCableCompartmentOptions();
    setValue('sel-cable-comp', cabinet.cableWidth || 0);
    const acbOptions = document.getElementById('acb-options');
    if (acbOptions) acbOptions.style.display = cabinet.acb ? 'block' : 'none';
    updateProOptionsAvailability();
    updateSectioningControls();
    updateSectioningDegreeNote();
    updateLineupVisibility();
    renderTierList();
  } finally {
    applyingCabinet = false;
  }
  render();
}


function onSpecScopeChange() {
  const sel = document.getElementById('sel-spec-scope');
  specScope = sel?.value || 'per-cabinet';
  render();
}

function buildMergedBom() {
  const sections = { base: [], mounting: [], plinth: [], accessories: [], sectioning: [], added: [] };
  const warnings = new Set();
  const errors = new Set();
  lineupCabinets.forEach(cabinet => {
    const result = window.OptiboxBom.buildBom(cabinet, DB);
    ['base', 'mounting', 'plinth', 'accessories', 'sectioning', 'added'].forEach(section => {
      window.OptiboxBom.mergeBomItems(sections[section], result.sections[section] || []);
    });
    (result.warnings || []).forEach(text => warnings.add(text));
    (result.errors || []).forEach(text => errors.add(text));
  });
  return {
    sections: sections,
    warnings: Array.from(warnings),
    errors: Array.from(errors),
    meta: {}
  };
}

function renderPerCabinetSpecs(result) {
  const container = document.getElementById('lineup-specs');
  const tableWrap = document.getElementById('spec-table-wrap');
  const emptyEl = document.getElementById('spec-empty');
  if (!container) return;
  if (tableWrap) tableWrap.style.display = 'none';
  if (emptyEl) emptyEl.style.display = 'none';
  container.style.display = 'block';

  const groups = [
    { id: 'base', title: 'Каркас', cls: 'block-base' },
    { id: 'mounting', title: 'Панели и платы', cls: 'block-mounting' },
    { id: 'plinth', title: 'Цоколь', cls: 'block-plinth' },
    { id: 'sectioning', title: 'Секционирование', cls: 'block-sectioning' },
    { id: 'added', title: 'Добавочные шкафы', cls: 'block-added' },
    { id: 'accessories', title: 'Аксессуары', cls: 'block-accessories' }
  ];

  let total = 0;
  let html = '';
  lineupCabinets.forEach((cabinet, index) => {
    const current = window.OptiboxBom.buildBom(cabinet, DB);
    let count = 0;
    let rows = '';
    groups.forEach(group => {
      const items = current.sections[group.id] || [];
      if (!items.length) return;
      rows += `<tr class="cabinet-spec__group"><td colspan="3">${group.title}</td></tr>`;
      items.forEach(item => {
        count++;
        total++;
        rows += `<tr class="${group.cls}"><td>${escapeHtml(item.name)}</td><td><span class="art-badge">${escapeHtml(item.art)}</span></td><td class="qty-col">${item.qty}</td></tr>`;
      });
    });
    if (!count) rows = '<tr><td colspan="3">Нет позиций</td></tr>';
    html += `
      <div class="cabinet-spec">
        <div class="cabinet-spec__head">
          <span>Шкаф #${index + 1} · ${positionLabel(cabinet.lineup)}</span>
          <span class="cabinet-spec__meta">Ш ${cabinet.w} · Г ${cabinet.d} мм · ${cabinet.mode === 'pro' ? 'продвинутый' : 'базовый'}</span>
        </div>
        <table><tbody>${rows}</tbody></table>
        <div class="cabinet-spec__total">Позиций: ${count}</div>
      </div>`;
  });
  container.innerHTML = html;
  const countEl = document.getElementById('items-count');
  if (countEl) countEl.innerText = `Позиций: ${total}`;
}

function saveLineup() {
  if (!lineupReady || !lineupCabinets.length) return;
  try {
    localStorage.setItem(LINEUP_KEY, JSON.stringify({
      version: 1,
      active: activeCabinetIndex,
      scope: specScope,
      cabinets: lineupCabinets
    }));
  } catch (e) {}
}

function loadLineup() {
  try {
    const raw = localStorage.getItem(LINEUP_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || !Array.isArray(saved.cabinets) || !saved.cabinets.length || saved.cabinets.length > MAX_LINEUP) return null;
    const cabinets = saved.cabinets.filter(c => c && c.h && c.w && c.d);
    if (!cabinets.length) return null;
    cabinets.forEach((cabinet, index) => {
      cabinet.id = cabinet.id || ('cab-' + (nextCabinetId++));
      cabinet.name = 'Шкаф ' + (index + 1);
      cabinet.tiers = Array.isArray(cabinet.tiers) ? cabinet.tiers : [];
    });
    const active = Math.min(Math.max(Number(saved.active) || 0, 0), cabinets.length - 1);
    const scope = ['per-cabinet', 'merged', 'active'].includes(saved.scope) ? saved.scope : 'per-cabinet';
    return { cabinets, active, scope };
  } catch (e) {
    return null;
  }
}

function flashLineupHint(text) {
  const el = document.getElementById('lineup-note');
  if (!el) return;
  const previous = el.dataset.previous || el.textContent;
  el.dataset.previous = previous;
  el.textContent = text;
  clearTimeout(window.__lineupHintTimer);
  window.__lineupHintTimer = setTimeout(() => {
    el.textContent = previous;
  }, 3500);
}

async function loadPrices() {
  if (PRICES) return PRICES;
  const res = await fetch('./prices.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  PRICES = await res.json();
  return PRICES;
}

function buildExportSheets(prices) {
  const groups = [
    ['base', 'Каркас'],
    ['mounting', 'Панели и платы'],
    ['plinth', 'Цоколь'],
    ['sectioning', 'Секционирование'],
    ['added', 'Добавочные шкафы'],
    ['accessories', 'Аксессуары']
  ];
  const summary = new Map();
  const cabinetSheets = [];
  let totalSum = 0;

  lineupCabinets.forEach((cabinet, index) => {
    const result = window.OptiboxBom.buildBom(cabinet, DB);
    const rows = [['Группа', 'Наименование', 'Артикул', 'Кол-во', 'Цена', 'Сумма']];
    let cabinetSum = 0;
    groups.forEach(([section, title]) => {
      (result.sections[section] || []).forEach(item => {
        const price = Number(prices?.[item.art]) || 0;
        const sum = price * item.qty;
        rows.push([title, item.name, item.art, item.qty, price, sum]);
        cabinetSum += sum;
        const key = item.art;
        if (!summary.has(key)) {
          summary.set(key, { group: title, name: item.name, art: item.art, qty: 0, price });
        }
        summary.get(key).qty += item.qty;
      });
    });
    rows.push(['', '', '', '', 'Итого', cabinetSum]);
    cabinetSheets.push({ name: `Шкаф ${index + 1}`, rows });
    totalSum += cabinetSum;
  });

  const summaryRows = [['Шкаф', 'Группа', 'Наименование', 'Артикул', 'Кол-во', 'Цена', 'Сумма']];
  for (const item of summary.values()) {
    summaryRows.push(['Сборка', item.group, item.name, item.art, item.qty, item.price, item.price * item.qty]);
  }
  summaryRows.push(['', '', '', '', '', 'Итого', totalSum]);
  return [{ name: 'Сводная', rows: summaryRows }, ...cabinetSheets];
}

async function exportLineupXlsx() {
  if (!window.OptiboxExport) {
    alert('Модуль экспорта не загружен.');
    return;
  }
  let prices;
  try {
    prices = await loadPrices();
  } catch (e) {
    alert('Не удалось загрузить цены для XLSX.');
    return;
  }
  const bytes = window.OptiboxExport.createXlsx(buildExportSheets(prices));
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `optibox-spec-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
