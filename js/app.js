import {
  assemble,
  disassemble,
  hex,
  MEM_SIZE,
  PulceCPU,
  toSigned16,
} from './pulce.js';
import { EXAMPLES } from './examples.js';
import { I18N } from './i18n.js';

const cpu = new PulceCPU();
let lang = 'it';
let assembled = null;
let prevSnap = cpu.snapshot();
let runTimer = null;
let traceEntries = [];
const touchedAddrs = new Set();

// DOM elements
const elEditor = document.getElementById('code-editor');
const elLineNumbers = document.getElementById('line-numbers');
const elExampleSelect = document.getElementById('example-select');
const elErrorBox = document.getElementById('error-box');
const elListing = document.getElementById('listing-view');
const elListingCount = document.getElementById('listing-count');
const elPcLineHint = document.getElementById('pc-line-hint');
const elRegSpecial = document.getElementById('reg-special');
const elRegGeneral = document.getElementById('reg-general');
const elTraceLog = document.getElementById('trace-log');
const elRamBody = document.getElementById('ram-body');
const elRamOnlyUsed = document.getElementById('ram-only-used');
const elRamStart = document.getElementById('ram-start');
const elPhaseBadge = document.getElementById('phase-badge');
const elCyclesCount = document.getElementById('cycles-count');
const elStatusBadge = document.getElementById('status-badge');
const elSpeedRange = document.getElementById('speed-range');
const elBtnAssemble = document.getElementById('btn-assemble');
const elBtnStepPhase = document.getElementById('btn-step-phase');
const elBtnStep = document.getElementById('btn-step');
const elBtnRun = document.getElementById('btn-run');
const elBtnReset = document.getElementById('btn-reset');
const elBtnClearTrace = document.getElementById('btn-clear-trace');

function t(key) {
  return I18N[lang][key] || key;
}

function setStatus(key, kind = '') {
  elStatusBadge.textContent = t(key);
  elStatusBadge.className = 'status-badge' + (kind ? ` ${kind}` : '');
}

function showError(msg) {
  elErrorBox.textContent = msg;
  elErrorBox.classList.remove('hidden');
  setStatus('statusPaused', 'error');
  elStatusBadge.textContent = 'Error';
}

function clearError() {
  elErrorBox.textContent = '';
  elErrorBox.classList.add('hidden');
}

function updateLineNumbers() {
  const lines = elEditor.value.split('\n').length;
  let out = '';
  for (let i = 1; i <= lines; i++) out += i + '\n';
  elLineNumbers.textContent = out;
}

function populateExamples() {
  const current = elExampleSelect.value || EXAMPLES[0].id;
  elExampleSelect.innerHTML = '';
  for (const ex of EXAMPLES) {
    const opt = document.createElement('option');
    opt.value = ex.id;
    opt.textContent = ex.name[lang];
    elExampleSelect.appendChild(opt);
  }
  elExampleSelect.value = current;
}

function applyLanguage(newLang) {
  lang = newLang;
  document.documentElement.lang = lang;
  document.querySelectorAll('.lang-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.lang === lang);
  });
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    if (I18N[lang][key]) el.textContent = I18N[lang][key];
  });
  document.querySelectorAll('[data-doc-lang]').forEach((el) => {
    el.classList.toggle('hidden', el.dataset.docLang !== lang);
  });
  populateExamples();
  elBtnRun.textContent = runTimer ? t('btnPause') : t('btnRun');
  renderTrace();
}

function doAssemble() {
  stopRunning();
  clearError();
  try {
    assembled = assemble(elEditor.value);
    cpu.loadImage(assembled.memory, assembled.entryPoint);
    touchedAddrs.clear();
    for (let a = 0; a < MEM_SIZE; a += 2) {
      if (assembled.written[a] || assembled.written[a + 1]) {
        touchedAddrs.add(a);
      }
    }
    prevSnap = cpu.snapshot();
    traceEntries = [];
    setStatus('statusAssembled');
    renderAll();
  } catch (err) {
    showError(err.message);
  }
}

function doReset() {
  stopRunning();
  clearError();
  if (assembled) {
    cpu.loadImage(assembled.memory, assembled.entryPoint);
    touchedAddrs.clear();
    for (let a = 0; a < MEM_SIZE; a += 2) {
      if (assembled.written[a] || assembled.written[a + 1]) {
        touchedAddrs.add(a);
      }
    }
  } else {
    cpu.reset(0);
  }
  prevSnap = cpu.snapshot();
  traceEntries = [];
  setStatus('statusReady');
  renderAll();
}

function recordTouchedFromCpu() {
  touchedAddrs.add(cpu.pc & 0xFFE);
  touchedAddrs.add(cpu.ar & 0xFFE);
  if (cpu.sp !== 0) touchedAddrs.add(cpu.sp & 0xFFE);
}

function appendTrace(ev) {
  if (!ev || ev.phase === 'HALTED') return;
  traceEntries.push(ev);
  if (traceEntries.length > 200) traceEntries.shift();
}

function doStepPhase() {
  stopRunning();
  clearError();
  if (!assembled) doAssemble();
  if (!assembled || cpu.halted) return;
  prevSnap = cpu.snapshot();
  try {
    const ev = cpu.stepPhase();
    appendTrace(ev);
    recordTouchedFromCpu();
    if (cpu.halted) setStatus('statusHalted', 'halted');
    else setStatus('statusPaused');
    renderAll();
  } catch (err) {
    showError(err.message);
  }
}

function doStep() {
  stopRunning();
  clearError();
  if (!assembled) doAssemble();
  if (!assembled || cpu.halted) return;
  prevSnap = cpu.snapshot();
  try {
    const evs = cpu.step();
    for (const ev of evs) appendTrace(ev);
    recordTouchedFromCpu();
    if (cpu.halted) setStatus('statusHalted', 'halted');
    else setStatus('statusPaused');
    renderAll();
  } catch (err) {
    showError(err.message);
  }
}

function stopRunning() {
  if (runTimer !== null) {
    clearTimeout(runTimer);
    runTimer = null;
    elBtnRun.textContent = t('btnRun');
  }
}

function toggleRun() {
  if (runTimer !== null) {
    stopRunning();
    setStatus('statusPaused');
    return;
  }
  clearError();
  if (!assembled) doAssemble();
  if (!assembled || cpu.halted) return;
  setStatus('statusRunning');
  elBtnRun.textContent = t('btnPause');

  const tick = () => {
    const speed = Number(elSpeedRange.value);
    const batch = speed >= 90 ? 50 : speed >= 75 ? 10 : 1;
    const delay = speed >= 90 ? 10 : Math.max(15, Math.round(550 - speed * 5.3));

    prevSnap = cpu.snapshot();
    try {
      for (let i = 0; i < batch && !cpu.halted; i++) {
        const evs = cpu.step();
        if (batch === 1 || cpu.halted) {
          for (const ev of evs) appendTrace(ev);
        }
        recordTouchedFromCpu();
      }
      renderAll();
      if (cpu.halted) {
        stopRunning();
        setStatus('statusHalted', 'halted');
      } else {
        runTimer = setTimeout(tick, delay);
      }
    } catch (err) {
      stopRunning();
      showError(err.message);
    }
  };
  tick();
}

// ---------- Rendering ----------

function renderRegisters() {
  const snap = cpu.snapshot();
  const special = [
    { name: 'PC', code: '', val: snap.pc, prev: prevSnap.pc, width: 3, signed: false },
    { name: 'IR', code: '', val: snap.ir, prev: prevSnap.ir, width: 4, signed: false },
    { name: 'AR', code: '', val: snap.ar, prev: prevSnap.ar, width: 3, signed: false },
    { name: 'DR', code: '', val: snap.dr, prev: prevSnap.dr, width: 4, signed: true },
    { name: 'ACC', code: 'F', val: snap.acc, prev: prevSnap.acc, width: 4, signed: true },
    { name: 'SP', code: 'E', val: snap.sp, prev: prevSnap.sp, width: 3, signed: false },
  ];

  elRegSpecial.innerHTML = special
    .map((r) => {
      const changed = r.val !== r.prev ? ' changed' : '';
      const dec = r.signed ? `${toSigned16(r.val)}` : `${r.val}`;
      return `<div class="reg-cell${changed}">
        <div class="reg-name"><span>${r.name}</span><span>${r.code}</span></div>
        <div class="reg-val">0x${hex(r.val, r.width)}</div>
        <div class="reg-dec">${dec}</div>
      </div>`;
    })
    .join('');

  elRegGeneral.innerHTML = snap.r
    .map((val, i) => {
      const changed = val !== prevSnap.r[i] ? ' changed' : '';
      return `<div class="reg-cell${changed}">
        <div class="reg-name"><span>R${i}</span><span>${i}</span></div>
        <div class="reg-val">0x${hex(val, 4)}</div>
        <div class="reg-dec">${toSigned16(val)}</div>
      </div>`;
    })
    .join('');

  elPhaseBadge.textContent = cpu.halted ? 'HALT' : cpu.phase;
  elCyclesCount.textContent = String(cpu.cycles);

  if (assembled && assembled.lineMap[cpu.pc]) {
    elPcLineHint.textContent = `PC 0x${hex(cpu.pc, 3)} → L${assembled.lineMap[cpu.pc]}`;
  } else {
    elPcLineHint.textContent = `PC 0x${hex(cpu.pc, 3)}`;
  }
}

function renderListing() {
  if (!assembled || assembled.listing.length === 0) {
    elListing.innerHTML = '';
    elListingCount.textContent = '';
    return;
  }
  const rows = [];
  let instrCount = 0;
  for (const item of assembled.listing) {
    if (item.words) {
      let a = item.addr;
      for (const w of item.words) {
        const isPc = a === cpu.pc;
        const text = assembled.lineMap[a] ? disassemble(w) : `.word 0x${hex(w, 4)}`;
        rows.push(
          `<div class="listing-row${isPc ? ' active-pc' : ''}">
            <span class="listing-addr">${hex(a, 3)}:</span>
            <span class="listing-hex">${hex(w, 4)}</span>
            <span>${escapeHtml(text)}</span>
          </div>`
        );
        a += 2;
        instrCount++;
      }
    } else if (item.bytes) {
      const hexStr = item.bytes.slice(0, 4).map((b) => hex(b, 2)).join(' ') + (item.bytes.length > 4 ? '…' : '');
      rows.push(
        `<div class="listing-row">
          <span class="listing-addr">${hex(item.addr, 3)}:</span>
          <span class="listing-hex">${hexStr}</span>
          <span class="muted">${item.bytes.length} B</span>
        </div>`
      );
    }
  }
  elListing.innerHTML = rows.join('');
  elListingCount.textContent = `${instrCount} W`;
}

function renderTrace() {
  if (traceEntries.length === 0) {
    elTraceLog.innerHTML = `<div class="muted">${escapeHtml(t('traceEmpty'))}</div>`;
    return;
  }
  elTraceLog.innerHTML = traceEntries
    .map((ev) => {
      const cls = ev.phase === 'FETCH' ? 'fetch' : 'exec';
      const head = `${hex(ev.addr ?? 0, 3)} [${hex(ev.word ?? 0, 4)} ${ev.mnemonic || ''}]`;
      return `<div class="trace-entry"><span class="trace-tag ${cls}">${ev.phase}</span> <span class="muted">${escapeHtml(head)}</span> → ${escapeHtml(ev.ops.join(', '))}</div>`;
    })
    .join('');
  elTraceLog.scrollTop = elTraceLog.scrollHeight;
}

function byteToAscii(b) {
  return b >= 32 && b <= 126 ? String.fromCharCode(b) : '·';
}

function renderRam() {
  const onlyUsed = elRamOnlyUsed.checked;
  let addrs = [];
  if (onlyUsed) {
    const set = new Set(touchedAddrs);
    set.add(cpu.pc & 0xFFE);
    set.add(cpu.ar & 0xFFE);
    if (cpu.sp !== 0) set.add(cpu.sp & 0xFFE);
    for (let a = 0; a < MEM_SIZE; a += 2) {
      if (cpu.mem[a] !== 0 || cpu.mem[a + 1] !== 0) set.add(a);
    }
    addrs = Array.from(set).sort((a, b) => a - b);
  } else {
    let start = parseInt(elRamStart.value.trim(), 16);
    if (Number.isNaN(start) || start < 0) start = 0;
    start = Math.min(start & 0xFFE, MEM_SIZE - 2);
    const count = 64; // 128 bytes window
    for (let i = 0; i < count && start + i * 2 < MEM_SIZE; i++) {
      addrs.push(start + i * 2);
    }
  }

  const rows = addrs.map((a) => {
    const hi = cpu.mem[a];
    const lo = cpu.mem[a + 1];
    const word = (hi << 8) | lo;
    const isPc = a === (cpu.pc & 0xFFE);
    const isAr = a === (cpu.ar & 0xFFE);
    const isSp = cpu.sp !== 0 && a === (cpu.sp & 0xFFE);
    const cls = [isPc ? 'is-pc' : '', isAr ? 'is-ar' : '', isSp ? 'is-sp' : ''].filter(Boolean).join(' ');
    const badges =
      (isPc ? '<span class="badge-ptr badge-pc">PC</span>' : '') +
      (isAr ? '<span class="badge-ptr badge-ar">AR</span>' : '') +
      (isSp ? '<span class="badge-ptr badge-sp">SP</span>' : '');
    const ascii = byteToAscii(hi) + byteToAscii(lo);
    return `<tr class="${cls}">
      <td>${hex(a, 3)}${badges}</td>
      <td class="ram-word-cell" data-addr="${a}">${hex(word, 4)}</td>
      <td>${toSigned16(word)}</td>
      <td>${escapeHtml(disassemble(word))}</td>
      <td>${escapeHtml(ascii)}</td>
    </tr>`;
  });

  elRamBody.innerHTML = rows.join('');
}

function renderAll() {
  renderRegisters();
  renderListing();
  renderTrace();
  renderRam();
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// ---------- Event Listeners ----------

elEditor.addEventListener('input', updateLineNumbers);
elEditor.addEventListener('scroll', () => {
  elLineNumbers.scrollTop = elEditor.scrollTop;
});

elExampleSelect.addEventListener('change', () => {
  const ex = EXAMPLES.find((e) => e.id === elExampleSelect.value);
  if (ex) {
    elEditor.value = ex.code;
    updateLineNumbers();
    doAssemble();
  }
});

elBtnAssemble.addEventListener('click', doAssemble);
elBtnStepPhase.addEventListener('click', doStepPhase);
elBtnStep.addEventListener('click', doStep);
elBtnRun.addEventListener('click', toggleRun);
elBtnReset.addEventListener('click', doReset);
elBtnClearTrace.addEventListener('click', () => {
  traceEntries = [];
  renderTrace();
});

elRamOnlyUsed.addEventListener('change', renderRam);
elRamStart.addEventListener('change', () => {
  elRamOnlyUsed.checked = false;
  renderRam();
});

// Double-click RAM word to edit in place
elRamBody.addEventListener('dblclick', (e) => {
  const cell = e.target.closest('.ram-word-cell');
  if (!cell) return;
  const addr = Number(cell.dataset.addr);
  const current = hex(cpu.readWord(addr), 4);
  const input = prompt(`MEM[0x${hex(addr, 3)}] (4 hex digits):`, current);
  if (input === null) return;
  const val = parseInt(input.trim(), 16);
  if (Number.isNaN(val) || val < 0 || val > 0xFFFF) return;
  cpu.writeWord(addr, val);
  touchedAddrs.add(addr);
  renderAll();
});

// Tabs & URL routing
function activateTab(tabName, { updateUrl = true } = {}) {
  const validTab = document.getElementById(`view-${tabName}`) ? tabName : 'sim';
  document.querySelectorAll('.tab').forEach((tEl) => {
    const active = tEl.dataset.tab === validTab;
    tEl.classList.toggle('active', active);
    tEl.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('active', v.id === `view-${validTab}`);
  });
  if (updateUrl) {
    const hash = validTab === 'sim' ? '' : `#${validTab}`;
    if (window.location.hash !== hash) {
      history.pushState(null, '', window.location.pathname + window.location.search + hash);
    }
  }
}

function syncTabFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const hashTab = window.location.hash.replace(/^#(view-)?/, '');
  const tab = hashTab || params.get('tab') || 'sim';
  activateTab(tab, { updateUrl: false });
}

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => activateTab(tab.dataset.tab));
});

window.addEventListener('hashchange', syncTabFromUrl);
window.addEventListener('popstate', syncTabFromUrl);

// Language switch
document.querySelectorAll('.lang-btn').forEach((btn) => {
  btn.addEventListener('click', () => applyLanguage(btn.dataset.lang));
});

// Keyboard shortcut: Ctrl/Cmd + Enter to Assemble
elEditor.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    doAssemble();
  }
});

// Init
const initialLang = new URLSearchParams(window.location.search).get('lang');
applyLanguage(initialLang === 'en' ? 'en' : 'it');
syncTabFromUrl();
elEditor.value = EXAMPLES[0].code;
updateLineNumbers();
doAssemble();
