(() => {
  'use strict';

  const STORAGE_KEY = 'sakumakan-static-v1';
  const THEME_KEY = 'sakumakan-theme';
  const categories = {
    makan_wajib: { label: 'Makan', short: 'Makan', icon: 'bi-egg-fried', badge: 'cat-makan' },
    jajan: { label: 'Jajan & Ngopi', short: 'Jajan', icon: 'bi-cup-hot', badge: 'cat-jajan' },
    dapur: { label: 'Kebutuhan Dapur', short: 'Dapur', icon: 'bi-basket2', badge: 'cat-dapur' },
    ongkos: { label: 'Ongkos', short: 'Ongkos', icon: 'bi-bus-front', badge: 'cat-ongkos' },
  };
  window.SakuTheme = {
    getChartColors() {
      const styles = getComputedStyle(document.documentElement);
      const read = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
      return {
        grid: read('--chart-grid', '#f1f5f9'),
        tick: read('--chart-tick', '#64748b'),
        normalLine: read('--chart-normal-line', '#64748b'),
        budgetBar: read('--chart-budget-bar', '#cbd5e1'),
        spentBar: read('--chart-spent-bar', '#2563eb'),
      };
    },
  };
  const app = document.getElementById('app');
  const toastContainer = document.getElementById('toastContainer');
  let state;
  let currentPage = 'dashboard';
  let dailyChart;
  let archiveChart;
  let editModal;
  let filters = { category: 'all', scope: 'all' };

  const todayISO = () => new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const dateFromISO = (value) => {
    const [year, month, day] = value.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day));
  };

  const dateToISO = (date) => [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-');

  const addDays = (value, count) => {
    const date = dateFromISO(value);
    date.setUTCDate(date.getUTCDate() + count);
    return dateToISO(date);
  };

  const daysBetween = (start, end) => Math.round((dateFromISO(end) - dateFromISO(start)) / 86400000);
  const floorTo500 = (value) => Math.floor((Number(value) + 1e-9) / 500) * 500;
  const money = (value) => {
    const number = Math.round(Number(value) || 0);
    return `${number < 0 ? '-Rp ' : 'Rp '}${Math.abs(number).toLocaleString('id-ID')}`;
  };
  const numberValue = (value) => {
    const digits = String(value ?? '').replace(/\D/g, '');
    return digits ? Number(digits) : 0;
  };
  const formatInput = (value) => {
    const digits = String(value ?? '').replace(/\D/g, '');
    return digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : '';
  };
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
  const safeCategory = (key) => categories[key] ? key : 'makan_wajib';
  const labelDate = (value, withYear = true, weekday = false) => {
    const date = dateFromISO(value);
    const options = { day: 'numeric', month: 'short', timeZone: 'UTC' };
    if (withYear) options.year = 'numeric';
    if (weekday) options.weekday = 'long';
    return new Intl.DateTimeFormat('id-ID', options).format(date);
  };

  function defaultState() {
    const today = todayISO();
    const settings = {
      defaultBudget: 1500000,
      warningThreshold: 80,
    };
    const bounds = cycleBounds(1, today);
    return {
      version: 1,
      settings,
      simulation: {
        mealsPerDay: 3,
        avgMealCost: 15000,
        daysCount: 30,
        snackWeekly: 50000,
        kitchenItems: [
          { name: 'Galon air isi ulang (4x)', amount: 28000 },
          { name: 'Gas LPG 3kg', amount: 22000 },
          { name: 'Beras / mie / bumbu dasar', amount: 100000 },
        ],
      },
      cycles: [{
        id: makeId(),
        label: bounds.label,
        startDate: bounds.startDate,
        endDate: bounds.endDate,
        budget: settings.defaultBudget,
        status: 'active',
      }],
      transactions: [],
    };
  }

  function makeId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function cycleBounds(paydayDate, reference) {
    const ref = dateFromISO(reference);
    const year = ref.getUTCFullYear();
    const month = ref.getUTCMonth();
    const day = ref.getUTCDate();
    const maxDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    const currentPayday = Math.min(Math.max(1, Number(paydayDate) || 1), maxDay(year, month));
    let start;
    let end;

    if (day >= currentPayday) {
      start = dateToISO(new Date(Date.UTC(year, month, currentPayday)));
      const nextMonth = new Date(Date.UTC(year, month + 1, 1));
      const nextDay = Math.min(Number(paydayDate), maxDay(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth()));
      end = addDays(dateToISO(new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth(), nextDay))), -1);
    } else {
      const previousMonth = new Date(Date.UTC(year, month - 1, 1));
      const previousDay = Math.min(Number(paydayDate), maxDay(previousMonth.getUTCFullYear(), previousMonth.getUTCMonth()));
      start = dateToISO(new Date(Date.UTC(previousMonth.getUTCFullYear(), previousMonth.getUTCMonth(), previousDay)));
      end = addDays(dateToISO(new Date(Date.UTC(year, month, currentPayday))), -1);
    }

    return { startDate: start, endDate: end, label: cycleLabel(start, end) };
  }

  function cycleLabel(start, end) {
    const startDate = dateFromISO(start);
    const endDate = dateFromISO(end);
    if (start.slice(0, 7) === end.slice(0, 7)
      && startDate.getUTCDate() === 1
      && endDate.getUTCDate() === new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth() + 1, 0)).getUTCDate()) {
      return new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(startDate);
    }
    return `${labelDate(start, start.slice(0, 4) !== end.slice(0, 4))} – ${labelDate(end)}`;
  }

  function validateState(value) {
    return value && value.version === 1
      && value.settings && Number.isFinite(Number(value.settings.defaultBudget))
      && Array.isArray(value.cycles) && value.cycles.length > 0
      && value.cycles.every((cycle) => cycle.id && cycle.startDate && cycle.endDate && Number.isFinite(Number(cycle.budget)))
      && value.cycles.filter((cycle) => cycle.status === 'active').length === 1
      && Array.isArray(value.transactions) && value.transactions.every((transaction) => transaction.id && transaction.cycleId)
      && value.simulation && Array.isArray(value.simulation.kitchenItems);
  }

  function loadState() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      renderFatal(`Browser tidak mengizinkan penyimpanan lokal: ${error.message}`);
      return null;
    }
    if (raw === null) {
      const initial = defaultState();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
      } catch (error) {
        renderFatal(`Data awal tidak dapat disimpan di browser: ${error.message}`);
        return null;
      }
      return initial;
    }
    try {
      const parsed = JSON.parse(raw);
      if (!validateState(parsed)) throw new Error('Struktur data tidak sesuai versi aplikasi.');
      return parsed;
    } catch (error) {
      renderFatal(`Data tersimpan tidak dapat dibaca. Data tidak diubah. Detail: ${error.message}`);
      return null;
    }
  }

  function renderFatal(message) {
    app.innerHTML = `<section class="alert alert-danger rounded-4 mt-4"><h1 class="h5 fw-bold">Aplikasi tidak dapat memuat data</h1><p class="mb-0">${escapeHtml(message)}</p></section>`;
  }

  function notify(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast align-items-center border-0 text-bg-${type}`;
    toast.setAttribute('role', 'status');
    toast.innerHTML = `<div class="d-flex"><div class="toast-body"></div><button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Tutup"></button></div>`;
    toast.querySelector('.toast-body').textContent = message;
    toastContainer.appendChild(toast);
    if (window.bootstrap && window.bootstrap.Toast) {
      const instance = new window.bootstrap.Toast(toast, { delay: 4000 });
      toast.addEventListener('hidden.bs.toast', () => toast.remove(), { once: true });
      instance.show();
    } else {
      toast.classList.add('show');
      window.setTimeout(() => toast.remove(), 4000);
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function commit(mutator, successMessage) {
    const previous = JSON.parse(JSON.stringify(state));
    try {
      mutator();
      pruneHistory();
      saveState();
      render();
      if (successMessage) notify(successMessage);
    } catch (error) {
      state = previous;
      render();
      notify(`Perubahan tidak tersimpan: ${error.message}`, 'danger');
    }
  }

  function pruneHistory() {
    if (state.cycles.length > 3) {
      const retained = new Set(state.cycles.slice(-3).map((cycle) => cycle.id));
      state.cycles = state.cycles.slice(-3);
      state.transactions = state.transactions.filter((transaction) => retained.has(transaction.cycleId));
    }
    const active = state.cycles.filter((cycle) => cycle.status === 'active');
    if (active.length > 1) {
      active.slice(0, -1).forEach((cycle) => { cycle.status = 'archived'; });
    }
  }

  function activeCycle() {
    return state.cycles.find((cycle) => cycle.status === 'active') || state.cycles[state.cycles.length - 1];
  }

  function cycleTransactions(cycleId) {
    return state.transactions.filter((transaction) => transaction.cycleId === cycleId);
  }

  function summarize(cycle) {
    const transactions = cycleTransactions(cycle.id);
    const today = todayISO();
    const result = { before: 0, today: 0, future: 0, total: 0, categories: { makan_wajib: 0, jajan: 0, dapur: 0, ongkos: 0 } };
    transactions.forEach((transaction) => {
      const amount = Number(transaction.amount) || 0;
      result.total += amount;
      result.categories[safeCategory(transaction.category)] += amount;
      if (transaction.date < today) result.before += amount;
      else if (transaction.date === today) result.today += amount;
      else result.future += amount;
    });
    return result;
  }

  function metrics(cycle) {
    const summary = summarize(cycle);
    const today = todayISO();
    const totalDays = Math.max(1, daysBetween(cycle.startDate, cycle.endDate) + 1);
    const beforeCycle = today < cycle.startDate;
    const afterCycle = today > cycle.endDate;
    const elapsed = beforeCycle ? 0 : (afterCycle ? totalDays : Math.max(0, daysBetween(cycle.startDate, today)));
    const remainingDays = beforeCycle ? totalDays : (afterCycle ? 0 : Math.max(1, daysBetween(today, cycle.endDate) + 1));
    const afterToday = Math.max(0, remainingDays - (remainingDays > 0 ? 1 : 0));
    const budget = Number(cycle.budget) || 0;
    const remainingCycle = budget - summary.total;
    const normalDaily = floorTo500(budget / totalDays);
    const realtimeRaw = remainingDays > 0 ? floorTo500((budget - summary.before) / remainingDays) : floorTo500(budget - summary.before);
    const remainingToday = floorTo500(realtimeRaw - summary.today);
    const tomorrowRaw = afterToday > 0 ? floorTo500(remainingCycle / afterToday) : floorTo500(remainingCycle);
    const todayPct = realtimeRaw > 0 ? summary.today / realtimeRaw * 100 : (summary.today > 0 ? 100 : 0);
    let status = 'safe';
    let statusLabel = 'Aman';
    let statusMessage = 'Pengeluaran masih aman. Lanjutkan!';
    if (afterCycle) {
      status = remainingCycle < 0 ? 'danger' : 'warning';
      statusLabel = remainingCycle < 0 ? 'Periode lewat, uang kurang' : 'Periode selesai';
      statusMessage = 'Tanggal periode ini sudah lewat. Atur tanggal dan uang saku untuk periode berikutnya di Pengaturan.';
    } else if (remainingCycle <= 0 || realtimeRaw <= 0 || remainingToday < 0) {
      status = 'danger';
      statusLabel = remainingCycle < 0 ? 'Uang saku terlewati' : 'Uang saku habis';
      statusMessage = remainingCycle < 0
        ? `Pengeluaran lebih besar ${money(Math.abs(remainingCycle))} dari uang saku.`
        : 'Batas belanja hari ini sudah habis. Kalau bisa, jangan belanja lagi hari ini.';
    } else if (normalDaily > 0 && realtimeRaw < normalDaily * 0.7) {
      status = 'danger';
      statusLabel = 'Uang perlu dihemat';
      statusMessage = 'Uang yang bisa dipakai hari ini berkurang. Utamakan kebutuhan penting.';
    } else if (todayPct >= Number(state.settings.warningThreshold)) {
      status = 'warning';
      statusLabel = 'Hati-hati';
      statusMessage = `Pengeluaran hari ini sudah mencapai ${Math.round(todayPct)}% dari batas belanja hari ini.`;
    } else if (normalDaily > 0 && realtimeRaw < normalDaily * 0.9) {
      status = 'warning';
      statusLabel = 'Hati-hati';
      statusMessage = 'Uang per hari sedikit berkurang. Coba kurangi belanja.';
    }
    return {
      ...summary, totalDays, elapsed, remainingDays, afterToday, budget, remainingCycle,
      normalDaily, realtimeRaw, remainingToday, tomorrowRaw, todayPct,
      cyclePct: budget > 0 ? summary.total / budget * 100 : 0,
      status, statusLabel, statusMessage, afterCycle,
    };
  }

  function progress(value, total) {
    return total > 0 ? Math.max(0, Math.min(100, value / total * 100)) : 0;
  }

  function categorySelect(selected = 'makan_wajib', name = 'category', id = '') {
    return `<select class="form-select" name="${escapeHtml(name)}" ${id ? `id="${escapeHtml(id)}"` : ''} required>${Object.entries(categories).map(([key, item]) => `<option value="${key}" ${key === selected ? 'selected' : ''}>${item.label}</option>`).join('')}</select>`;
  }

  function categoryPill(key) {
    const category = categories[safeCategory(key)];
    return `<span class="cat-badge ${category.badge}">${category.short}</span>`;
  }

  function renderDashboard() {
    const cycle = activeCycle();
    const data = metrics(cycle);
    const today = todayISO();
    let transactions = cycleTransactions(cycle.id).slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    transactions = transactions.filter((transaction) => {
      const categoryMatches = filters.category === 'all' || transaction.category === filters.category;
      const scopeMatches = filters.scope === 'all'
        || (filters.scope === 'today' && transaction.date === today)
        || (filters.scope === 'before' && transaction.date < today);
      return categoryMatches && scopeMatches;
    }).slice(0, 100);
    const catCards = Object.entries(categories).map(([key, category]) => {
      const amount = data.categories[key];
      const pct = data.total > 0 ? amount / data.total * 100 : 0;
      return `<div class="col-6 col-md-3"><div class="p-2 rounded-3 cat-surface-${key}"><div class="small fw-semibold text-truncate cat-label-${key}" style="font-size:11px"><i class="bi ${category.icon} me-1"></i>${category.short}</div><div class="fw-bold small num-tabular text-dark">${money(amount)}</div><div class="text-secondary" style="font-size:10px">${Math.round(pct)}% dari total</div></div></div>`;
    }).join('');
    const txRows = transactions.length ? transactions.map((transaction) => {
      const category = categories[safeCategory(transaction.category)];
      const note = transaction.note || category.label;
      return `<article class="tx-item d-flex align-items-center gap-3">
        <div class="tx-icon-wrap cat-surface-${safeCategory(transaction.category)}"><i class="bi ${category.icon}"></i></div>
        <div class="flex-grow-1 min-w-0"><div class="d-flex flex-wrap align-items-center gap-2"><span class="fw-semibold text-dark text-truncate">${escapeHtml(note)}</span>${categoryPill(transaction.category)}${transaction.date === today ? '<span class="badge rounded-pill bg-primary-subtle text-primary" style="font-size:10px">Hari ini</span>' : ''}</div>
        <div class="small text-secondary mt-1">${escapeHtml(labelDate(transaction.date, true, true))}</div></div>
        <div class="text-end flex-shrink-0"><div class="fw-bold text-dark num-tabular">${money(transaction.amount)}</div>
        <div class="d-inline-flex gap-1 mt-1"><button type="button" class="btn btn-sm btn-light border-0 text-secondary py-0 px-1" data-action="edit-transaction" data-id="${escapeHtml(transaction.id)}" title="Edit"><i class="bi bi-pencil"></i></button><button type="button" class="btn btn-sm btn-light border-0 text-danger py-0 px-1" data-action="delete-transaction" data-id="${escapeHtml(transaction.id)}" title="Hapus"><i class="bi bi-trash3"></i></button></div></div>
      </article>`;
    }).join('') : `<div class="empty-state"><i class="bi bi-receipt d-block mb-2"></i><div class="fw-semibold text-dark mb-1">Belum ada catatan pengeluaran</div><div class="small">Tambahkan pengeluaran supaya sisa uang saku terlihat.</div></div>`;
    const calloutClass = `status-${data.status}`;
    const cycleLabel = `${labelDate(cycle.startDate)} – ${labelDate(cycle.endDate)}`;
    const warningThresholdText = `${state.settings.warningThreshold}%`;

    app.innerHTML = `
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3">
        <div><div class="text-secondary small fw-semibold mb-1">Periode Sekarang · ${escapeHtml(cycle.label)}</div><h1 class="h4 fw-bold mb-0">Halo, Anak Kost</h1><div class="small text-secondary">${cycleLabel}</div></div>
        <div class="d-flex align-items-center gap-2"><a href="#simulasi" class="btn btn-sm btn-outline-secondary rounded-pill px-3 fw-semibold"><i class="bi bi-calculator me-1"></i>Hitung Rencana</a><a href="#pengaturan" class="btn btn-sm btn-light border rounded-pill px-3 fw-semibold"><i class="bi bi-sliders me-1"></i>Atur Tanggal</a></div>
      </div>
      <section class="hero-status status-${data.status} shadow-sm p-3 p-md-4 mb-4">
        <div class="row g-4 align-items-center">
          <div class="col-lg-6">
            <div class="d-flex flex-wrap align-items-center gap-2 mb-2"><span class="status-badge status-${data.status}"><i class="bi bi-shield-check"></i>${data.statusLabel}</span><span class="badge rounded-pill text-bg-light border text-secondary fw-semibold px-2 py-1">${data.afterCycle ? 'Periode selesai' : `Sisa ${data.remainingDays} hari (termasuk hari ini)`}</span></div>
            <div class="text-secondary small fw-semibold mt-2">${data.remainingToday < 0 ? 'Kelebihan Belanja Hari Ini' : 'Sisa Batas Belanja Hari Ini'}</div>
            <div class="big-figure mb-2 ${data.remainingToday < 0 ? 'text-danger' : 'text-dark'}">${money(data.remainingToday)}</div>
            <div class="d-flex justify-content-between small text-secondary fw-medium mb-1"><span>Sudah dibelanjakan hari ini: <strong class="text-dark">${money(data.today)}</strong></span><span>${data.realtimeRaw > 0 ? `${Math.round(data.todayPct)}% dari ${money(data.realtimeRaw)}` : 'Batas hari ini habis'}</span></div>
            <div class="progress progress-thin mb-3"><div class="progress-bar ${data.status === 'danger' ? 'bg-danger' : data.status === 'warning' ? 'bg-warning' : 'bg-success'}" style="width:${progress(data.today, data.realtimeRaw)}%"></div></div>
            <div class="status-callout ${calloutClass}"><i class="bi bi-info-circle fs-6 flex-shrink-0 mt-1"></i><div>${escapeHtml(data.statusMessage)}</div></div>
          </div>
          <div class="col-lg-6"><div class="row g-2 g-md-3">
            <div class="col-6"><div class="metric-tile"><div class="metric-label">Rata-rata Uang per Hari</div><div class="metric-value">${money(data.normalDaily)}</div><div class="small text-secondary mt-1" style="font-size:11px">${money(data.budget)} dibagi ${data.totalDays} hari</div></div></div>
            <div class="col-6"><div class="metric-tile"><div class="metric-label">Batas Belanja Hari Ini</div><div class="metric-value text-primary">${money(data.realtimeRaw)}</div><div class="small text-secondary mt-1" style="font-size:11px">Sisa uang dibagi hari yang tersisa</div></div></div>
            <div class="col-6"><div class="metric-tile"><div class="metric-label">Sudah Dipakai Sebelum Hari Ini</div><div class="metric-value">${money(data.before)}</div><div class="small text-secondary mt-1" style="font-size:11px">Sampai kemarin (${data.elapsed} hari)</div></div></div>
            <div class="col-6"><div class="metric-tile"><div class="metric-label">Pengeluaran Hari Ini</div><div class="metric-value">${money(data.today)}</div><div class="small text-secondary mt-1" style="font-size:11px">${escapeHtml(labelDate(today, true, true))}</div></div></div>
            <div class="col-6"><div class="metric-tile"><div class="metric-label">Sisa Uang Periode Ini</div><div class="metric-value ${data.remainingCycle < 0 ? 'text-danger' : ''}">${money(data.remainingCycle)}</div><div class="small text-secondary mt-1" style="font-size:11px">${Math.round(data.cyclePct)}% sudah dipakai</div></div></div>
            <div class="col-6"><div class="metric-tile"><div class="metric-label">Perkiraan Uang per Hari Mulai Besok</div><div class="metric-value">${money(data.tomorrowRaw)}</div><div class="small text-secondary mt-1" style="font-size:11px">${data.afterToday > 0 ? `Kalau hari ini tidak belanja lagi · ${data.afterToday} hari` : 'Besok periode ini selesai'}</div></div></div>
          </div></div>
        </div>
        ${data.future ? `<div class="mt-3 pt-2 border-top small text-secondary"><i class="bi bi-info-circle me-1"></i>Belanja yang direncanakan nanti (${money(data.future)}) sudah mengurangi sisa uang periode ini.</div>` : ''}
      </section>
      <div class="row g-4 mb-4">
        <div class="col-lg-5"><section class="card-clean p-3 p-md-4 h-100"><div class="d-flex align-items-center justify-content-between mb-3"><h2 class="h6 fw-bold mb-0"><i class="bi bi-plus-circle-fill text-primary me-2"></i>Catat Pengeluaran</h2><span class="small text-secondary">Semua kategori dari uang yang sama</span></div>
          <form id="transactionForm" autocomplete="off">
            <div class="mb-3"><label for="txCategory" class="form-label small fw-semibold text-secondary">Kategori</label>${categorySelect('makan_wajib', 'category', 'txCategory')}</div>
            <div class="mb-2"><label for="txAmount" class="form-label small fw-semibold text-secondary">Nominal</label><div class="input-group input-group-lg"><span class="input-group-text">Rp</span><input type="text" inputmode="numeric" class="form-control fw-bold num-tabular" id="txAmount" name="amount" placeholder="15.000" required></div></div>
            <div class="d-flex flex-wrap gap-1 mb-3">${[10000, 15000, 20000, 25000, 50000].map((amount) => `<button type="button" class="quick-chip" data-action="quick-amount" data-amount="${amount}">${amount / 1000}rb</button>`).join('')}</div>
            <div class="row g-2 mb-3"><div class="col-sm-5"><label for="txDate" class="form-label small fw-semibold text-secondary">Tanggal</label><input type="date" class="form-control" id="txDate" name="date" value="${today}" required></div><div class="col-sm-7"><label for="txNote" class="form-label small fw-semibold text-secondary">Catatan (opsional)</label><input type="text" class="form-control" id="txNote" name="note" maxlength="250" placeholder="Mis. Warteg, kopi, galon"></div></div>
            <button type="submit" class="btn btn-primary w-100 rounded-pill py-2 fw-semibold"><i class="bi bi-check2-circle me-1"></i>Simpan Pengeluaran</button>
          </form>
        </section></div>
        <div class="col-lg-7"><section class="card-clean p-3 p-md-4 h-100 d-flex flex-column"><div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3"><div><h2 class="h6 fw-bold mb-0">Pengeluaran per Hari</h2><div class="small text-secondary">Dibanding rata-rata ${money(data.normalDaily)} per hari</div></div><span class="small text-secondary">Aman · Hati-hati · Uang habis</span></div><div class="chart-box flex-grow-1 mb-3"><canvas id="dailySpendChart" aria-label="Grafik pengeluaran per hari"></canvas></div><div class="row g-2 pt-3 border-top">${catCards}</div></section></div>
      </div>
      <section class="card-clean p-3 p-md-4"><div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3"><div><h2 class="h6 fw-bold mb-0">Pengeluaran Periode Ini</h2><div class="small text-secondary">${transactions.length} catatan ditampilkan (maksimal 100)</div></div>
        <div class="d-flex flex-wrap align-items-center gap-2"><select class="form-select form-select-sm w-auto" id="scopeFilter" aria-label="Filter tanggal"><option value="all" ${filters.scope === 'all' ? 'selected' : ''}>Semua Tanggal</option><option value="today" ${filters.scope === 'today' ? 'selected' : ''}>Hari Ini Saja</option><option value="before" ${filters.scope === 'before' ? 'selected' : ''}>Sebelum Hari Ini</option></select><select class="form-select form-select-sm w-auto" id="categoryFilter" aria-label="Filter kategori"><option value="all" ${filters.category === 'all' ? 'selected' : ''}>Semua Kategori</option>${Object.entries(categories).map(([key, category]) => `<option value="${key}" ${filters.category === key ? 'selected' : ''}>${category.label}</option>`).join('')}</select></div>
      </div><div>${txRows}</div></section>`;
    drawDailyChart(cycle, data);
  }

  function drawDailyChart(cycle, data) {
    const canvas = document.getElementById('dailySpendChart');
    if (dailyChart) dailyChart.destroy();
    if (!canvas || !window.Chart) return;
    const today = todayISO();
    const lastDate = today < cycle.endDate ? today : cycle.endDate;
    const chartEnd = lastDate < cycle.startDate ? cycle.startDate : lastDate;
    const labels = [];
    const values = [];
    const colors = [];
    for (let day = cycle.startDate; day <= chartEnd; day = addDays(day, 1)) {
      labels.push(labelDate(day, false));
      const spent = cycleTransactions(cycle.id)
        .filter((transaction) => transaction.date === day)
        .reduce((sum, transaction) => sum + Number(transaction.amount), 0);
      values.push(spent);
      colors.push(spent > data.normalDaily && data.normalDaily > 0 ? 'rgba(239,68,68,.85)' : day === today ? 'rgba(37,99,235,.9)' : 'rgba(16,185,129,.78)');
    }
    const theme = window.SakuTheme.getChartColors();
    dailyChart = new Chart(canvas, {
      data: { labels, datasets: [
        { type: 'bar', label: 'Pengeluaran', data: values, backgroundColor: colors, borderRadius: 6, maxBarThickness: 28 },
        { type: 'line', label: 'Rata-rata per hari', data: labels.map(() => data.normalDaily), borderColor: theme.normalLine, borderWidth: 2, borderDash: [5, 5], pointRadius: 0 },
      ] },
      options: {
        responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (context) => `${context.dataset.label}: ${money(context.parsed.y)}` } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: theme.tick, maxRotation: 0 } },
          y: { beginAtZero: true, grid: { color: theme.grid }, ticks: { color: theme.tick, callback: (value) => value >= 1000 ? `${Math.round(value / 1000)}rb` : value } },
        },
      },
    });
  }

  function renderSimulation() {
    const simulation = state.simulation;
    app.innerHTML = `
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4"><div><h1 class="h4 fw-bold mb-1">Hitung Rencana Uang Saku</h1><p class="text-secondary small mb-0">Perkirakan biaya makan, jajan, dan kebutuhan dapur. Hasilnya bisa dipakai untuk periode sekarang.</p></div><span class="badge rounded-pill bg-primary-subtle text-primary px-3 py-2 fw-semibold">Uang saku sekarang: ${money(activeCycle().budget)}</span></div>
      <form id="simulationForm"><div class="row g-4"><div class="col-lg-7">
        <section class="card-clean p-3 p-md-4 mb-4"><h2 class="h6 fw-bold mb-3"><i class="bi bi-egg-fried text-primary me-2"></i>1. Perkiraan Biaya Makan</h2><div class="row g-3">
          <div class="col-sm-4"><label for="mealsPerDay" class="form-label small fw-semibold text-secondary">Makan per hari</label><select class="form-select" id="mealsPerDay" name="mealsPerDay">${[1,2,3,4,5].map((num) => `<option value="${num}" ${Number(simulation.mealsPerDay) === num ? 'selected' : ''}>${num}x / hari</option>`).join('')}</select></div>
          <div class="col-sm-5"><label for="avgMealCost" class="form-label small fw-semibold text-secondary">Rata-rata harga 1x makan</label><div class="input-group"><span class="input-group-text">Rp</span><input type="text" inputmode="numeric" class="form-control" id="avgMealCost" name="avgMealCost" value="${formatInput(simulation.avgMealCost)}"></div></div>
          <div class="col-sm-3"><label for="daysCount" class="form-label small fw-semibold text-secondary">Jumlah hari</label><input type="number" class="form-control" id="daysCount" name="daysCount" min="1" max="62" value="${simulation.daysCount}"></div>
        </div></section>
        <section class="card-clean p-3 p-md-4 mb-4"><h2 class="h6 fw-bold mb-3"><i class="bi bi-cup-hot text-warning me-2"></i>2. Perkiraan Jajan & Ngopi</h2><div class="row g-3 align-items-end"><div class="col-sm-7"><label for="snackWeekly" class="form-label small fw-semibold text-secondary">Uang jajan per minggu</label><div class="input-group"><span class="input-group-text">Rp</span><input type="text" inputmode="numeric" class="form-control" id="snackWeekly" name="snackWeekly" value="${formatInput(simulation.snackWeekly)}"></div></div><div class="col-sm-5"><div class="small text-secondary pb-2">Kira-kira <strong class="text-dark" id="snackDailyHint">${money(Math.floor(simulation.snackWeekly / 7 / 500) * 500)}</strong> / hari</div></div></div></section>
        <section class="card-clean p-3 p-md-4"><div class="d-flex align-items-center justify-content-between mb-3"><h2 class="h6 fw-bold mb-0"><i class="bi bi-basket2 text-success me-2"></i>3. Kebutuhan Dapur</h2><button type="button" class="btn btn-sm btn-outline-primary rounded-pill px-3 fw-semibold" data-action="add-kitchen"><i class="bi bi-plus-lg me-1"></i>Tambah Item</button></div><div id="kitchenRows" class="vstack gap-2">${simulation.kitchenItems.map((item, index) => kitchenRow(item, index)).join('')}</div></section>
      </div><div class="col-lg-5"><aside class="card-elevated p-3 p-md-4 position-sticky" style="top:84px"><div class="small fw-semibold text-secondary mb-1">Perkiraan Total</div><div class="big-figure text-primary mb-1" id="simTotal">Rp 0</div><div class="small text-secondary mb-4">Rata-rata <strong class="text-dark" id="simDaily">Rp 0</strong> / hari</div><div class="vstack gap-2 mb-4">
        <div class="d-flex justify-content-between small py-2 border-bottom"><span class="text-secondary">Makan</span><strong id="sumMeals">Rp 0</strong></div><div class="d-flex justify-content-between small py-2 border-bottom"><span class="text-secondary">Jajan & Ngopi</span><strong id="sumSnack">Rp 0</strong></div><div class="d-flex justify-content-between small py-2 border-bottom"><span class="text-secondary">Kebutuhan Dapur</span><strong id="sumKitchen">Rp 0</strong></div></div>
        <div class="alert alert-light border small text-secondary mb-4 rounded-3">Jika diterapkan, jumlah ini mengganti uang saku periode sekarang dan uang saku default berikutnya.</div><div class="d-grid gap-2"><button type="submit" class="btn btn-primary rounded-pill py-2 fw-semibold" name="apply" value="yes"><i class="bi bi-check2-all me-1"></i>Pakai untuk Periode Sekarang</button><button type="submit" class="btn btn-outline-secondary rounded-pill py-2 fw-semibold" name="apply" value="no">Simpan Rencana Saja</button></div></aside></div></div></form>`;
    recalculateSimulation();
  }

  function kitchenRow(item, index) {
    return `<div class="row g-2 align-items-center kitchen-row"><div class="col-6 col-sm-7"><input type="text" class="form-control" name="kitchenName" maxlength="80" value="${escapeHtml(item.name)}" placeholder="Mis. Galon, gas, beras"></div><div class="col-5 col-sm-4"><div class="input-group"><span class="input-group-text px-2">Rp</span><input type="text" inputmode="numeric" class="form-control kitchen-amount" name="kitchenAmount" value="${formatInput(item.amount)}"></div></div><div class="col-1 text-end"><button type="button" class="btn btn-sm btn-light text-danger border-0" data-action="remove-kitchen" data-index="${index}" title="Hapus baris"><i class="bi bi-x-lg"></i></button></div></div>`;
  }

  function recalculateSimulation() {
    const form = document.getElementById('simulationForm');
    if (!form) return;
    const meals = Number(form.elements.mealsPerDay.value) || 0;
    const mealCost = numberValue(form.elements.avgMealCost.value);
    const days = Math.max(1, Math.min(62, Number(form.elements.daysCount.value) || 30));
    const weeklySnacks = numberValue(form.elements.snackWeekly.value);
    const mealTotal = meals * mealCost * days;
    const snackTotal = floorTo500(weeklySnacks / 7 * days);
    const kitchenTotal = Array.from(form.querySelectorAll('.kitchen-amount')).reduce((sum, input) => sum + numberValue(input.value), 0);
    const total = floorTo500(mealTotal + snackTotal + kitchenTotal);
    document.getElementById('sumMeals').textContent = money(mealTotal);
    document.getElementById('sumSnack').textContent = money(snackTotal);
    document.getElementById('sumKitchen').textContent = money(kitchenTotal);
    document.getElementById('simTotal').textContent = money(total);
    document.getElementById('simDaily').textContent = money(floorTo500(total / days));
    document.getElementById('snackDailyHint').textContent = money(floorTo500(weeklySnacks / 7));
  }

  function renderArchive() {
    const cycles = state.cycles.slice().sort((a, b) => b.startDate.localeCompare(a.startDate));
    const archived = cycles.filter((cycle) => cycle.status === 'archived');
    const totalSpent = archived.reduce((sum, cycle) => sum + summarize(cycle).total, 0);
    const net = archived.reduce((sum, cycle) => sum + Number(cycle.budget) - summarize(cycle).total, 0);
    const onTarget = archived.filter((cycle) => summarize(cycle).total <= Number(cycle.budget)).length;
    const average = archived.length ? floorTo500(totalSpent / archived.length) : 0;
    app.innerHTML = `
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4"><div><h1 class="h4 fw-bold mb-1">Riwayat Uang Saku</h1><p class="text-secondary small mb-0">Menampilkan periode sekarang dan maksimal dua periode sebelumnya.</p></div><a href="#pengaturan" class="btn btn-sm btn-outline-primary rounded-pill px-3 fw-semibold"><i class="bi bi-flag me-1"></i>Atur Periode Baru</a></div>
      <div class="row g-3 mb-4"><div class="col-6 col-md-3"><div class="card-clean p-3 h-100"><div class="metric-label">Periode Selesai</div><div class="h4 fw-bold mb-0">${archived.length}</div><div class="small text-secondary mt-1">Masih tersimpan</div></div></div><div class="col-6 col-md-3"><div class="card-clean p-3 h-100"><div class="metric-label">Rata-rata Dipakai</div><div class="h5 fw-bold mb-0">${money(average)}</div><div class="small text-secondary mt-1">Tiap periode selesai</div></div></div><div class="col-6 col-md-3"><div class="card-clean p-3 h-100"><div class="metric-label">Sisa Uang Terkumpul</div><div class="h5 fw-bold mb-0 ${net < 0 ? 'text-danger' : 'text-success'}">${money(net)}</div><div class="small text-secondary mt-1">${net < 0 ? 'Jumlah kekurangan' : 'Jumlah yang tersisa'}</div></div></div><div class="col-6 col-md-3"><div class="card-clean p-3 h-100"><div class="metric-label">Tidak Melebihi Uang Saku</div><div class="h4 fw-bold mb-0">${archived.length ? `${onTarget}/${archived.length}` : '-'}</div><div class="small text-secondary mt-1">Periode selesai</div></div></div></div>
      <section class="card-clean p-3 p-md-4 mb-4"><div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3"><div><h2 class="h6 fw-bold mb-0">Uang Saku dan yang Dipakai</h2><div class="small text-secondary">Maksimal tiga periode terakhir</div></div><div class="d-flex align-items-center gap-3 small"><span>■ Uang saku</span><span class="text-primary">■ Dipakai</span></div></div><div class="chart-box"><canvas id="archiveCompareChart" aria-label="Grafik perbandingan uang saku dan pengeluaran"></canvas></div></section>
      <section class="card-clean p-3 p-md-4"><h2 class="h6 fw-bold mb-3">Rincian Periode</h2>${cycles.length ? `<div class="vstack gap-3">${cycles.map((cycle) => archiveCycleCard(cycle)).join('')}</div>` : '<div class="empty-state">Belum ada riwayat uang saku.</div>'}</section>`;
    drawArchiveChart(cycles);
  }

  function archiveCycleCard(cycle) {
    const summary = summarize(cycle);
    const diff = Number(cycle.budget) - summary.total;
    const active = cycle.status === 'active';
    return `<article class="p-3 rounded-4 border bg-white"><div class="d-flex flex-wrap align-items-start justify-content-between gap-2 mb-2"><div><div class="d-flex flex-wrap align-items-center gap-2"><span class="fw-bold text-dark">${escapeHtml(cycle.label)}</span>${active ? '<span class="badge rounded-pill bg-primary-subtle text-primary">Sekarang</span>' : '<span class="badge rounded-pill text-bg-light border text-secondary">Selesai</span>'}</div><div class="small text-secondary mt-1">${escapeHtml(labelDate(cycle.startDate))} – ${escapeHtml(labelDate(cycle.endDate))} · ${cycleTransactions(cycle.id).length} catatan</div></div><span class="status-badge ${diff < 0 ? 'status-danger' : 'status-safe'}">${diff < 0 ? `Lebih ${money(Math.abs(diff))}` : `Sisa ${money(diff)}`}</span></div>
      <div class="d-flex justify-content-between small mb-1 mt-2"><span class="text-secondary">Sudah dipakai <strong class="text-dark">${money(summary.total)}</strong></span><span class="text-secondary">Uang saku <strong class="text-dark">${money(cycle.budget)}</strong></span></div><div class="progress progress-thin mb-3"><div class="progress-bar ${diff < 0 ? 'bg-danger' : 'bg-primary'}" style="width:${progress(summary.total, cycle.budget)}%"></div></div>
      <div class="row g-2 small">${Object.entries(categories).map(([key, category]) => `<div class="col-6 col-md-3"><div class="p-2 rounded-3 bg-light"><div class="text-secondary" style="font-size:11px">${category.short}</div><div class="fw-bold">${money(summary.categories[key])}</div></div></div>`).join('')}</div></article>`;
  }

  function drawArchiveChart(cycles) {
    const canvas = document.getElementById('archiveCompareChart');
    if (archiveChart) archiveChart.destroy();
    if (!canvas || !window.Chart) return;
    const ordered = cycles.slice().reverse();
    const theme = window.SakuTheme.getChartColors();
    archiveChart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: ordered.map((cycle) => `${cycle.label}${cycle.status === 'active' ? ' (Aktif)' : ''}`),
        datasets: [
          { label: 'Uang saku', data: ordered.map((cycle) => Number(cycle.budget)), backgroundColor: theme.budgetBar, borderRadius: 6, maxBarThickness: 32 },
          { label: 'Dipakai', data: ordered.map((cycle) => summarize(cycle).total), backgroundColor: theme.spentBar, borderRadius: 6, maxBarThickness: 32 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (context) => `${context.dataset.label}: ${money(context.parsed.y)}` } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: theme.tick } },
          y: { beginAtZero: true, grid: { color: theme.grid }, ticks: { color: theme.tick, callback: (value) => value >= 1000000 ? `${(value / 1000000).toFixed(1)}jt` : (value >= 1000 ? `${Math.round(value / 1000)}rb` : value) } },
        },
      },
    });
  }

  function renderSettings() {
    const settings = state.settings;
    const cycle = activeCycle();
    const currentMetrics = metrics(cycle);
    const periodDays = Math.max(1, daysBetween(cycle.startDate, cycle.endDate) + 1);
    const nextStartDate = todayISO();
    const nextEndDate = addDays(nextStartDate, periodDays - 1);
    app.innerHTML = `
      <div class="mb-4"><h1 class="h4 fw-bold mb-1">Pengaturan Uang Saku</h1><p class="text-secondary small mb-0">Tentukan rentang tanggal uang saku digunakan; tanggal awal dan akhir sama-sama dihitung.</p></div>
      <div class="row g-4">
        <div class="col-lg-7">
          <section class="card-clean p-3 p-md-4 mb-4">
            <h2 class="h6 fw-bold mb-3"><i class="bi bi-calendar-range text-primary me-2"></i>Tanggal Periode Sekarang</h2>
            <form id="periodForm">
              <div class="row g-3 mb-3">
                <div class="col-sm-6"><label for="periodStartDate" class="form-label small fw-semibold text-secondary">Uang saku mulai digunakan</label><input type="date" class="form-control" id="periodStartDate" name="startDate" value="${escapeHtml(cycle.startDate)}" required></div>
                <div class="col-sm-6"><label for="periodEndDate" class="form-label small fw-semibold text-secondary">Uang saku harus cukup sampai</label><input type="date" class="form-control" id="periodEndDate" name="endDate" value="${escapeHtml(cycle.endDate)}" required></div>
              </div>
              <div class="alert alert-light border small mb-3">
                Lama periode ini <strong id="periodDayCount">${periodDays} hari</strong>.
                Dari uang saku ${money(cycle.budget)}, rata-rata bisa dipakai <strong id="periodDailyAmount">${money(floorTo500(cycle.budget / periodDays))} per hari</strong>.
                Hari mulai dan hari akhir ikut dihitung.
              </div>
              <button type="submit" class="btn btn-primary rounded-pill px-4 py-2 fw-semibold"><i class="bi bi-check2-circle me-1"></i>Simpan Rentang Tanggal</button>
            </form>
          </section>
          <section class="card-clean p-3 p-md-4">
            <h2 class="h6 fw-bold mb-3"><i class="bi bi-sliders text-primary me-2"></i>Uang Saku & Pengingat</h2>
            <form id="settingsForm">
              <div class="mb-3"><label for="defaultBudget" class="form-label small fw-semibold text-secondary">Uang Saku Periode Berikutnya</label><div class="input-group"><span class="input-group-text">Rp</span><input type="text" inputmode="numeric" class="form-control fw-bold" id="defaultBudget" name="defaultBudget" value="${formatInput(settings.defaultBudget)}" required></div></div>
              <div class="form-check mb-4"><input class="form-check-input" type="checkbox" value="1" id="syncActiveBudget" name="syncActiveBudget" checked><label class="form-check-label small" for="syncActiveBudget">Sekalian ubah uang saku periode sekarang (${money(cycle.budget)})</label></div>
              <div class="mb-4"><label for="warningThreshold" class="form-label small fw-semibold text-secondary">Kapan pengingat “Hati-hati” muncul?</label><select class="form-select" id="warningThreshold" name="warningThreshold">${[60,70,75,80,85,90,95].map((pct) => `<option value="${pct}" ${Number(settings.warningThreshold) === pct ? 'selected' : ''}>Saat terpakai ${pct}% dari batas hari ini</option>`).join('')}</select></div>
              <button type="submit" class="btn btn-outline-primary rounded-pill px-4 py-2 fw-semibold"><i class="bi bi-check2-circle me-1"></i>Simpan</button>
            </form>
          </section>
        </div>
        <div class="col-lg-5">
          <section class="card-clean p-3 p-md-4 mb-4" id="tutup-siklus">
            <div class="d-flex align-items-center justify-content-between mb-2"><h2 class="h6 fw-bold mb-0"><i class="bi bi-flag text-warning me-2"></i>Mulai Periode Baru</h2><span class="badge rounded-pill text-bg-light border">Manual</span></div>
            <p class="small text-secondary mb-3">Periode sekarang <strong>${escapeHtml(cycle.label)}</strong> sudah memakai ${money(currentMetrics.total)} dari ${money(cycle.budget)}. Isi tanggal dan uang saku untuk periode berikutnya.</p>
            <form id="closeCycleForm">
              <div class="mb-3"><label for="newBudget" class="form-label small fw-semibold text-secondary">Uang Saku</label><div class="input-group"><span class="input-group-text">Rp</span><input type="text" inputmode="numeric" class="form-control fw-bold" id="newBudget" name="newBudget" value="${formatInput(settings.defaultBudget)}" required></div></div>
              <div class="row g-3 mb-3">
                <div class="col-sm-6"><label for="newStartDate" class="form-label small fw-semibold text-secondary">Mulai digunakan</label><input type="date" class="form-control" id="newStartDate" name="startDate" value="${nextStartDate}" required></div>
                <div class="col-sm-6"><label for="newEndDate" class="form-label small fw-semibold text-secondary">Harus cukup sampai</label><input type="date" class="form-control" id="newEndDate" name="endDate" value="${nextEndDate}" required></div>
              </div>
              <div class="small text-secondary mb-3">Periode berikutnya tidak dimulai otomatis. Tanggal dan uang sakunya bisa diatur ulang setiap kali.</div>
              <button type="submit" class="btn btn-outline-danger w-100 rounded-pill py-2 fw-semibold"><i class="bi bi-archive me-1"></i>Selesai & Mulai Periode Baru</button>
            </form>
          </section>
          <section class="card-clean p-3 p-md-4"><h3 class="h6 fw-bold mb-2"><i class="bi bi-info-circle text-primary me-2"></i>Penyimpanan</h3><ul class="list-unstyled small text-secondary mb-0 vstack gap-2"><li class="d-flex justify-content-between"><span>Mode</span><strong class="text-dark">Web statis</strong></li><li class="d-flex justify-content-between"><span>Data tersimpan</span><strong class="text-dark">Browser ini saja</strong></li><li class="d-flex justify-content-between"><span>Periode tersimpan</span><strong class="text-dark">${state.cycles.length} dari maksimal 3</strong></li><li class="d-flex justify-content-between"><span>Zona waktu</span><strong class="text-dark">WIB</strong></li></ul></section></div>
      </div>`;
  }

  function setTheme(theme, persist = true) {
    const valid = ['light', 'dark', 'system'].includes(theme) ? theme : 'system';
    const dark = valid === 'dark' || (valid === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.themePref = valid;
    document.documentElement.dataset.bsTheme = dark ? 'dark' : 'light';
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    if (persist) localStorage.setItem(THEME_KEY, valid);
    const icon = document.getElementById('themeToggleIcon');
    icon.className = `bi ${valid === 'light' ? 'bi-sun' : valid === 'dark' ? 'bi-moon-stars' : 'bi-circle-half'}`;
    window.dispatchEvent(new CustomEvent('sakumakan-theme-change'));
  }

  function render() {
    document.querySelectorAll('[data-nav]').forEach((link) => {
      const active = link.dataset.nav === currentPage;
      link.classList.toggle('active', active);
      const icon = link.querySelector('i');
      if (icon && link.closest('.mobile-bottom-nav')) {
        const base = link.dataset.nav === 'dashboard' ? 'bi-grid' : link.dataset.nav === 'simulasi' ? 'bi-calculator' : link.dataset.nav === 'arsip' ? 'bi-archive' : 'bi-sliders';
        icon.className = `bi ${active && link.dataset.nav !== 'pengaturan' ? `${base}-fill` : base}`;
      }
    });
    if (currentPage === 'simulasi') renderSimulation();
    else if (currentPage === 'arsip') renderArchive();
    else if (currentPage === 'pengaturan') renderSettings();
    else renderDashboard();
  }

  function navigate() {
    const page = window.location.hash.slice(1);
    currentPage = ['dashboard', 'simulasi', 'arsip', 'pengaturan'].includes(page) ? page : 'dashboard';
    render();
  }

  function collectKitchenItems(form) {
    const names = Array.from(form.querySelectorAll('[name="kitchenName"]'));
    const amounts = Array.from(form.querySelectorAll('[name="kitchenAmount"]'));
    return names.map((input, index) => ({
      name: input.value.trim().slice(0, 80) || (numberValue(amounts[index].value) > 0 ? 'Kebutuhan dapur' : ''),
      amount: numberValue(amounts[index].value),
    }));
  }

  function syncSimulationFromForm(form) {
    state.simulation = {
      mealsPerDay: Number(form.elements.mealsPerDay.value),
      avgMealCost: numberValue(form.elements.avgMealCost.value),
      daysCount: Math.max(1, Math.min(62, Number(form.elements.daysCount.value) || 30)),
      snackWeekly: numberValue(form.elements.snackWeekly.value),
      kitchenItems: collectKitchenItems(form),
    };
  }

  function updatePeriodPreview() {
    const form = document.getElementById('periodForm');
    if (!form) return;
    const start = form.elements.startDate.value;
    const end = form.elements.endDate.value;
    const valid = isValidISODate(start) && isValidISODate(end) && start <= end;
    const dayCount = valid ? daysBetween(start, end) + 1 : 0;
    const amount = valid ? floorTo500(activeCycle().budget / dayCount) : 0;
    document.getElementById('periodDayCount').textContent = `${dayCount} hari`;
    document.getElementById('periodDailyAmount').textContent = `${valid ? money(amount) : '—'} per hari`;
  }

  function isValidISODate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && dateToISO(dateFromISO(value)) === value;
  }

  function editTransaction(id) {
    const transaction = state.transactions.find((item) => item.id === id);
    if (!transaction) {
      notify('Transaksi tidak ditemukan.', 'danger');
      return;
    }
    const fields = document.getElementById('editTransactionFields');
    fields.innerHTML = `<input type="hidden" name="id" value="${escapeHtml(transaction.id)}"><div class="mb-3"><label for="editCategory" class="form-label small fw-semibold text-secondary">Kategori</label>${categorySelect(safeCategory(transaction.category), 'category', 'editCategory')}</div><div class="mb-3"><label for="editAmount" class="form-label small fw-semibold text-secondary">Nominal</label><div class="input-group"><span class="input-group-text">Rp</span><input type="text" inputmode="numeric" class="form-control" id="editAmount" name="amount" value="${formatInput(transaction.amount)}" required></div></div><div class="mb-3"><label for="editDate" class="form-label small fw-semibold text-secondary">Tanggal</label><input type="date" class="form-control" id="editDate" name="date" value="${escapeHtml(transaction.date)}" required></div><div><label for="editNote" class="form-label small fw-semibold text-secondary">Catatan</label><input type="text" class="form-control" id="editNote" name="note" maxlength="250" value="${escapeHtml(transaction.note)}"></div>`;
    editModal.show();
  }

  function onSubmit(event) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    const formId = form.getAttribute('id');
    if (formId === 'transactionForm') {
      event.preventDefault();
      const amount = numberValue(form.elements.amount.value);
      if (amount <= 0) return notify('Nominal pengeluaran harus lebih dari Rp 0.', 'danger');
      const date = form.elements.date.value;
      if (!date) return notify('Tanggal transaksi wajib diisi.', 'danger');
      commit(() => {
        state.transactions.push({
          id: makeId(), cycleId: activeCycle().id, category: safeCategory(form.elements.category.value),
          amount, date, note: form.elements.note.value.trim().slice(0, 250), createdAt: new Date().toISOString(),
        });
      }, `Pengeluaran ${money(amount)} berhasil disimpan.`);
    } else if (formId === 'editTransactionForm') {
      event.preventDefault();
      const formData = new FormData(form);
      const amount = numberValue(formData.get('amount'));
      if (amount <= 0) return notify('Nominal pengeluaran harus lebih dari Rp 0.', 'danger');
      commit(() => {
        const transaction = state.transactions.find((item) => item.id === formData.get('id'));
        if (!transaction) throw new Error('Transaksi tidak ditemukan.');
        transaction.category = safeCategory(formData.get('category'));
        transaction.amount = amount;
        transaction.date = String(formData.get('date'));
        transaction.note = String(formData.get('note')).trim().slice(0, 250);
      }, 'Transaksi berhasil diperbarui.');
      editModal.hide();
    } else if (formId === 'simulationForm') {
      event.preventDefault();
      const total = numberValue(document.getElementById('simTotal').textContent);
      const kitchenItems = collectKitchenItems(form).filter((item) => item.name || item.amount > 0);
      if (total <= 0) return notify('Total estimasi harus lebih dari Rp 0.', 'danger');
      commit(() => {
        state.simulation = {
          mealsPerDay: Number(form.elements.mealsPerDay.value),
          avgMealCost: numberValue(form.elements.avgMealCost.value),
          daysCount: Math.max(1, Math.min(62, Number(form.elements.daysCount.value) || 30)),
          snackWeekly: numberValue(form.elements.snackWeekly.value),
          kitchenItems,
        };
        if (event.submitter && event.submitter.value === 'yes') {
          activeCycle().budget = total;
          state.settings.defaultBudget = total;
        }
      }, event.submitter && event.submitter.value === 'yes' ? `Uang saku periode sekarang diubah menjadi ${money(total)}.` : 'Rencana berhasil disimpan.');
      if (event.submitter && event.submitter.value === 'yes') window.location.hash = '#dashboard';
    } else if (formId === 'settingsForm') {
      event.preventDefault();
      const budget = numberValue(form.elements.defaultBudget.value);
      if (budget <= 0) return notify('Uang saku harus lebih dari Rp 0.', 'danger');
      commit(() => {
        state.settings.defaultBudget = budget;
        state.settings.warningThreshold = Number(form.elements.warningThreshold.value);
        if (form.elements.syncActiveBudget.checked) activeCycle().budget = budget;
      }, 'Pengaturan berhasil disimpan.');
    } else if (formId === 'periodForm') {
      event.preventDefault();
      const start = form.elements.startDate.value;
      const end = form.elements.endDate.value;
      if (!isValidISODate(start) || !isValidISODate(end)) return notify('Tanggal mulai dan akhir harus valid.', 'danger');
      if (start > end) return notify('Tanggal mulai tidak boleh melewati tanggal akhir.', 'danger');
      commit(() => {
        const cycle = activeCycle();
        cycle.startDate = start;
        cycle.endDate = end;
        cycle.label = cycleLabel(start, end);
      }, `Tanggal periode disimpan untuk ${daysBetween(start, end) + 1} hari.`);
    } else if (formId === 'closeCycleForm') {
      event.preventDefault();
      const budget = numberValue(form.elements.newBudget.value);
      const start = form.elements.startDate.value;
      const end = form.elements.endDate.value;
      if (budget <= 0) return notify('Uang saku harus lebih dari Rp 0.', 'danger');
      if (!isValidISODate(start) || !isValidISODate(end)) return notify('Tanggal mulai dan akhir harus valid.', 'danger');
      if (start > end) return notify('Tanggal mulai tidak boleh melewati tanggal akhir.', 'danger');
      if (!window.confirm('Selesaikan periode sekarang dan mulai periode baru dengan tanggal ini?')) return;
      const oldLabel = activeCycle().label;
      commit(() => {
        activeCycle().status = 'archived';
        state.cycles.push({
          id: makeId(), label: cycleLabel(start, end), startDate: start, endDate: end,
          budget, status: 'active',
        });
        state.settings.defaultBudget = budget;
      }, `Periode "${oldLabel}" selesai. Periode baru dimulai.`);
      window.location.hash = '#dashboard';
    }
  }

  function onClick(event) {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'quick-amount') {
      const input = document.getElementById('txAmount');
      input.value = formatInput(button.dataset.amount);
      input.focus();
    } else if (action === 'edit-transaction') {
      editTransaction(button.dataset.id);
    } else if (action === 'delete-transaction') {
      const transaction = state.transactions.find((item) => item.id === button.dataset.id);
      if (!transaction || !window.confirm(`Hapus transaksi ${money(transaction.amount)}?`)) return;
      commit(() => {
        state.transactions = state.transactions.filter((item) => item.id !== button.dataset.id);
      }, 'Transaksi berhasil dihapus.');
    } else if (action === 'add-kitchen') {
      const form = document.getElementById('simulationForm');
      if (form) syncSimulationFromForm(form);
      state.simulation.kitchenItems.push({ name: '', amount: 0 });
      renderSimulation();
    } else if (action === 'remove-kitchen') {
      const index = Number(button.dataset.index);
      const form = document.getElementById('simulationForm');
      if (form) syncSimulationFromForm(form);
      if (state.simulation.kitchenItems.length > 1) state.simulation.kitchenItems.splice(index, 1);
      else state.simulation.kitchenItems[0] = { name: '', amount: 0 };
      renderSimulation();
    }
  }

  function onInput(event) {
    const target = event.target;
    if (target.matches('input[inputmode="numeric"]')) {
      const cursorAtEnd = target.selectionStart === target.value.length;
      target.value = formatInput(target.value);
      if (cursorAtEnd) target.setSelectionRange(target.value.length, target.value.length);
    }
    const simulationForm = target.closest('#simulationForm');
    if (simulationForm) {
      syncSimulationFromForm(simulationForm);
      recalculateSimulation();
    }
    if (target.closest('#periodForm')) updatePeriodPreview();
  }

  function onChange(event) {
    if (event.target.id === 'scopeFilter') {
      filters.scope = event.target.value;
      renderDashboard();
    } else if (event.target.id === 'categoryFilter') {
      filters.category = event.target.value;
      renderDashboard();
    } else if (event.target.closest('#periodForm')) {
      updatePeriodPreview();
    }
  }

  function initTheme() {
    let pref = 'system';
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (['light', 'dark', 'system'].includes(saved)) pref = saved;
    } catch (error) {
      notify(`Preferensi tema tidak dapat dibaca: ${error.message}`, 'warning');
    }
    setTheme(pref, false);
    document.getElementById('themeToggle').addEventListener('click', () => {
      const current = document.documentElement.dataset.themePref || 'system';
      const next = current === 'light' ? 'dark' : current === 'dark' ? 'system' : 'light';
      try {
        setTheme(next);
        if (currentPage === 'dashboard') renderDashboard();
        if (currentPage === 'arsip') renderArchive();
      } catch (error) {
        notify(`Tema tidak dapat disimpan: ${error.message}`, 'danger');
      }
    });
  }

  function init() {
    const label = document.getElementById('todayLabel');
    label.textContent = labelDate(todayISO());
    state = loadState();
    if (!state) return;
    editModal = window.bootstrap ? new window.bootstrap.Modal(document.getElementById('editTransactionModal')) : { show() {}, hide() {} };
    initTheme();
    document.addEventListener('submit', onSubmit);
    document.addEventListener('click', onClick);
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    window.addEventListener('hashchange', navigate);
    window.addEventListener('sakumakan-theme-change', () => {
      if (currentPage === 'dashboard') renderDashboard();
      if (currentPage === 'arsip') renderArchive();
    });
    navigate();
  }

  init();
})();
