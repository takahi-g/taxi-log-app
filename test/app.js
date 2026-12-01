/**
 * TAXI Log Pro - Core Logic v3.0 (Editing Enabled)
 * -------------------------------------------
 */

// --- 1. UTILITIES ---
const DB = {
    save: (k, d) => localStorage.setItem(k, JSON.stringify(d)),
    load: (k, def) => {
        try {
            const item = localStorage.getItem(k);
            return item ? JSON.parse(item) : def;
        } catch (e) { return def; }
    },
    remove: (k) => localStorage.removeItem(k)
};

function safeJSON(key, fallback) {
    return DB.load(key, fallback);
}

// --- 2. CONFIG & STATE ---
const CONFIG = {
    MAX_LOGS: 100,
    GPS_TIMEOUT: 10000,
    TRACKING_INTERVAL: 30000,
    DUMMY_COORDS: [33.5002, 130.5168],
    
    // デフォルト目標設定
    DEFAULT_GOAL: 550000,
    DEFAULT_DAYS: 12,
    
    // 乗務・休憩のデフォルト設定
    DEFAULT_START_TIME: "08:00",
    DEFAULT_BREAK_HOURS: 3,
    DEFAULT_BREAK_MINUTES: 0,
    DEFAULT_STANDARD_WORK_HOURS: 19,
    DEFAULT_STANDARD_WORK_MINUTES: 40
};

const state = {};

const UI = {
    get: (id) => document.getElementById(id),
    render: (id, html) => { const el = UI.get(id); if (el) el.innerHTML = html; },
    show: (id, visible = true) => { const el = UI.get(id); if (el) el.style.display = visible ? 'flex' : 'none'; },
    active: (id, isActive = true) => { const el = UI.get(id); if (el) el.classList.toggle('active', isActive); }
};

const Formatter = {
    time: (date) => new Date(date).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }),
    currency: (val) => `¥${Number(val).toLocaleString()}`
};

// --- 8. ECO SYSTEM & EVENTS ---
function setupEventListeners() {
    ['calc', 'history', 'settings'].forEach(tab => {
        UI.get(`tab-${tab}`)?.addEventListener('click', () => {
            document.querySelectorAll('.view-content').forEach(v => v.classList.remove('active'));
            document.querySelectorAll('.tab-item').forEach(t => t.classList.remove('active'));
            UI.active(`view-${tab}`);
            UI.active(`tab-${tab}`);
            if (tab === 'calc' || tab === 'history') refreshCalc();
            window.scrollTo(0, 0);
        });
    });

    // 使い方モーダルの背景クリックで閉じる処理
    const handleHelpOutsideClick = (e) => {
        if (e.target === UI.get('help-modal')) {
            closeHelpModal();
        }
    };
    UI.get('help-modal')?.addEventListener('click', handleHelpOutsideClick);
    UI.get('help-modal')?.addEventListener('touchstart', handleHelpOutsideClick, { passive: true });
    initTheme();
}
function initTheme() {
    const darkmodeCheckbox = document.getElementById('setting-darkmode');
    const isDark = DB.load('taxi_v11_dark_mode', true);
    if (darkmodeCheckbox) {
        darkmodeCheckbox.checked = isDark;
        darkmodeCheckbox.addEventListener('change', (e) => {
            const dark = e.target.checked;
            DB.save('taxi_v11_dark_mode', dark);
            applyTheme(dark);
        });
    }
    applyTheme(isDark);
}
function applyTheme(isDark) {
    if (isDark) {
        document.body.classList.remove('light-theme');
        document.body.classList.add('dark-theme');
    } else {
        document.body.classList.remove('dark-theme');
        document.body.classList.add('light-theme');
    }
}

// --- 9. TAXI App (タク計) Integration Logic ---
let hasCelebratedToday = false;
const CELEB_DURATION = 5000; 

function startCelebration() {
    const overlay = document.getElementById('celebration-overlay');
    const text = document.getElementById('celebration-text');
    if (!overlay || !text) return;
    overlay.style.display = 'flex';
    setTimeout(() => {
        overlay.style.opacity = '1'; text.style.transform = 'scale(1)';
    }, 50);
    for (let i = 0; i < 150; i++) setTimeout(createConfetti, i * 20);
    setTimeout(() => { 
        overlay.style.opacity = '0'; 
        text.style.transform = 'scale(0.5)'; 
        setTimeout(() => { overlay.style.display = 'none'; }, 500);
    }, CELEB_DURATION);
}

function createConfetti() {
    const c = document.createElement('div'); c.className = 'confetti'; c.style.left = Math.random() * 100 + 'vw';
    c.style.backgroundColor = `hsl(${Math.random() * 360}, 100%, 50%)`;
    const dur = 3 + Math.random() * 2; c.style.animation = `confetti-fall ${dur}s linear forwards`;
    const size = Math.random() * 12 + 8; c.style.width = size + 'px'; c.style.height = (Math.random() > 0.5 ? size : size * 0.6) + 'px';
    c.style.borderRadius = Math.random() > 0.5 ? '2px' : '50%'; document.body.appendChild(c); setTimeout(() => c.remove(), dur * 1000);
}

function getRate(net) { if (net >= 550000) return 60.8; if (net >= 470000) return 57.9; return 55.0; }

function updateNormPreview() {
    const inputEl = document.getElementById('input-gross');
    const normEl = document.getElementById('disp-norm');
    const normGrossEl = document.getElementById('disp-norm-gross');
    if (!inputEl || !normEl) return;
    const inputVal = parseFloat(inputEl.value) || 0;
    const netInput = Math.floor(inputVal / 1.1);
    const currentNorm = parseFloat(normEl.getAttribute('data-base-norm')) || 0;
    const finalNorm = Math.max(0, currentNorm - netInput);
    normEl.innerText = Math.floor(finalNorm).toLocaleString();
    if (normGrossEl) {
        normGrossEl.innerText = Math.round(finalNorm * 1.1).toLocaleString();
    }
}

function refreshCalc(isSave = false) {
    const history = DB.load('taxi_v11_hist', []);
    const workDateEl = document.getElementById('work-date');
    if (!workDateEl) return;
    const selectedDate = workDateEl.value;
    if (!selectedDate) return;
    
    const dispDateTextEl = document.getElementById('disp-work-date-text');
    if (dispDateTextEl) {
        const [y, m, d] = selectedDate.split('-').map(Number);
        const dayOfWeek = ['日', '月', '火', '水', '木', '金', '土'][new Date(y, m - 1, d).getDay()];
        dispDateTextEl.innerText = `${y}年${String(m).padStart(2, '0')}月${String(d).padStart(2, '0')}日(${dayOfWeek})`;
    }
    const curMonth = selectedDate.substring(0, 7);
    
    // 選択された日付の年月をもとに月別目標を読み込む
    const [yPart, mPart] = selectedDate.split('-').map(Number);
    const mSets = getMonthlySettings(yPart, mPart);
    const sets = DB.load('taxi_v11_sets', { baseStartTime: "08:00", standardWorkHours: 19, standardWorkMinutes: 40 });
    const curGoal = mSets.goal;
    const curDays = mSets.days;

    const monthlyData = history.filter(h => h.date.startsWith(curMonth));
    const workedDates = [...new Set(monthlyData.map(h => h.date))];
    const workedCount = workedDates.length;
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const shiftWorkDateStr = getShiftWorkDate(now);
    const goalType = getDayGoalType(selectedDate);
    
    let todayTargetNet = mSets.weekdayGoal !== undefined ? mSets.weekdayGoal : 40000;
    if (goalType === 'fri') todayTargetNet = mSets.friGoal !== undefined ? mSets.friGoal : 60000;
    else if (goalType === 'sat') todayTargetNet = mSets.satGoal !== undefined ? mSets.satGoal : 60000;
    else if (goalType === 'sun') todayTargetNet = mSets.sunGoal !== undefined ? mSets.sunGoal : 60000;
    else if (goalType === 'holiday') todayTargetNet = mSets.holidayGoal !== undefined ? mSets.holidayGoal : 60000;
    else if (goalType === 'eve') todayTargetNet = mSets.eveGoal !== undefined ? mSets.eveGoal : 60000;
    
    const isCustomGoal = mSets.customGoals && mSets.customGoals[selectedDate] !== undefined;
    if (isCustomGoal) {
        todayTargetNet = mSets.customGoals[selectedDate];
    }
    
    const todayRecords = monthlyData.filter(h => h.date === selectedDate);
    const todayNetSum = todayRecords.reduce((sum, h) => sum + h.net, 0);
    
    const countBadge = document.getElementById('input-count-badge');
    if (countBadge) {
        countBadge.innerText = ` (${todayRecords.length + 1}件目)`;
    }
    const finalTodayNorm = Math.max(0, todayTargetNet - todayNetSum);
    
    const celebratedDates = DB.load('taxi_v11_celebrations', {});
    const isCelebrated = celebratedDates[selectedDate] === true;
    if (isSave && finalTodayNorm <= 0 && !isCelebrated && selectedDate === todayStr) {
        startCelebration();
        celebratedDates[selectedDate] = true;
        DB.save('taxi_v11_celebrations', celebratedDates);
    } else if (finalTodayNorm > 0 && isCelebrated) {
        delete celebratedDates[selectedDate];
        DB.save('taxi_v11_celebrations', celebratedDates);
    }
    const normEl = document.getElementById('disp-norm'); 
    const normGrossEl = document.getElementById('disp-norm-gross');
    if (normEl) {
        normEl.innerText = Math.floor(finalTodayNorm).toLocaleString();
        normEl.setAttribute('data-base-norm', finalTodayNorm + (isSave ? 0 : todayNetSum));
    }
    if (normGrossEl) {
        normGrossEl.innerText = Math.round(finalTodayNorm * 1.1).toLocaleString();
    }
    const progressEl = document.getElementById('disp-progress');
    if (progressEl) {
        let weekdayText = "平日目標";
        if (goalType === 'fri') weekdayText = "金曜目標";
        else if (goalType === 'sat') weekdayText = "土曜目標";
        else if (goalType === 'sun') weekdayText = "日曜目標";
        else if (goalType === 'holiday') weekdayText = "祝日目標";
        else if (goalType === 'eve') weekdayText = "祝前日目標";
        
        const suffix = isCustomGoal ? " <span style='color: var(--accent); font-weight: bold;'>(個別変更分反映済み)</span>" : "";
        progressEl.innerHTML = `今月: ${workedCount} / ${curDays} 回出勤 (本日目標: 税抜${todayTargetNet.toLocaleString()}円 [${weekdayText}])${suffix}`;
    }
    
    const todayGrossSum = todayRecords.reduce((s, h) => s + h.gross, 0);
    const todayCount = todayRecords.filter(h => !h.isCancel).length;
    const todaySumEl = document.getElementById('disp-today-sum');
    if (todaySumEl) {
        todaySumEl.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 8px; align-items: center; justify-content: center; width: 100%; padding: 5px 0;">
                <div style="display: flex; align-items: center; gap: 10px;">
                    <div style="font-size: 0.85rem; color: #aaa; font-weight: 600;">今日の合計売上</div>
                    <div style="font-size: 0.8rem; font-weight: 700; color: var(--ios-blue); background: rgba(10,132,255,0.15); border: 1px solid rgba(10,132,255,0.3); border-radius: 20px; padding: 2px 10px; white-space: nowrap;">${todayCount}件</div>
                </div>
                <div style="display: grid; grid-template-columns: auto 1fr auto; align-items: baseline; gap: 6px 8px; width: 100%; max-width: 320px;">
                    <div style="font-size: 0.8rem; color: #aaa; font-weight: 600; white-space: nowrap;">税抜</div>
                    <div style="color: #FFD700; font-size: 1.8rem; font-weight: 900; text-align: right; font-variant-numeric: tabular-nums;">${Math.round(todayGrossSum / 1.1).toLocaleString()}</div>
                    <div style="font-size: 0.9rem; color: #FFD700; font-weight: 700; white-space: nowrap;">円</div>
                    <div style="font-size: 0.8rem; color: #aaa; font-weight: 600; white-space: nowrap;">税込</div>
                    <div style="color: var(--success); font-size: 1.8rem; font-weight: 900; text-align: right; font-variant-numeric: tabular-nums;">${Math.floor(todayGrossSum).toLocaleString()}</div>
                    <div style="font-size: 0.9rem; color: var(--success); font-weight: 700; white-space: nowrap;">円</div>
                </div>
            </div>
        `;
    }

    // --- 乗務・時間売上ステータス（時給計算）の更新 ---
    const workState = loadWorkState(selectedDate);
    
    // UI要素の同期
    const startTimeInput = document.getElementById('work-start-time');
    const endTimeInput = document.getElementById('work-end-time');
    const dispEndTimeStatus = document.getElementById('disp-end-time-status');
    const btnActionEndTime = document.getElementById('btn-action-end-time');
    const breakMinutesInput = document.getElementById('input-break-minutes');
    const dispBreakHoursSpan = document.getElementById('disp-break-hours');
    
    if (startTimeInput) startTimeInput.value = workState.startTime;
    
    // 休憩履歴リストの同期・描画
    const breakHistoryList = document.getElementById('break-history-list');
    if (breakHistoryList) {
        breakHistoryList.style.display = 'block';
        let listHtml = '';
        if (workState.breaks && workState.breaks.length > 0) {
            listHtml = workState.breaks.map((b, i) => `
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom: 4px; border-bottom: 1px solid rgba(255,255,255,0.03); padding-bottom: 4px;">
                    <span>☕ 休憩${i+1}: ${b.start} 〜 ${b.end}</span>
                    <div style="display:flex; align-items:center; gap:8px;">
                        <span style="font-weight:bold; color:var(--accent); margin-right:4px;">${b.duration}分</span>
                        <button onclick="editBreakSession(${i})" style="background:none; border:none; font-size:1rem; cursor:pointer; padding:2px;">✏️</button>
                        <button onclick="deleteBreakSession(${i})" style="background:none; border:none; font-size:1rem; cursor:pointer; padding:2px;">🗑️</button>
                    </div>
                </div>
            `).join('');
            listHtml = `<div style="font-weight:bold; margin-bottom:8px; border-bottom:1px solid rgba(255,255,255,0.1); padding-bottom:4px; color:var(--text-main); font-size:0.85rem;">⏱️ 休憩時間セッション履歴</div>` + listHtml;
        }
        
        const addBtnHtml = `
            <div style="margin-top:10px; display:flex; justify-content:flex-end;">
                <button onclick="addManualBreakSession()" style="background: var(--bg-main); border:1px solid var(--border); color: var(--text-main); padding:6px 12px; border-radius:8px; font-size:0.8rem; font-weight:bold; cursor:pointer; display:flex; align-items:center; gap:4px; -webkit-tap-highlight-color: transparent;">➕ 休憩を手動追加</button>
            </div>
        `;
        breakHistoryList.innerHTML = listHtml + addBtnHtml;
    }
    
    if (endTimeInput && dispEndTimeStatus && btnActionEndTime) {
        if (workState.endTime) {
            endTimeInput.style.display = 'block';
            endTimeInput.value = workState.endTime;
            dispEndTimeStatus.style.display = 'none';
            btnActionEndTime.innerText = '戻す';
            btnActionEndTime.style.background = 'rgba(94, 92, 230, 0.15)';
            btnActionEndTime.style.color = '#5e5ce6';
        } else {
            endTimeInput.style.display = 'none';
            dispEndTimeStatus.style.display = 'block';
            btnActionEndTime.innerText = '退勤';
            btnActionEndTime.style.background = 'var(--accent)';
            btnActionEndTime.style.color = '#000';
            btnActionEndTime.style.border = 'none';
            btnActionEndTime.style.fontWeight = 'bold';
        }
    }

    // 経過時間の算出
    const [sh, sm] = workState.startTime.split(':').map(Number);
    const [sy, smonth, sday] = selectedDate.split('-').map(Number);
    const workStart = new Date(sy, smonth - 1, sday, sh, sm, 0, 0);

    let elapsedMinutes = 0;
    
    if (workState.endTime) {
        // 退勤時刻が登録されている場合
        const [eh, em] = workState.endTime.split(':').map(Number);
        let workEnd = new Date(sy, smonth - 1, sday, eh, em, 0, 0);
        // 退勤時刻が出勤時刻以下の場合は翌日とみなす（日付またぎ運行）
        if (workEnd <= workStart) {
            workEnd.setDate(workEnd.getDate() + 1);
        }
        const diffMs = workEnd - workStart;
        if (diffMs > 0) {
            elapsedMinutes = Math.floor(diffMs / 60000);
        }
    } else {
        // 乗務中（endTimeがnull）の場合、現在時刻との差分
        const diffMs = now - workStart;
        if (diffMs > 0) {
            elapsedMinutes = Math.floor(diffMs / 60000);
        }
        
        // 過去の日付、または標準勤務時間/残業上限を超える場合は設定された標準勤務時間を基準にする
        const stdWorkHours = sets.standardWorkHours !== undefined ? sets.standardWorkHours : 19;
        const stdWorkMinutes = sets.standardWorkMinutes !== undefined ? sets.standardWorkMinutes : 40;
        const stdTotalMinutes = stdWorkHours * 60 + stdWorkMinutes;
        const isCurrentShift = (selectedDate === todayStr || selectedDate === shiftWorkDateStr);
        const allowOvertime = sets.autoOvertimeCalc === true;
        const maxLimitMinutes = allowOvertime ? 1260 : stdTotalMinutes; // 残業自動加算ONなら21時間(1260分)、OFFなら標準時間(19h40m)

        if (elapsedMinutes > maxLimitMinutes || !isCurrentShift) {
            elapsedMinutes = stdTotalMinutes;
        }
    }

    // 現在計測中の休憩時間も加算する
    let activeBreakMinutes = 0;
    if (workState.activeBreakStarted) {
        const breakStart = new Date(workState.activeBreakStarted);
        const activeDiff = now - breakStart;
        if (activeDiff > 0) {
            activeBreakMinutes = Math.floor(activeDiff / 60000);
        }
        if (!activeBreakIntervalId) startBreakTimer();
    }

    const recordedBreakMinutes = workState.breakMinutes + activeBreakMinutes;

    // 案2: 休憩自動按分モード（autoBreakDeduction: true）
    let autoBreakMinutes = 0;
    if (sets.autoBreakDeduction) {
        const stdWorkHours = (sets.standardWorkHours !== undefined && !isNaN(sets.standardWorkHours)) ? sets.standardWorkHours : CONFIG.DEFAULT_STANDARD_WORK_HOURS;
        const stdWorkMinutes = (sets.standardWorkMinutes !== undefined && !isNaN(sets.standardWorkMinutes)) ? sets.standardWorkMinutes : CONFIG.DEFAULT_STANDARD_WORK_MINUTES;
        const stdTotalMinutes = Math.max(60, stdWorkHours * 60 + stdWorkMinutes); // 基準乗務時間（例: 19h40m = 1180分）

        const defBreakH = (sets.defaultBreakHours !== undefined && !isNaN(sets.defaultBreakHours)) ? sets.defaultBreakHours : CONFIG.DEFAULT_BREAK_HOURS;
        const defBreakM = (sets.defaultBreakMinutes !== undefined && !isNaN(sets.defaultBreakMinutes)) ? sets.defaultBreakMinutes : CONFIG.DEFAULT_BREAK_MINUTES;
        const targetBreakMinutes = Math.max(0, defBreakH * 60 + defBreakM); // 目標休憩時間（例: 3h = 180分）

        if (targetBreakMinutes > 0 && stdTotalMinutes > 0 && !isNaN(elapsedMinutes)) {
            const ratio = Math.min(1.0, elapsedMinutes / stdTotalMinutes);
            autoBreakMinutes = Math.round(targetBreakMinutes * ratio);
        }
    }

    // 手動/計測記録と自動按分のうち、大きい方を適用（手動休憩が上回ればそれを優先）
    const totalBreakMinutes = sets.autoBreakDeduction ? Math.max(recordedBreakMinutes, autoBreakMinutes) : recordedBreakMinutes;
    const actualWorkMinutes = Math.max(6, elapsedMinutes - totalBreakMinutes); // 最低6分（0.1時間）

    // 休憩時間表示の補足（自動按分中ならわかるように表示）
    if (dispBreakHoursSpan) {
        if (sets.autoBreakDeduction && autoBreakMinutes > recordedBreakMinutes) {
            dispBreakHoursSpan.innerHTML = `<span style="color:var(--accent); font-weight:bold;">${(totalBreakMinutes / 60).toFixed(1)}h</span> <small style="font-size:0.7rem; color:var(--text-muted);">(自動配分: ${autoBreakMinutes}分)</small>`;
            if (breakMinutesInput && document.activeElement !== breakMinutesInput) {
                breakMinutesInput.value = totalBreakMinutes;
            }
        } else {
            dispBreakHoursSpan.innerText = `${(totalBreakMinutes / 60).toFixed(1)}時間`;
            if (breakMinutesInput && document.activeElement !== breakMinutesInput) {
                breakMinutesInput.value = workState.breakMinutes;
            }
        }
    }
    
    let actualWorkHours = actualWorkMinutes / 60;
    const isManual = workState.manualWorkHours !== null && workState.manualWorkHours !== undefined;
    if (isManual) {
        actualWorkHours = workState.manualWorkHours;
    }

    const inputWorkHours = document.getElementById('input-work-hours');
    const btnResetWorkHours = document.getElementById('btn-reset-work-hours');
    if (inputWorkHours && document.activeElement !== inputWorkHours) {
        inputWorkHours.value = actualWorkHours.toFixed(1);
    }
    if (btnResetWorkHours) {
        btnResetWorkHours.style.display = isManual ? 'inline-block' : 'none';
    }

    // 時給の算出
    const hourlyNet = Math.round(todayNetSum / actualWorkHours);
    const hourlyGross = Math.round(todayGrossSum / actualWorkHours);

    const dispHourlyNetStrong = document.getElementById('disp-hourly-net');
    const dispHourlyGrossSpan = document.getElementById('disp-hourly-gross');
    const dispHourlyTitle = document.getElementById('disp-hourly-title');
    if (dispHourlyTitle) {
        if (sets.autoBreakDeduction && autoBreakMinutes > 0) {
            dispHourlyTitle.innerHTML = `現在の時間売上 <span style="color:var(--accent); font-size:0.7rem; font-weight:bold;">(実働換算: -${autoBreakMinutes}分)</span>`;
        } else {
            dispHourlyTitle.innerText = "現在の時間売上";
        }
    }
    if (dispHourlyNetStrong) dispHourlyNetStrong.innerText = `¥${hourlyNet.toLocaleString()} /h`;
    if (dispHourlyGrossSpan) dispHourlyGrossSpan.innerText = `¥${hourlyGross.toLocaleString()} /h`;

    // 手取り時給の計算 (歩合考慮)
    const dispHourlyIncomeLabel = document.getElementById('disp-hourly-income-label');
    const dispHourlyIncome = document.getElementById('disp-hourly-income');
    if (dispHourlyIncome) {
        const [yPart, mPart] = selectedDate.split('-').map(Number);
        const monthlyData = history.filter(h => h.date.startsWith(`${yPart}-${String(mPart).padStart(2,'0')}`));
        const totalNetVal = monthlyData.reduce((sum, h) => sum + h.net, 0);
        const rate = getRate(totalNetVal);
        
        const hourlyIncome = Math.round(hourlyNet * (rate / 100));
        
        if (dispHourlyIncomeLabel) dispHourlyIncomeLabel.innerText = `手取り時給 (暫定歩合: ${rate}%)`;
        dispHourlyIncome.innerText = `¥${hourlyIncome.toLocaleString()} /h`;
    }

    updateHistoryTab(history, sets);
    updateAnalytics();
}

function updateHistoryTab(history, sets) {
    const y = parseInt(document.getElementById('hist-year').value), m = parseInt(document.getElementById('hist-month').value);
    if (isNaN(y) || isNaN(m)) return;
    renderCalcCalendar(y, m, history);
    
    // 表示中月の月別目標をロード
    const mSets = getMonthlySettings(y, m);
    
    const fHist = history.filter(h => h.date.startsWith(`${y}-${String(m).padStart(2,'0')}`));
    const totalNet = fHist.reduce((sum, h) => sum + h.net, 0);
    const totalGross = fHist.reduce((sum, h) => sum + h.gross, 0);
    const rate = getRate(totalNet);
    const days = [...new Set(fHist.map(h => h.date))].length;
    document.getElementById('hist-label').innerText = `${y}年${m}月の合計`;
    document.getElementById('hist-rate').innerText = `暫定歩合: ${rate}%`;
    document.getElementById('hist-total-sales').innerText = Math.floor(totalNet).toLocaleString();
    const grossEl = document.getElementById('hist-total-sales-gross');
    if (grossEl) grossEl.innerText = Math.floor(totalGross).toLocaleString();
    document.getElementById('hist-avg-sales').innerText = (days > 0 ? Math.floor(totalNet/days) : 0).toLocaleString();
    document.getElementById('hist-target-avg').innerText = Math.floor(mSets.goal/mSets.days).toLocaleString();
    document.getElementById('hist-total-income').innerText = Math.floor(totalNet * (rate/100)).toLocaleString() + "円";
    
    // 累積目標（出勤した日それぞれの目標の合計）の算出
    const workedDates = [...new Set(fHist.map(h => h.date))];
    let accumulatedTargetNet = 0;
    workedDates.forEach(dateStr => {
        const goalType = getDayGoalType(dateStr);
        let dayTargetNet = mSets.weekdayGoal !== undefined ? mSets.weekdayGoal : 40000;
        if (goalType === 'fri') dayTargetNet = mSets.friGoal !== undefined ? mSets.friGoal : 60000;
        else if (goalType === 'sat') dayTargetNet = mSets.satGoal !== undefined ? mSets.satGoal : 60000;
        else if (goalType === 'sun') dayTargetNet = mSets.sunGoal !== undefined ? mSets.sunGoal : 60000;
        else if (goalType === 'holiday') dayTargetNet = mSets.holidayGoal !== undefined ? mSets.holidayGoal : 60000;
        else if (goalType === 'eve') dayTargetNet = mSets.eveGoal !== undefined ? mSets.eveGoal : 60000;
        accumulatedTargetNet += dayTargetNet;
    });

    const diffNet = totalNet - accumulatedTargetNet;
    const diffEl = document.getElementById('hist-target-diff');
    if (diffEl) {
        if (workedDates.length === 0) {
            diffEl.style.display = 'none';
        } else {
            diffEl.style.display = 'inline-block';
            if (diffNet >= 0) {
                diffEl.style.background = 'rgba(52, 199, 89, 0.15)'; // 薄い緑
                diffEl.style.color = '#34c759'; // iOSの緑
                diffEl.innerText = `目標比: +${Math.floor(diffNet).toLocaleString()}円`;
            } else {
                diffEl.style.background = 'rgba(255, 69, 58, 0.15)'; // 薄い赤
                diffEl.style.color = '#ff453a'; // iOSの赤
                diffEl.innerText = `目標比: -${Math.floor(Math.abs(diffNet)).toLocaleString()}円`;
            }
        }
    }
    const groups = {}; fHist.sort((a,b) => a.id - b.id).forEach(h => { if(!groups[h.date]) groups[h.date] = []; groups[h.date].push(h); });
    
    const selectedDate = getSelectedDateStr();
    const selectedGroup = groups[selectedDate];
    const detailsBox = document.getElementById('selected-day-details-box');
    
    if (detailsBox) {
        const [yPart, mPart, dPart] = selectedDate.split('-');
        const selWorkState = loadWorkState(selectedDate);
        let irregularBadgeHtml = '';
        if (selWorkState.isIrregular) {
            const noteText = selWorkState.irregularNote ? `: ${selWorkState.irregularNote}` : '';
            irregularBadgeHtml = `
                <div style="margin-top: 6px; font-size: 0.78rem; background: rgba(255, 159, 10, 0.15); border: 1px solid rgba(255, 159, 10, 0.4); color: #ff9f0a; padding: 3px 8px; border-radius: 6px; font-weight: bold; display: inline-flex; align-items: center; gap: 4px; max-width: 100%;">
                    <span>⚠️ </span>
                    <span class="marquee-box" style="max-width: 220px;"><span class="marquee-text">イレギュラー除外中${noteText}</span></span>
                </div>
            `;
        }

        if (selectedGroup && selectedGroup.length > 0) {
            const sumNet = selectedGroup.reduce((s, h) => s + h.net, 0);
            const sumGross = selectedGroup.reduce((s, h) => s + h.gross, 0);
            const itemsHtml = selectedGroup.map((h, i) => {
                if (h.isCancel) {
                    return `
                        <div class="detail-item" style="opacity: 0.8;">
                            <div style="font-size: 0.88rem; color: var(--ios-blue); font-weight: 700; width: 40px; flex-shrink: 0;">${i+1}件目</div>
                            <div style="font-size: 1rem; font-weight: 700; color: #ff453a; text-decoration: line-through; flex: 2; text-align: center;">キャンセル</div>
                            <div class="detail-actions">
                                <button class="btn-insert" onclick="insertCalcData(${h.id})">+</button>
                                <button class="btn-trash" onclick="deleteCalcData(${h.id})">🗑️</button>
                            </div>
                        </div>
                    `;
                }
                return `
                    <div class="detail-item">
                        <div style="font-size: 0.85rem; color: var(--ios-blue); font-weight: 700; width: 36px; flex-shrink: 0; white-space: nowrap;">${i+1}<span style="font-size: 0.72rem;">件</span></div>
                        <div style="color: #FFD700; font-weight: 700; font-size: 1.05rem; text-align: right; flex: 1; min-width: 0; white-space: nowrap;">
                            ${h.net.toLocaleString()}<span style="font-size: 0.75rem; font-weight: normal; color: var(--text-muted); margin-left: 1px;">円</span>
                        </div>
                        <div style="color: var(--success); font-weight: 700; font-size: 1.08rem; text-align: right; flex: 1.05; min-width: 0; white-space: nowrap;">
                            ${h.gross.toLocaleString()}<span style="font-size: 0.75rem; font-weight: normal; color: var(--text-muted); margin-left: 1px;">円</span>
                        </div>
                        <div class="detail-actions" style="margin-left: 4px;">
                            <button class="btn-insert" onclick="insertCalcData(${h.id})">+</button>
                            <button class="btn-pencil" onclick="editCalcData(${h.id})">✏️</button>
                            <button class="btn-trash" onclick="deleteCalcData(${h.id})">🗑️</button>
                        </div>
                    </div>
                `;
            }).reverse().join('');
            
            detailsBox.innerHTML = `
                <section class="card" style="margin-bottom: 0; padding: 15px 10px; border: 1px solid var(--accent); background: rgba(237, 180, 24, 0.03);">
                    <div style="border-bottom: 1px solid var(--border); padding-bottom: 10px; margin-bottom: 10px; display: flex; flex-direction: column; gap: 8px;">
                        <div style="display: flex; justify-content: space-between; align-items: center; gap: 4px; width: 100%;">
                            <h3 style="margin: 0; font-size: 0.9rem; color: var(--accent); flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">📌 選択中 (${mPart}/${dPart})</h3>
                            <div style="display: flex; gap: 4px; flex-shrink: 0;">
                                <button onclick="scrollToCalendarSection()" style="background: rgba(10, 132, 255, 0.15); border: 1px solid rgba(10, 132, 255, 0.35); color: var(--ios-blue); padding: 2px 6px; border-radius: 6px; font-size: 0.7rem; font-weight: bold; cursor: pointer; -webkit-tap-highlight-color: transparent;">📅 カレンダーへ ▼</button>
                                <button onclick="openIrregularModal('${selectedDate}')" style="background: rgba(255,159,10,0.15); border: 1px solid rgba(255,159,10,0.35); color: #ff9f0a; padding: 2px 6px; border-radius: 6px; font-size: 0.7rem; font-weight: bold; cursor: pointer; -webkit-tap-highlight-color: transparent;">⚠️ イレギュラー</button>
                            </div>
                        </div>
                        
                        <div style="display: flex; justify-content: space-between; align-items: center; background: rgba(255,255,255,0.03); padding: 6px 10px; border-radius: 8px; flex-wrap: nowrap;">
                            <div style="font-size: 0.78rem; color: var(--text-muted); font-weight: bold;">日計売上</div>
                            <div style="display: flex; align-items: center; gap: 10px; flex-shrink: 0;">
                                <span style="font-size: 0.98rem; font-weight: 800; color: #FFD700; white-space: nowrap;"><small style="font-size:0.75rem; font-weight:normal; color:var(--text-muted); margin-right:2px;">税抜</small>${Math.floor(sumNet).toLocaleString()}円</span>
                                <span style="font-size: 1.08rem; font-weight: 900; color: var(--success); white-space: nowrap;"><small style="font-size:0.75rem; font-weight:normal; color:var(--text-muted); margin-right:2px;">税込</small>${Math.floor(sumGross).toLocaleString()}円</span>
                            </div>
                        </div>
                        
                        ${irregularBadgeHtml}
                    </div>
                    <div class="day-details" style="display: block;">
                        <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.78rem; color: var(--text-muted); padding-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,0.08); margin-bottom: 4px;">
                            <div style="width: 36px; flex-shrink: 0;">件数</div>
                            <div style="color: #FFD700; font-weight: bold; flex: 1; text-align: right;">税抜 (金)</div>
                            <div style="color: var(--success); font-weight: bold; flex: 1.05; text-align: right;">税込 (緑)</div>
                            <div style="width: 98px; text-align: right; flex-shrink: 0;">操作</div>
                        </div>
                        ${itemsHtml}
                    </div>
                </section>
            `;
        } else {
            detailsBox.innerHTML = `
                <section class="card" style="margin-bottom: 0; padding: 15px; text-align: center; color: var(--text-muted); border: 1px solid var(--border);">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 4px; width: 100%; margin-bottom: 8px;">
                        <h3 style="margin: 0; font-size: 0.9rem; color: var(--text-muted); flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">📌 選択中 (${mPart}/${dPart})</h3>
                        <div style="display: flex; gap: 4px; flex-shrink: 0;">
                            <button onclick="scrollToCalendarSection()" style="background: rgba(10, 132, 255, 0.15); border: 1px solid rgba(10, 132, 255, 0.35); color: var(--ios-blue); padding: 2px 6px; border-radius: 6px; font-size: 0.7rem; font-weight: bold; cursor: pointer; -webkit-tap-highlight-color: transparent;">📅 カレンダーへ ▼</button>
                            <button onclick="openIrregularModal('${selectedDate}')" style="background: rgba(255,159,10,0.15); border: 1px solid rgba(255,159,10,0.35); color: #ff9f0a; padding: 2px 6px; border-radius: 6px; font-size: 0.7rem; font-weight: bold; cursor: pointer; -webkit-tap-highlight-color: transparent;">⚠️ イレギュラー</button>
                        </div>
                    </div>
                    ${irregularBadgeHtml}
                    <div style="font-size: 0.85rem; margin-top: 6px;">この日の売上記録はありません</div>
                </section>
            `;
        }
    }

    // アコーディオン履歴表示（選択された日付 selectedDate は除外する）
    const sortedDates = Object.keys(groups).sort().reverse().filter(d => d !== selectedDate);
    
    document.getElementById('history-groups').innerHTML = sortedDates.map(date => {
        const sum = groups[date].reduce((s, h) => s + h.net, 0);
        const dateState = loadWorkState(date);
        let irrBtnHtml = '';
        if (dateState.isIrregular) {
            const noteText = dateState.irregularNote ? `: ${dateState.irregularNote}` : '';
            irrBtnHtml = `
                <button onclick="event.stopPropagation(); openIrregularModal('${date}')" style="font-size: 0.72rem; background: rgba(255, 159, 10, 0.2); border: 1px solid rgba(255, 159, 10, 0.5); color: #ff9f0a; padding: 2px 7px; border-radius: 6px; font-weight: bold; margin-left: 6px; cursor: pointer; -webkit-tap-highlight-color: transparent; display: inline-flex; align-items: center;">
                    <span>⚠️ </span>
                    <span class="marquee-box"><span class="marquee-text">イレギュラー${noteText}</span></span>
                </button>
            `;
        } else {
            irrBtnHtml = `<button onclick="event.stopPropagation(); openIrregularModal('${date}')" style="font-size: 0.72rem; background: rgba(255, 255, 255, 0.05); border: 1px dashed rgba(255, 255, 255, 0.2); color: var(--text-muted); padding: 2px 7px; border-radius: 6px; font-weight: bold; margin-left: 6px; cursor: pointer; white-space: nowrap; -webkit-tap-highlight-color: transparent;">+ ⚠️ イレギュラー</button>`;
        }

        const dayHtml = groups[date].map((h, i) => {
            if (h.isCancel) {
                return `
                    <div class="detail-item" style="opacity: 0.8;">
                        <div style="font-size: 0.88rem; color: var(--ios-blue); font-weight: 700; width: 40px; flex-shrink: 0;">${i+1}件目</div>
                        <div style="font-size: 1rem; font-weight: 700; color: #ff453a; text-decoration: line-through; flex: 2; text-align: center;">キャンセル</div>
                        <div class="detail-actions">
                            <button class="btn-insert" onclick="insertCalcData(${h.id})">+</button>
                            <button class="btn-trash" onclick="deleteCalcData(${h.id})">🗑️</button>
                        </div>
                    </div>
                `;
            }
            return `
                <div class="detail-item">
                    <div style="font-size: 0.85rem; color: var(--ios-blue); font-weight: 700; width: 36px; flex-shrink: 0; white-space: nowrap;">${i+1}<span style="font-size: 0.72rem;">件</span></div>
                    <div style="color: #FFD700; font-weight: 700; font-size: 1.05rem; text-align: right; flex: 1; min-width: 0; white-space: nowrap;">
                        ${h.net.toLocaleString()}<span style="font-size: 0.75rem; font-weight: normal; color: var(--text-muted); margin-left: 1px;">円</span>
                    </div>
                    <div style="color: var(--success); font-weight: 700; font-size: 1.08rem; text-align: right; flex: 1.05; min-width: 0; white-space: nowrap;">
                        ${h.gross.toLocaleString()}<span style="font-size: 0.75rem; font-weight: normal; color: var(--text-muted); margin-left: 1px;">円</span>
                    </div>
                    <div class="detail-actions" style="margin-left: 4px;">
                        <button class="btn-insert" onclick="insertCalcData(${h.id})">+</button>
                        <button class="btn-pencil" onclick="editCalcData(${h.id})">✏️</button>
                        <button class="btn-trash" onclick="deleteCalcData(${h.id})">🗑️</button>
                    </div>
                </div>
            `;
        });
        dayHtml.reverse();
        const legendHtml = `<div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.78rem; color: var(--text-muted); padding-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,0.08); margin-bottom: 4px;"><div style="width: 36px; flex-shrink: 0;">件数</div><div style="color: #FFD700; font-weight: bold; flex: 1; text-align: right;">税抜 (金)</div><div style="color: var(--success); font-weight: bold; flex: 1.05; text-align: right;">税込 (緑)</div><div style="width: 98px; text-align: right; flex-shrink: 0;">操作</div></div>`;
        return `<div class="day-group" id="group-${date}"><div class="day-header" onclick="toggleCalcDay('${date}')"><span style="display:inline-flex; align-items:center;">${date.substring(5).replace('-','/')} ${irrBtnHtml} <span class="arrow" style="margin-left:4px;">▶</span></span><span style="font-weight:800; font-size:1.1rem;">${Math.floor(sum).toLocaleString()}円</span></div><div class="day-details">${legendHtml}${dayHtml.join('')}</div></div>`;
    }).join('') || '<div style="text-align:center;padding:20px;color:#8e8e93;">過去のデータなし</div>';
}

function editCalcData(id) {
    const h = DB.load('taxi_v11_hist', []); const item = h.find(x => x.id === id);
    if(item) {
        const newVal = prompt("売上(税込)を修正:", item.gross);
        if(newVal !== null && !isNaN(newVal) && newVal !== "") {
            item.gross = parseFloat(newVal); item.net = Math.floor(item.gross / 1.1);
            DB.save('taxi_v11_hist', h); refreshCalc();
        }
    }
}

function insertCalcData(targetId) {
    const h = DB.load('taxi_v11_hist', []);
    const targetItem = h.find(x => x.id === targetId);
    if (!targetItem) return;
    
    const date = targetItem.date;
    // この日の売上をID（件数）順に並べる
    const dayItems = h.filter(x => x.date === date).sort((a, b) => a.id - b.id);
    const targetIdx = dayItems.findIndex(x => x.id === targetId);
    if (targetIdx === -1) return;
    
    // 中間のIDを算出する
    const prevItem = targetIdx > 0 ? dayItems[targetIdx - 1] : null;
    const nextItem = dayItems[targetIdx];
    
    const prevId = prevItem ? prevItem.id : null;
    const nextId = nextItem.id;
    
    let newId;
    if (prevId) {
        newId = Math.floor((prevId + nextId) / 2);
        // 万が一IDの衝突（差が1以下）が起きた場合は、元のID群を1000単位で再配置して隙間を作る
        if (newId <= prevId || newId >= nextId) {
            alert("IDスペースの枯渇により割り込みに失敗しました。時間をおいて再度お試しいただくか、一度レコードを削除して入れ替えてください。");
            return;
        }
    } else {
        newId = nextId - 1000;
    }
    
    // プロンプトでの入力
    const displayNum = targetIdx + 1;
    const inputVal = prompt(`${displayNum}件目に売上を割り込み追加します。\n金額(税込)を入力、またはキャンセルにする場合は 'c' と入力してください:`);
    
    if (inputVal === null || inputVal.trim() === "") return;
    
    let gross = 0;
    let net = 0;
    let isCancel = false;
    
    if (inputVal.trim().toLowerCase() === 'c') {
        if (!confirm(`${displayNum}件目をキャンセル扱いで割り込ませますか？`)) {
            return;
        }
        isCancel = true;
    } else {
        gross = parseFloat(inputVal);
        if (isNaN(gross) || gross <= 0) {
            alert("有効な数値を入力してください。");
            return;
        }
        if (!confirm(`${displayNum}件目に税込 ${gross.toLocaleString()}円 を割り込み追加しますか？`)) {
            return;
        }
        net = Math.floor(gross / 1.1);
    }
    
    // 新しいレコードを追加
    h.push({
        id: newId,
        date: date,
        gross: gross,
        net: net,
        isCancel: isCancel
    });
    
    DB.save('taxi_v11_hist', h);
    refreshCalc(true);
}

function scrollToCalcDate(dateStr) {
    const workDateInput = document.getElementById('work-date');
    if (workDateInput) {
        workDateInput.value = dateStr;
        refreshCalc();
    }

    const el = document.getElementById(`group-${dateStr}`);
    if (el) {
        document.querySelectorAll('.day-group').forEach(g => g.classList.remove('open'));
        el.classList.add('open');
        const arrow = el.querySelector('.arrow');
        if (arrow) arrow.innerText = '▼';
    }

    // 画面の一番上（📌選択中の詳細カード）へスムーズスクロール
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function scrollToCalendarSection() {
    const el = document.getElementById('cal-section');
    if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function renderCalcCalendar(year, month, history) {
    const container = document.getElementById('cal-container'); container.innerHTML = '';
    const days = ['日','月','火','水','木','金','土']; days.forEach(d => container.innerHTML += `<div class="cal-day-label">${d}</div>`);
    const first = new Date(year, month - 1, 1).getDay(), last = new Date(year, month, 0).getDate();
    const workStates = DB.load('taxi_v11_work_states', {});
    for (let i = 0; i < first; i++) container.innerHTML += '<div></div>';
    for (let d = 1; d <= last; d++) {
        const dateStr = `${year}-${String(month).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
        const hasData = history.some(h => h.date === dateStr), isToday = dateStr === new Date().toISOString().split('T')[0] ? 'is-today' : '';
        const isIrr = workStates[dateStr] && workStates[dateStr].isIrregular;
        const irrMark = isIrr ? '<span style="position: absolute; top: 1px; right: 2px; font-size: 0.65rem;">⚠️</span>' : '';
        container.innerHTML += `<div class="cal-cell ${hasData ? 'has-data' : ''} ${isToday}" style="position: relative;" onclick="scrollToCalcDate('${dateStr}')">${d}${irrMark}</div>`;
    }
}

// --- 📅 日付選択用カレンダーポップアップの制御 ---
let datePickerYear = new Date().getFullYear();
let datePickerMonth = new Date().getMonth() + 1;

function openDatePickerModal() {
    const curDate = document.getElementById('work-date').value || new Date().toISOString().split('T')[0];
    const [y, m] = curDate.split('-').map(Number);
    datePickerYear = y;
    datePickerMonth = m;
    
    renderDatePickerCalendar(datePickerYear, datePickerMonth);
    document.getElementById('date-picker-modal').style.display = 'flex';
}

function closeDatePickerModal() {
    document.getElementById('date-picker-modal').style.display = 'none';
}

function changeDatePickerMonth(offset) {
    datePickerMonth += offset;
    if (datePickerMonth < 1) {
        datePickerMonth = 12;
        datePickerYear--;
    } else if (datePickerMonth > 12) {
        datePickerMonth = 1;
        datePickerYear++;
    }
    renderDatePickerCalendar(datePickerYear, datePickerMonth);
}

function selectDatePickerDate(dateStr) {
    document.getElementById('work-date').value = dateStr;
    closeDatePickerModal();
    refreshCalc();
}

function renderDatePickerCalendar(year, month) {
    document.getElementById('date-picker-month-label').innerText = `${year}年${String(month).padStart(2, '0')}月`;
    const container = document.getElementById('date-picker-calendar-container');
    container.innerHTML = '';
    
    const days = ['日','月','火','水','木','金','土'];
    days.forEach(d => {
        container.innerHTML += `<div class="cal-day-label" style="font-size:0.85rem; font-weight:bold; color:var(--text-muted); padding:5px 0;">${d}</div>`;
    });
    
    const first = new Date(year, month - 1, 1).getDay();
    const last = new Date(year, month, 0).getDate();
    
    for (let i = 0; i < first; i++) {
        container.innerHTML += '<div></div>';
    }
    
    const history = DB.load('taxi_v11_hist', []);
    const selectedDate = document.getElementById('work-date').value;
    
    for (let d = 1; d <= last; d++) {
        const dateStr = `${year}-${String(month).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
        const hasData = history.some(h => h.date === dateStr);
        const isSelected = dateStr === selectedDate;
        const isToday = dateStr === new Date().toISOString().split('T')[0];
        
        let cellStyle = `
            position: relative;
            padding: 8px 0;
            font-size: 1.05rem;
            font-weight: bold;
            border-radius: 10px;
            cursor: pointer;
            color: var(--text-main);
            background: transparent;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            height: 40px;
            box-sizing: border-box;
            -webkit-tap-highlight-color: transparent;
        `;
        
        if (isSelected) {
            cellStyle += 'border: 2px solid var(--ios-blue); background: rgba(0, 122, 255, 0.1);';
        } else if (isToday) {
            cellStyle += 'background: rgba(255,255,255,0.08);';
        }
        
        let dotHtml = '';
        if (hasData) {
            dotHtml = `<span style="position: absolute; bottom: 3px; width: 5px; height: 5px; background-color: var(--accent); border-radius: 50%;"></span>`;
            cellStyle += 'color: var(--accent);';
        }
        
        container.innerHTML += `
            <div style="${cellStyle}" onclick="selectDatePickerDate('${dateStr}')">
                ${d}
                ${dotHtml}
            </div>
        `;
    }
}

function saveCalcData(isCancel = false) { 
    const date = document.getElementById('work-date').value;
    const h = DB.load('taxi_v11_hist', []);
    
    if (isCancel) {
        // 現在の件数を取得して確認メッセージを表示
        const todayRecords = h.filter(x => x.date === date);
        const nextCount = todayRecords.length + 1;
        if (!confirm(`${nextCount}件目をキャンセル扱いにしますか？`)) {
            return;
        }
        
        h.push({ id: Date.now(), date, gross: 0, net: 0, isCancel: true });
        DB.save('taxi_v11_hist', h);
        refreshCalc(true);
    } else {
        const gross = parseFloat(document.getElementById('input-gross').value);
        if (!gross) return;
        h.push({ id: Date.now(), date, gross, net: Math.floor(gross/1.1) });
        DB.save('taxi_v11_hist', h);
        document.getElementById('input-gross').value = '';
        refreshCalc(true);
    }
}

function deleteCalcData(id) { if(confirm('消去しますか？')) { const h = DB.load('taxi_v11_hist', []); DB.save('taxi_v11_hist', h.filter(x => x.id !== id)); refreshCalc(); } }
function toggleAutoBreakDeduction(checked) {
    try {
        const sets = DB.load('taxi_v11_sets', {
            goal: CONFIG.DEFAULT_GOAL,
            days: CONFIG.DEFAULT_DAYS,
            baseStartTime: CONFIG.DEFAULT_START_TIME,
            standardWorkHours: CONFIG.DEFAULT_STANDARD_WORK_HOURS,
            standardWorkMinutes: CONFIG.DEFAULT_STANDARD_WORK_MINUTES
        });
        sets.autoBreakDeduction = !!checked;
        DB.save('taxi_v11_sets', sets);
        refreshCalc();
    } catch (e) {
        console.error('Failed to toggle auto break deduction:', e);
    }
}

function toggleAutoOvertimeCalc(checked) {
    try {
        const sets = DB.load('taxi_v11_sets', {
            goal: CONFIG.DEFAULT_GOAL,
            days: CONFIG.DEFAULT_DAYS,
            baseStartTime: CONFIG.DEFAULT_START_TIME,
            standardWorkHours: CONFIG.DEFAULT_STANDARD_WORK_HOURS,
            standardWorkMinutes: CONFIG.DEFAULT_STANDARD_WORK_MINUTES
        });
        sets.autoOvertimeCalc = !!checked;
        DB.save('taxi_v11_sets', sets);
        refreshCalc();
    } catch (e) {
        console.error('Failed to toggle auto overtime calc:', e);
    }
}

function saveCalcSettings() {
    try {
        const sets = DB.load('taxi_v11_sets', {
            goal: CONFIG.DEFAULT_GOAL,
            days: CONFIG.DEFAULT_DAYS,
            baseStartTime: CONFIG.DEFAULT_START_TIME,
            standardWorkHours: CONFIG.DEFAULT_STANDARD_WORK_HOURS,
            standardWorkMinutes: CONFIG.DEFAULT_STANDARD_WORK_MINUTES
        });
        
        const setYearEl = document.getElementById('set-year');
        const setMonthEl = document.getElementById('set-month');
        const sy = setYearEl ? parseInt(setYearEl.value) : NaN;
        const sm = setMonthEl ? parseInt(setMonthEl.value) : NaN;
        
        if (!isNaN(sy) && !isNaN(sm)) {
            if (!sets.monthly) sets.monthly = {};
            const key = `${sy}-${String(sm).padStart(2, '0')}`;
            const goalEl = document.getElementById('set-goal');
            const daysEl = document.getElementById('set-days');
            const weekdayGoalEl = document.getElementById('set-weekday-goal');
            const friGoalEl = document.getElementById('set-fri-goal');
            const satGoalEl = document.getElementById('set-sat-goal');
            const sunGoalEl = document.getElementById('set-sun-goal');
            const holidayGoalEl = document.getElementById('set-holiday-goal');
            const eveGoalEl = document.getElementById('set-eve-goal');

            sets.monthly[key] = {
                goal: (goalEl && parseFloat(goalEl.value)) || CONFIG.DEFAULT_GOAL,
                days: (daysEl && parseFloat(daysEl.value)) || CONFIG.DEFAULT_DAYS,
                weekdayGoal: (weekdayGoalEl && parseFloat(weekdayGoalEl.value)) || 40000,
                friGoal: (friGoalEl && parseFloat(friGoalEl.value)) || 60000,
                satGoal: (satGoalEl && parseFloat(satGoalEl.value)) || 60000,
                sunGoal: (sunGoalEl && parseFloat(sunGoalEl.value)) || 60000,
                holidayGoal: (holidayGoalEl && parseFloat(holidayGoalEl.value)) || 60000,
                eveGoal: (eveGoalEl && parseFloat(eveGoalEl.value)) || 60000,
                workDates: (sets.monthly[key] && sets.monthly[key].workDates) ? sets.monthly[key].workDates : []
            };
            if (typeof syncGoalWithMonthlyRates === 'function') {
                syncGoalWithMonthlyRates(sets, key);
            }
        }
        
        const baseStartEl = document.getElementById('set-base-start-time');
        if (baseStartEl && baseStartEl.value) sets.baseStartTime = baseStartEl.value;
        const cutOffEl = document.getElementById('set-cutoff-time');
        if (cutOffEl && cutOffEl.value) sets.dayCutOffTime = cutOffEl.value;
        
        const stdHEl = document.getElementById('set-standard-work-hours');
        const stdMEl = document.getElementById('set-standard-work-minutes');
        if (stdHEl && !isNaN(parseFloat(stdHEl.value))) sets.standardWorkHours = parseFloat(stdHEl.value);
        if (stdMEl && !isNaN(parseFloat(stdMEl.value))) sets.standardWorkMinutes = parseFloat(stdMEl.value);

        const defBreakHEl = document.getElementById('set-default-break-hours');
        const defBreakMEl = document.getElementById('set-default-break-minutes');
        if (defBreakHEl && !isNaN(parseFloat(defBreakHEl.value))) sets.defaultBreakHours = parseFloat(defBreakHEl.value);
        if (defBreakMEl && !isNaN(parseFloat(defBreakMEl.value))) sets.defaultBreakMinutes = parseFloat(defBreakMEl.value);

        const autoBreakEl = document.getElementById('set-auto-break-deduction');
        if (autoBreakEl) {
            sets.autoBreakDeduction = autoBreakEl.checked;
        }

        const autoOvertimeEl = document.getElementById('set-auto-overtime-calc');
        if (autoOvertimeEl) {
            sets.autoOvertimeCalc = autoOvertimeEl.checked;
        }
        
        DB.save('taxi_v11_sets', sets);
        refreshCalc();
    } catch (err) {
        console.error('saveCalcSettings error:', err);
    }
}

function applyQuickGoal(type) {
    if (type === 'other') {
        const val = document.getElementById('quick-other').value;
        if (val === '') return;
        ['set-fri-goal', 'set-sat-goal', 'set-sun-goal', 'set-holiday-goal', 'set-eve-goal'].forEach(id => {
            const target = document.getElementById(id);
            if (target) target.value = val;
        });
        saveCalcSettings();
    }
}
function toggleCalcDay(dateStr) {
    const el = document.getElementById(`group-${dateStr}`);
    if (el) {
        el.classList.toggle('open');
        const arrow = el.querySelector('.arrow');
        if (arrow) {
            arrow.innerText = el.classList.contains('open') ? '▼' : '▶';
        }
    }
}
async function compressBackupString(str) {
    if (typeof CompressionStream !== 'undefined') {
        try {
            const stream = new Blob([new TextEncoder().encode(str)]).stream().pipeThrough(new CompressionStream('gzip'));
            const response = new Response(stream);
            const blob = await response.blob();
            const buffer = await blob.arrayBuffer();
            const bytes = new Uint8Array(buffer);
            let binary = '';
            const len = bytes.byteLength;
            for (let i = 0; i < len; i += 8192) {
                binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + 8192, len)));
            }
            return 'GZ:' + btoa(binary);
        } catch (e) {
            console.warn('CompressionStream failed, fallback to plain Base64', e);
        }
    }
    return btoa(unescape(encodeURIComponent(str)));
}

async function decompressBackupString(code) {
    const trimmed = code.trim();
    if (trimmed.startsWith('GZ:') && typeof DecompressionStream !== 'undefined') {
        const rawB64 = trimmed.slice(3).trim();
        const binary = atob(rawB64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        const response = new Response(stream);
        return await response.text();
    } else {
        const decoded = atob(trimmed);
        return decodeURIComponent(escape(decoded));
    }
}

async function getBackupPayloadString() {
    const h = localStorage.getItem('taxi_v11_hist') || '[]';
    const s = localStorage.getItem('taxi_v11_sets') || '{}';
    const w = localStorage.getItem('taxi_v11_work_states') || '{}';
    const rawJson = JSON.stringify({ h, s, w });
    try {
        return await compressBackupString(rawJson);
    } catch (e) {
        return btoa(unescape(encodeURIComponent(rawJson)));
    }
}

async function applyBackupPayloadString(code) {
    const trimmed = (code || '').trim();
    if (!trimmed) throw new Error('バックアップデータが空です');

    let parsed = null;
    // もし生のJSONファイルだった場合にも対応
    if (trimmed.startsWith('{')) {
        parsed = JSON.parse(trimmed);
    } else {
        const jsonStr = await decompressBackupString(trimmed);
        parsed = JSON.parse(jsonStr);
    }

    const histData = typeof parsed.h === 'string' ? JSON.parse(parsed.h) : parsed.h;
    const setsData = typeof parsed.s === 'string' ? JSON.parse(parsed.s) : parsed.s;
    const workData = parsed.w ? (typeof parsed.w === 'string' ? JSON.parse(parsed.w) : parsed.w) : null;

    if (!Array.isArray(histData)) {
        throw new Error('売上履歴データの形式が正しくありません');
    }

    DB.save('taxi_v11_hist', histData);
    if (setsData) {
        DB.save('taxi_v11_sets', setsData);
    }
    if (workData) {
        DB.save('taxi_v11_work_states', workData);
    }

    const histCount = histData.length;
    alert(`データを正常に復元しました！\n(売上履歴: ${histCount}件を取り込みました)`);
    location.reload();
}

async function copyBackup() {
    const b = await getBackupPayloadString();
    const countInfo = b.length.toLocaleString() + '文字';
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(b).then(() => {
            alert(`バックアップコード（${countInfo}）をクリップボードにコピーしました！そのまま貼り付けて復元してください。`);
        }).catch(err => {
            prompt('コピーに失敗しました。お手数ですが以下のコードを全選択してコピーしてください：', b);
        });
    } else {
        prompt('以下のバックアップコードを全選択してコピーしてください：', b);
    }
}

async function restoreBackup() {
    const s = prompt('復元するバックアップコードを貼り付けてください：');
    if (!s) return;
    try {
        await applyBackupPayloadString(s);
    } catch(e) {
        alert('データの復元に失敗しました。正しいコードを入力してください。\nエラー詳細: ' + e.message);
    }
}

async function saveBackupFile() {
    try {
        const b = await getBackupPayloadString();
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        const fileName = `taxi_backup_${y}${m}${d}_${hh}${mm}.txt`;

        const blob = new Blob([b], { type: 'text/plain;charset=utf-8' });
        const sizeKB = Math.max(1, Math.round(blob.size / 1024));

        // iOS / iPadOS 判定（iPhoneでは共有メニューから「“ファイル”に保存」するのが最短）
        const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
                      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

        if (isIOS) {
            try {
                const file = new File([blob], fileName, { type: 'text/plain' });
                if (navigator.canShare && navigator.canShare({ files: [file] })) {
                    await navigator.share({
                        files: [file],
                        title: 'TAXI Log Pro バックアップ'
                    });
                    return;
                }
            } catch (shareErr) {
                // ユーザーが共有メニューをキャンセルした場合は終了
                if (shareErr && shareErr.name === 'AbortError') {
                    return;
                }
                console.warn('iOS Web Share API failed, falling back to download:', shareErr);
            }
        }

        // Android / PC では端末のダウンロードフォルダへ直接保存
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        }, 1500);
        alert(`バックアップファイルをダウンロード保存しました！\nファイル名: ${fileName}\nサイズ: 約 ${sizeKB} KB`);
    } catch (e) {
        alert('バックアップファイルの作成に失敗しました。\nエラー詳細: ' + e.message);
    }
}

function triggerRestoreBackupFile() {
    const input = document.getElementById('backup-file-input');
    if (input) {
        input.value = '';
        input.click();
    }
}

async function handleRestoreBackupFile(event) {
    const file = event.target && event.target.files ? event.target.files[0] : null;
    if (!file) return;
    try {
        const text = await file.text();
        await applyBackupPayloadString(text);
    } catch (e) {
        alert('ファイルからの復元に失敗しました。正しいバックアップファイルを選択してください。\nエラー詳細: ' + e.message);
    } finally {
        if (event.target) event.target.value = '';
    }
}

function exportCSV() {
    const hist = DB.load('taxi_v11_hist', []);
    if (hist.length === 0) {
        alert("書き出す売上データがありません。");
        return;
    }

    // 日付順にソート (古い順)
    hist.sort((a, b) => a.date.localeCompare(b.date));

    const workStates = DB.load('taxi_v11_work_states', {});

    // CSVヘッダー
    let csvContent = "日付,曜日,売上金額(税抜),売上金額(税込),休憩時間(分),乗務開始時刻,乗務終了時刻\r\n";

    const weekdayNames = ["日", "月", "火", "水", "木", "金", "土"];

    hist.forEach(item => {
        const dateStr = item.date;
        const d = new Date(dateStr);
        const dayOfWeek = weekdayNames[isNaN(d.getTime()) ? 0 : d.getDay()];
        
        const stateObj = workStates[dateStr] || {};
        const startTime = stateObj.startTime || "";
        const endTime = stateObj.endTime || "";
        const breakMin = stateObj.breakMinutes !== undefined ? stateObj.breakMinutes : "";

        const row = [
            dateStr,
            dayOfWeek,
            item.net,
            item.gross,
            breakMin,
            startTime,
            endTime
        ].map(val => `"${String(val).replace(/"/g, '""')}"`).join(",");

        csvContent += row + "\r\n";
    });

    // Excelの文字化けを防ぐためにBOM（\uFEFF）を付与してUTF-8として出力
    const bom = new Uint8Array([0xEF, 0xBB, 0xBF]);
    const blob = new Blob([bom, csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement("a");
    const today = new Date().toISOString().split('T')[0].replace(/-/g, "");
    a.href = url;
    a.download = `taxi_sales_history_${today}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function openHelpModal() {
    UI.show('help-modal', true);
}

function closeHelpModal() {
    UI.show('help-modal', false);
}

const APP_UPDATE_INFO = {
    version: "3.3.2",
    date: "3.3.2 (2026/12/01)",
    title: "🎉 アップデートのお知らせ (Ver: 3.3.2 - 2026/12/01)",
    silent: true, // ポップアップは表示しない（カードのみに表示）
    details: [
        "💾 【バックアップの超軽量化】バックアップコードの自動圧縮に対応し、文字数を従来の約10分の1に大幅短縮しました！（※過去に保存した圧縮前のバックアップコードもそのまま復元できます）",
        "📂 【ファイルでのバックアップ保存・復元】文字のコピー＆貼り付けなしで、バックアップデータをファイルとして直接保存・読み込み復元ができるようになりました！（iPhoneは「ファイル」アプリ、Androidはダウンロードフォルダへ保存してお使いいただけます）"
    ],
    history: [
        {
            date: "3.3.1 (2026/11/20)",
            details: [
                "⏱️ 【新機能】残業時間の自動計算（最大21時間）に対応！標準乗務時間（19時間40分）を超えて残業する場合でも、最大21時間（法令・就業規則上限）までリアルタイムに実稼働時間と時給をカウントアップできるようになりました。",
                "⚙️ 【オン/オフ設定】『設定』タブに『⏱️ 残業時間の自動計算 (最大21時間)』スイッチを追加しました（初期状態はOFFです。従来通り19時間40分でストップしたい場合はOFFのままお使いいただけます）。"
            ]
        },
        {
            date: "3.3.0 (2026/10/27)",
            details: [
                "☕ 【新機能】休憩の自動配分モードを追加！休憩の手入力や計測が面倒な方用に、標準乗務時間（19時間40分）の経過に合わせて自動で3時間になるよう休憩時間を少しずつ差し引き、リアルタイムに実稼働時給を計算・表示できるようになりました。",
                "⚙️ 【簡単切り替え】『設定』タブの『☕ 休憩の自動配分モード』からいつでもON/OFFを切り替えられます（※初期状態はOFFです）。休憩予定時間や乗務時間もお好みに合わせて調整可能です。"
            ]
        },
        {
            date: "3.2.8",
            details: [
                "🎨 【UIの変更】曜日別分析の平均数字の拡大、詳細履歴のボタンはみ出し防止など、画面の表示バランスを調整しました。"
            ]
        },
        {
            date: "3.2.7",
            details: [
                "📊 【曜日別分析の精度UP】営業中（本日）の途中データを曜日別集計から自動除外！途中経過による一時的な平均時給・売上の低下を防ぎ、確定データのみで正しい実力平均が確認できるようになりました。"
            ]
        },
        {
            date: "3.2.6",
            details: [
                "⚠️ 【イレギュラー設定＆メモ】台風・早退・体調不良などのイレギュラー日を理由メモ付きで簡単に設定・記録できるようになりました！",
                "📊 【イレギュラー除外＆年・月グループ表示】曜日分析に『⚠️ イレギュラー日を除外』スイッチを追加！突発的な日のデータを外し『本来の実力平均』を算出できます。"
            ]
        },
        {
            date: "08/14 21:00",
            details: [
                "📊 【曜日分析の表示切り替え】詳細履歴タブの曜日別集計の上に、お好みに合わせて切り替えられる『📋 表形式』と『📊 グラフ』ボタンを導入しました！",
                "💡 【得意・苦手メーターの判定基準】最も平均時給の高い曜日(100%)を基準とし、各曜日の時給効率に応じて『超得意』『得意』『普通』『苦手傾向』の4段階で自動可視化します。"
            ]
        },
        {
            date: "07/17 13:22",
            details: [
                "☕ 休憩時間の手動追加に、5分単位の微調整やクイック設定ができる専用モーダルを導入しました！",
                "❌ 売上入力の横に『キャンセル』ボタンを配置しました！"
            ]
        },
        {
            date: "07/13 12:08",
            details: [
                "📝 売上入力の横に、現在何件目の入力かが一目でわかる『(◯件目)』バッジを追加しました！",
                "📊 詳細履歴タブに、今現在の出勤日数に応じた目標との差額を示す『目標比 (＋ー金額)』の表示機能を追加しました！"
            ]
        },
        {
            date: "07/09 18:53",
            details: [
                "📊 売上目標を曜日・祝日（平日/金/土/日/祝/祝前日）ごとに個別設定できるようになりました！",
                "⚡ 金〜日や祝日などの『平日以外』の目標金額を、まとめて一括入力できるコピー機能を追加！",
                "📱 画面全体の文字サイズを約15%大きくし、数字やテキストがより見やすくなりました！"
            ]
        },
        {
            date: "07/07 16:43",
            details: [
                "✍️ 実稼働時間の手動入力・編集に対応しました！(「自動に戻す」ボタンでリセットも可能)",
                "✨ アプリアイコンのデザインを高級感あるゴールド仕様にリニューアルしました！",
                "📦 バックアップ・復元処理で、休憩時間や乗務詳細も完璧に引き継げるよう機能を改善しました！"
            ]
        },
        {
            date: "07/02 17:25",
            details: [
                "☕ 休憩時間の手動追加に対応しました！(売上計算の履歴エリアから追加できます)",
                "📊 Excelやスプレッドシート用CSV書き出しに対応しました！(設定から出力できます)",
                "⚙️ 設定の目標入力の順序を整理し、平日・週末の目標を上に変更しました！",
                "📖 アプリ内に『使い方ガイド』を新設しました！"
            ]
        }
    ]
};

function checkAndShowUpdateModal() {
    const infoList = document.getElementById('update-info-list');
    if (infoList) {
        infoList.innerHTML = `
            <div style="font-weight:bold; color:var(--text-main); margin-bottom:4px;">最新 Ver: ${APP_UPDATE_INFO.date}</div>
            ${APP_UPDATE_INFO.details.map(d => `<div style="display:flex; gap:6px; align-items:flex-start;"><span>•</span><span>${d}</span></div>`).join('')}
            
            <details style="margin-top: 10px; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 10px;">
                <summary style="cursor: pointer; font-size: 0.75rem; color: var(--ios-blue); font-weight: bold; outline: none; -webkit-tap-highlight-color: transparent;">📜 過去のアップデート履歴を表示</summary>
                <div style="margin-top: 8px; display: flex; flex-direction: column; gap: 8px; padding-left: 4px;">
                    ${APP_UPDATE_INFO.history.map(h => `
                        <div style="border-bottom: 1px dashed rgba(255,255,255,0.05); padding-bottom: 6px; margin-bottom: 4px;">
                            <div style="font-weight: bold; color: var(--text-main); font-size: 0.75rem; margin-bottom: 2px;">Ver: ${h.date}</div>
                            ${h.details.map(d => `<div style="display:flex; gap:6px; align-items:flex-start; font-size: 0.75rem;"><span>•</span><span>${d}</span></div>`).join('')}
                        </div>
                    `).join('')}
                </div>
            </details>
        `;
    }

    const lastSeen = localStorage.getItem('taxi_last_seen_version');
    if (!APP_UPDATE_INFO.silent && lastSeen !== APP_UPDATE_INFO.version && lastSeen !== "20260717_1322" && lastSeen !== "20260717_1325") {
        const titleEl = document.getElementById('update-modal-title');
        const detailsEl = document.getElementById('update-modal-details');
        if (titleEl && detailsEl) {
            titleEl.innerText = APP_UPDATE_INFO.title;
            detailsEl.innerHTML = APP_UPDATE_INFO.details.map(d => `<div style="margin-bottom:8px; display:flex; gap:6px; align-items:flex-start;"><span>•</span><span>${d}</span></div>`).join('');
            UI.show('update-modal', true);
        }
    }
}

function confirmUpdateViewed() {
    localStorage.setItem('taxi_last_seen_version', APP_UPDATE_INFO.version);
    UI.show('update-modal', false);
}

const APP_VERSION_INFO = {
    test: "12/01 12:30", // テスト用の日付時間
    prod: "3.3.2"       // Formally updated prod version
};

function applyEnvironmentBranding() {
    const isTestEnv = window.location.pathname.includes('/test/');
    const versionEl = document.querySelector('.app-version');
    
    if (isTestEnv) {
        // ヘッダーロゴの書き換え
        const logoTitle = document.querySelector('.logo h1');
        if (logoTitle) {
            logoTitle.innerHTML = 'TAXI Log <span>Pro (TEST)</span>';
        }
        // ブラウザのタブタイトル書き換え
        document.title = "TAXI Log Pro (TEST)";
        
        // アプリケーションアイコンの動的書き換え
        const appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
        const favicon = document.querySelector('link[rel="icon"]');
        if (appleIcon) appleIcon.href = "test-icon.png";
        if (favicon) favicon.href = "test-icon.png";
        
        // バージョン表示をテスト時間にする
        if (versionEl) versionEl.innerText = `Ver: ${APP_VERSION_INFO.test}`;
    } else {
        // 本番環境ではバージョン番号を表示する
        if (versionEl) versionEl.innerText = `Ver: ${APP_VERSION_INFO.prod}`;
    }
}

function getShiftWorkDate(d = new Date()) {
    const sets = DB.load('taxi_v11_sets', { dayCutOffTime: "08:00" });
    const cutOffTime = sets.dayCutOffTime || "08:00";
    const [cutHour, cutMinute] = cutOffTime.split(':').map(Number);
    
    const currentMinutes = d.getHours() * 60 + d.getMinutes();
    const cutOffMinutes = (isNaN(cutHour) ? 8 : cutHour) * 60 + (isNaN(cutMinute) ? 0 : cutMinute);
    
    let targetDate = new Date(d);
    if (currentMinutes < cutOffMinutes) {
        targetDate.setDate(targetDate.getDate() - 1);
    }
    
    const y = targetDate.getFullYear();
    const m = String(targetDate.getMonth() + 1).padStart(2, '0');
    const day = String(targetDate.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

document.addEventListener('DOMContentLoaded', () => {
    applyEnvironmentBranding();
    setInterval(() => UI.render('live-clock', new Date().toLocaleTimeString('ja-JP', { hour12: false })), 1000);
    setupEventListeners();

    // 目標売上モーダル用の入力同期リスナー
    const inputGoalNet = document.getElementById('input-goal-net');
    const inputGoalGross = document.getElementById('input-goal-gross');
    if (inputGoalNet && inputGoalGross) {
        inputGoalNet.addEventListener('input', () => {
            const netVal = parseFloat(inputGoalNet.value);
            if (!isNaN(netVal)) {
                inputGoalGross.value = Math.round(netVal * 1.1);
            } else {
                inputGoalGross.value = '';
            }
        });
        inputGoalGross.addEventListener('input', () => {
            const grossVal = parseFloat(inputGoalGross.value);
            if (!isNaN(grossVal)) {
                inputGoalNet.value = Math.round(grossVal / 1.1);
            } else {
                inputGoalNet.value = '';
            }
        });
    }

    // Initialize TAXI App calculator inputs (締め時間を考慮した勤務日を自動初期セット)
    const workDateInput = UI.get('work-date');
    if (workDateInput) {
        workDateInput.value = getShiftWorkDate();
    }
    const yr = UI.get('hist-year'), mt = UI.get('hist-month');
    if (yr && mt) {
        for(let y=new Date().getFullYear(); y>=2024; y--) { let o = document.createElement('option'); o.value=y; o.text=y+'年'; yr.add(o); }
        for(let m=1; m<=12; m++) { let o = document.createElement('option'); o.value=m; o.text=m+'月'; if(m === new Date().getMonth()+1) o.selected = true; mt.add(o); }
    }
    
    // 設定対象年月プルダウンの初期化
    const sy = UI.get('set-year'), sm = UI.get('set-month');
    if (sy && sm) {
        for(let y=new Date().getFullYear(); y>=2024; y--) { let o = document.createElement('option'); o.value=y; o.text=y+'年'; sy.add(o); }
        for(let m=1; m<=12; m++) { let o = document.createElement('option'); o.value=m; o.text=m+'月'; if(m === new Date().getMonth()+1) o.selected = true; sm.add(o); }
    }
    
    const setsInit = DB.load('taxi_v11_sets', { goal: 550000, days: 12, baseStartTime: "08:00", dayCutOffTime: "08:00", standardWorkHours: 19, standardWorkMinutes: 40 });
    const initY = new Date().getFullYear();
    const initM = new Date().getMonth() + 1;
    const mSetsInit = getMonthlySettings(initY, initM);
    
    if (UI.get('set-goal')) UI.get('set-goal').value = mSetsInit.goal;
    if (UI.get('set-days')) UI.get('set-days').value = mSetsInit.days;
    if (UI.get('set-weekday-goal')) UI.get('set-weekday-goal').value = mSetsInit.weekdayGoal !== undefined ? mSetsInit.weekdayGoal : 40000;
    if (UI.get('set-weekend-goal')) UI.get('set-weekend-goal').value = mSetsInit.weekendGoal !== undefined ? mSetsInit.weekendGoal : 60000;
    
    // 初回読み込み時に設定画面のカレンダーを描画
    loadMonthlySettings();

    if (UI.get('set-base-start-time')) UI.get('set-base-start-time').value = setsInit.baseStartTime || "08:00";
    if (UI.get('set-cutoff-time')) UI.get('set-cutoff-time').value = setsInit.dayCutOffTime || "08:00";
    if (UI.get('set-standard-work-hours')) UI.get('set-standard-work-hours').value = setsInit.standardWorkHours !== undefined ? setsInit.standardWorkHours : 19;
    if (UI.get('set-standard-work-minutes')) UI.get('set-standard-work-minutes').value = setsInit.standardWorkMinutes !== undefined ? setsInit.standardWorkMinutes : 40;
    if (UI.get('set-default-break-hours')) UI.get('set-default-break-hours').value = setsInit.defaultBreakHours !== undefined ? setsInit.defaultBreakHours : CONFIG.DEFAULT_BREAK_HOURS;
    if (UI.get('set-default-break-minutes')) UI.get('set-default-break-minutes').value = setsInit.defaultBreakMinutes !== undefined ? setsInit.defaultBreakMinutes : CONFIG.DEFAULT_BREAK_MINUTES;
    if (UI.get('set-auto-break-deduction')) UI.get('set-auto-break-deduction').checked = setsInit.autoBreakDeduction === true;
    if (UI.get('set-auto-overtime-calc')) UI.get('set-auto-overtime-calc').checked = setsInit.autoOvertimeCalc === true;
    refreshCalc();
    
    // 時給表示を最新化するためのタイマー（1分ごと）
    setInterval(refreshCalc, 60000);

    // アップデート情報の確認・ポップアップ表示
    checkAndShowUpdateModal();
});

function handleAppReload(btn) {
    if (btn) {
        btn.style.transition = 'transform 0.4s ease';
        btn.style.transform = 'rotate(360deg)';
    }
    setTimeout(() => {
        location.reload();
    }, 250);
}

function clearData() { if (confirm("すべての設定および履歴データを完全に消去しますか？")) { localStorage.clear(); location.reload(); } }

// --- 9. WORK STATE & BREAK TIMING FUNCTIONS ---
let activeBreakIntervalId = null;

function getSelectedDateStr() {
    const el = document.getElementById('work-date');
    return el ? el.value : new Date().toISOString().split('T')[0];
}

function loadWorkState(dateStr) {
    const states = DB.load('taxi_v11_work_states', {});
    const sets = DB.load('taxi_v11_sets', { goal: 550000, days: 12, baseStartTime: "08:00", standardWorkHours: 19, standardWorkMinutes: 40 });

    if (!states[dateStr]) {
        states[dateStr] = {
            startTime: sets.baseStartTime || "08:00",
            endTime: null,
            breakMinutes: 0,
            activeBreakStarted: null,
            breaks: [],
            targetType: "auto",
            manualWorkHours: null
        };
    }
    if (!states[dateStr].breaks) {
        states[dateStr].breaks = [];
    }
    if (!states[dateStr].targetType) {
        states[dateStr].targetType = "auto";
    }
    if (states[dateStr].manualWorkHours === undefined) {
        states[dateStr].manualWorkHours = null;
    }
    if (states[dateStr].isIrregular === undefined) {
        states[dateStr].isIrregular = false;
    }
    if (states[dateStr].irregularNote === undefined) {
        states[dateStr].irregularNote = "";
    }
    return states[dateStr];
}

function saveWorkState(dateStr, data) {
    const states = DB.load('taxi_v11_work_states', {});
    states[dateStr] = data;
    DB.save('taxi_v11_work_states', states);
}

function changeWorkStartTime() {
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    const inputEl = document.getElementById('work-start-time');
    if (inputEl) {
        stateObj.startTime = inputEl.value;
        saveWorkState(dateStr, stateObj);
        refreshCalc();
    }
}

function changeWorkEndTime() {
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    const inputEl = document.getElementById('work-end-time');
    if (inputEl) {
        stateObj.endTime = inputEl.value;
        saveWorkState(dateStr, stateObj);
        refreshCalc();
    }
}

function toggleWorkEnd() {
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    const now = new Date();

    if (!stateObj.endTime) {
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        stateObj.endTime = `${hh}:${mm}`;
        if (stateObj.activeBreakStarted) {
            const start = new Date(stateObj.activeBreakStarted);
            const diffMs = now - start;
            const diffMinutes = Math.floor(diffMs / 60000);
            
            const formatTime = (d) => {
                const h = String(d.getHours()).padStart(2, '0');
                const m = String(d.getMinutes()).padStart(2, '0');
                return `${h}:${m}`;
            };
            
            stateObj.breakMinutes += diffMinutes;
            if (!stateObj.breaks) stateObj.breaks = [];
            stateObj.breaks.push({ start: formatTime(start), end: `${hh}:${mm}`, duration: diffMinutes });
            stateObj.activeBreakStarted = null;
            stopBreakTimer();
        }
        saveWorkState(dateStr, stateObj);
        alert(`退勤時刻を ${stateObj.endTime} で確定しました。`);
    } else {
        stateObj.endTime = null;
        saveWorkState(dateStr, stateObj);
        alert('リアルタイム乗務中に戻しました。');
    }
    refreshCalc();
}

function changeBreakMinutes() {
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    const inputEl = document.getElementById('input-break-minutes');
    if (inputEl) {
        stateObj.breakMinutes = Math.max(0, parseInt(inputEl.value) || 0);
        saveWorkState(dateStr, stateObj);
        refreshCalc();
    }
}

function adjustBreakTime(delta) {
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    stateObj.breakMinutes = Math.max(0, stateObj.breakMinutes + delta);
    saveWorkState(dateStr, stateObj);
    refreshCalc();
}

function toggleBreak() {
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    const now = new Date();

    if (!stateObj.activeBreakStarted) {
        // 休憩開始
        stateObj.activeBreakStarted = now.toISOString();
        saveWorkState(dateStr, stateObj);
        startBreakTimer();
        alert('休憩計測を開始しました！');
    } else {
        // 休憩終了
        const start = new Date(stateObj.activeBreakStarted);
        const diffMs = now - start;
        const diffMinutes = Math.floor(diffMs / 60000); // 分に変換
        
        const formatTime = (d) => {
            const hh = String(d.getHours()).padStart(2, '0');
            const mm = String(d.getMinutes()).padStart(2, '0');
            return `${hh}:${mm}`;
        };
        const startStr = formatTime(start);
        const endStr = formatTime(now);

        stateObj.breakMinutes += diffMinutes;
        if (!stateObj.breaks) stateObj.breaks = [];
        stateObj.breaks.push({ start: startStr, end: endStr, duration: diffMinutes });
        stateObj.activeBreakStarted = null;
        
        saveWorkState(dateStr, stateObj);
        stopBreakTimer();
        alert(`休憩計測を終了しました。${startStr}〜${endStr} (${diffMinutes}分) 加算されました！`);
    }
    refreshCalc();
}

function startBreakTimer() {
    if (activeBreakIntervalId) clearInterval(activeBreakIntervalId);
    activeBreakIntervalId = setInterval(updateBreakTimerDisplay, 10000); // 10秒おきに表示更新
    updateBreakTimerDisplay();
}

function stopBreakTimer() {
    if (activeBreakIntervalId) {
        clearInterval(activeBreakIntervalId);
        activeBreakIntervalId = null;
    }
    const btn = document.getElementById('btn-toggle-break');
    if (btn) {
        btn.innerHTML = `<span>☕ 休憩に入る</span>`;
        btn.style.background = 'rgba(94, 92, 230, 0.15)';
        btn.style.color = '#5e5ce6';
    }
}

function updateBreakTimerDisplay() {
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    const btn = document.getElementById('btn-toggle-break');
    if (!btn) return;

    if (stateObj.activeBreakStarted) {
        const start = new Date(stateObj.activeBreakStarted);
        const diffMs = new Date() - start;
        const diffMinutes = Math.floor(diffMs / 60000);
        
        btn.innerHTML = `<span>⏱️ 休憩終了 (${diffMinutes}分経過)</span>`;
        btn.style.background = 'var(--danger)';
        btn.style.color = '#fff';
    } else {
        btn.innerHTML = `<span>☕ 休憩に入る</span>`;
        btn.style.background = 'rgba(94, 92, 230, 0.15)';
        btn.style.color = '#5e5ce6';
    }
}

// --- 休憩時間モーダル制御用関数 ---
function getRoundedTime(minutesOffset = 0) {
    const now = new Date();
    if (minutesOffset !== 0) {
        now.setMinutes(now.getMinutes() + minutesOffset);
    }
    const m = now.getMinutes();
    const roundedM = Math.round(m / 5) * 5;
    now.setMinutes(roundedM);
    
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
}

function adjustBreakModalTime(type, diffMinutes) {
    const inputId = type === 'start' ? 'break-start-time' : 'break-end-time';
    const input = document.getElementById(inputId);
    if (!input || !input.value) return;
    
    const [h, m] = input.value.split(':').map(Number);
    const date = new Date();
    date.setHours(h, m, 0, 0);
    date.setMinutes(date.getMinutes() + diffMinutes);
    
    // 5分単位に丸める
    const roundedM = Math.round(date.getMinutes() / 5) * 5;
    date.setMinutes(roundedM);
    
    const newH = String(date.getHours()).padStart(2, '0');
    const newM = String(date.getMinutes()).padStart(2, '0');
    input.value = `${newH}:${newM}`;
}

function setQuickBreakDuration(durationMinutes) {
    const startInput = document.getElementById('break-start-time');
    const endInput = document.getElementById('break-end-time');
    if (!startInput || !startInput.value || !endInput) return;
    
    const [h, m] = startInput.value.split(':').map(Number);
    const date = new Date();
    date.setHours(h, m, 0, 0);
    date.setMinutes(date.getMinutes() + durationMinutes);
    
    // 5分単位に丸める
    const roundedM = Math.round(date.getMinutes() / 5) * 5;
    date.setMinutes(roundedM);
    
    const newH = String(date.getHours()).padStart(2, '0');
    const newM = String(date.getMinutes()).padStart(2, '0');
    endInput.value = `${newH}:${newM}`;
}

function addManualBreakSession() {
    const modal = document.getElementById('break-modal');
    if (!modal) return;
    
    document.getElementById('break-modal-title').innerText = "☕ 休憩時間の追加";
    document.getElementById('break-edit-index').value = "-1";
    document.getElementById('btn-save-break').innerText = "追加する";
    
    // デフォルト値: 終了は現在時刻の5分丸め、開始はその30分前
    document.getElementById('break-end-time').value = getRoundedTime(0);
    document.getElementById('break-start-time').value = getRoundedTime(-30);
    
    modal.style.display = 'flex';
}

function editBreakSession(index) {
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    if (!stateObj.breaks || !stateObj.breaks[index]) return;
    
    const b = stateObj.breaks[index];
    const modal = document.getElementById('break-modal');
    if (!modal) return;
    
    document.getElementById('break-modal-title').innerText = "☕ 休憩時間の編集";
    document.getElementById('break-edit-index').value = index;
    document.getElementById('btn-save-break').innerText = "保存する";
    
    document.getElementById('break-start-time').value = b.start;
    document.getElementById('break-end-time').value = b.end;
    
    modal.style.display = 'flex';
}

function closeBreakModal() {
    const modal = document.getElementById('break-modal');
    if (modal) modal.style.display = 'none';
}

function saveManualBreak() {
    const startStr = document.getElementById('break-start-time').value;
    const endStr = document.getElementById('break-end-time').value;
    const editIndex = parseInt(document.getElementById('break-edit-index').value);
    
    if (!startStr || !endStr) {
        alert("開始時刻と終了時刻を入力してください。");
        return;
    }
    
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    
    const calculateDuration = (s, e) => {
        const [sh, sm] = s.split(':').map(Number);
        const [eh, em] = e.split(':').map(Number);
        let diff = (eh * 60 + em) - (sh * 60 + sm);
        if (diff < 0) diff += 24 * 60; // 日またぎ対応
        return diff;
    };
    
    const duration = calculateDuration(startStr, endStr);
    
    if (duration === 0) {
        alert("休憩時間が0分になっています。正しい時間を選択してください。");
        return;
    }
    
    if (!stateObj.breaks) stateObj.breaks = [];
    
    if (editIndex === -1) {
        // 新規追加
        stateObj.breaks.push({ start: startStr, end: endStr, duration: duration });
    } else {
        // 編集保存
        if (stateObj.breaks[editIndex]) {
            stateObj.breaks[editIndex] = { start: startStr, end: endStr, duration: duration };
        }
    }
    
    // 合計休憩時間の再計算
    stateObj.breakMinutes = stateObj.breaks.reduce((sum, b) => sum + b.duration, 0);
    
    saveWorkState(dateStr, stateObj);
    refreshCalc();
    closeBreakModal();
}

function deleteBreakSession(index) {
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    if (!stateObj.breaks || !stateObj.breaks[index]) return;
    
    if (confirm("この休憩記録を削除しますか？")) {
        const b = stateObj.breaks[index];
        stateObj.breakMinutes = Math.max(0, stateObj.breakMinutes - b.duration);
        stateObj.breaks.splice(index, 1);
        
        saveWorkState(dateStr, stateObj);
        refreshCalc();
    }
}

// --- 10. MONTHLY CALCULATOR SETTINGS ---
function getMonthlySettings(year, month) {
    const sets = DB.load('taxi_v11_sets', {
        goal: CONFIG.DEFAULT_GOAL,
        days: CONFIG.DEFAULT_DAYS,
        baseStartTime: CONFIG.DEFAULT_START_TIME,
        standardWorkHours: CONFIG.DEFAULT_STANDARD_WORK_HOURS,
        standardWorkMinutes: CONFIG.DEFAULT_STANDARD_WORK_MINUTES
    });
    
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (!sets.monthly) {
        sets.monthly = {};
    }
    
    // データがない場合のフォールバックおよびマイグレーション
    if (!sets.monthly[key]) {
        sets.monthly[key] = {
            goal: sets.goal !== undefined ? sets.goal : CONFIG.DEFAULT_GOAL,
            days: sets.days !== undefined ? sets.days : CONFIG.DEFAULT_DAYS,
            weekdayGoal: 40000,
            weekendGoal: 60000,
            workDates: [],
            customGoals: {}
        };
    }
    if (sets.monthly[key].weekdayGoal === undefined) sets.monthly[key].weekdayGoal = 40000;
    if (sets.monthly[key].weekendGoal === undefined) sets.monthly[key].weekendGoal = 60000;
    if (sets.monthly[key].customGoals === undefined) sets.monthly[key].customGoals = {};
    
    const m = sets.monthly[key];
    if (m.friGoal === undefined) m.friGoal = m.weekendGoal !== undefined ? m.weekendGoal : 60000;
    if (m.satGoal === undefined) m.satGoal = m.weekendGoal !== undefined ? m.weekendGoal : 60000;
    if (m.sunGoal === undefined) m.sunGoal = m.weekendGoal !== undefined ? m.weekendGoal : 60000;
    if (m.holidayGoal === undefined) m.holidayGoal = m.weekendGoal !== undefined ? m.weekendGoal : 60000;
    if (m.eveGoal === undefined) m.eveGoal = m.weekendGoal !== undefined ? m.weekendGoal : 60000;
    
    if (!sets.monthly[key].workDates) sets.monthly[key].workDates = [];
    return sets.monthly[key];
}

function loadMonthlySettings() {
    const syEl = document.getElementById('set-year');
    const smEl = document.getElementById('set-month');
    if (!syEl || !smEl) return;
    
    const sy = parseInt(syEl.value);
    const sm = parseInt(smEl.value);
    if (isNaN(sy) || isNaN(sm)) return;
    
    const mSets = getMonthlySettings(sy, sm);
    if (UI.get('set-goal')) UI.get('set-goal').value = mSets.goal;
    if (UI.get('set-days')) UI.get('set-days').value = mSets.days;
    if (UI.get('set-weekday-goal')) UI.get('set-weekday-goal').value = mSets.weekdayGoal;
    if (UI.get('set-fri-goal')) UI.get('set-fri-goal').value = mSets.friGoal;
    if (UI.get('set-sat-goal')) UI.get('set-sat-goal').value = mSets.satGoal;
    if (UI.get('set-sun-goal')) UI.get('set-sun-goal').value = mSets.sunGoal;
    if (UI.get('set-holiday-goal')) UI.get('set-holiday-goal').value = mSets.holidayGoal;
    if (UI.get('set-eve-goal')) UI.get('set-eve-goal').value = mSets.eveGoal;
    
    // 個別変更分反映後の目標売上
    const customGoalTotal = mSets.customGoalTotal !== undefined ? mSets.customGoalTotal : mSets.goal;
    if (UI.get('set-custom-goal-total')) UI.get('set-custom-goal-total').value = customGoalTotal;
    
    const rowCustomGoalTotal = document.getElementById('row-custom-goal-total');
    if (rowCustomGoalTotal) {
        const hasCustomGoals = mSets.customGoals && Object.keys(mSets.customGoals).length > 0;
        rowCustomGoalTotal.style.display = hasCustomGoals ? 'flex' : 'none';
    }
    
    // 一括コピー用の入力フォームをリセット
    if (UI.get('quick-weekday')) UI.get('quick-weekday').value = '';
    if (UI.get('quick-other')) UI.get('quick-other').value = '';
    
    // 個別変更済みの目標売上リストの描画
    const customGoalsContainer = document.getElementById('set-custom-goals-container');
    const customGoalsList = document.getElementById('set-custom-goals-list');
    if (customGoalsContainer && customGoalsList) {
        const customGoals = mSets.customGoals || {};
        const dates = Object.keys(customGoals).sort();
        
        if (dates.length > 0) {
            customGoalsContainer.style.display = 'block';
            let listHtml = '';
            dates.forEach(dateStr => {
                const parts = dateStr.split('-');
                const y = parseInt(parts[0]);
                const m = parseInt(parts[1]);
                const d = parseInt(parts[2]);
                const dayOfWeek = ['日', '月', '火', '水', '木', '金', '土'][new Date(y, m - 1, d).getDay()];
                const netVal = customGoals[dateStr];
                const grossVal = Math.round(netVal * 1.1);
                listHtml += `
                    <div style="display: flex; flex-direction: column; padding: 10px 0; border-bottom: 1px dashed rgba(255,255,255,0.08); gap: 6px; width: 100%;">
                        <!-- 1行目: 日付と削除ボタン -->
                        <div style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
                            <div style="font-weight: bold; color: var(--text-main); font-size: 0.88rem; white-space: nowrap;">${y}年${String(m).padStart(2, '0')}月${String(d).padStart(2, '0')}日(${dayOfWeek})</div>
                            <button onclick="removeCustomGoalFromSettings('${dateStr}')" style="background: rgba(239, 68, 68, 0.15); border: none; color: var(--danger); padding: 5px 10px; border-radius: 6px; font-size: 0.72rem; font-weight: bold; cursor: pointer; white-space: nowrap; -webkit-tap-highlight-color: transparent;">削除</button>
                        </div>
                        <!-- 2行目: 税抜と税込の目標表示 -->
                        <div style="display: flex; gap: 12px; align-items: center; font-size: 0.8rem; white-space: nowrap;">
                            <span style="color: #FFD700; font-weight: bold;">税抜 ¥${netVal.toLocaleString()}</span>
                            <span style="color: var(--text-muted); font-size: 0.75rem;">/</span>
                            <span style="color: var(--success); font-weight: bold;">税込 ¥${grossVal.toLocaleString()}</span>
                        </div>
                    </div>
                `;
            });
            customGoalsList.innerHTML = listHtml;
        } else {
            customGoalsContainer.style.display = 'none';
        }
    }
    
    // 設定カレンダーの描画
    renderSettingsCalendar(sy, sm, mSets.workDates);
}

function renderSettingsCalendar(year, month, activeDates) {
    const container = document.getElementById('settings-workdates-calendar');
    if (!container) return;
    container.innerHTML = '';
    
    const days = ['日','月','火','水','木','金','土'];
    days.forEach(d => container.innerHTML += `<div class="cal-day-label" style="font-size:0.7rem; color:var(--text-muted); font-weight:bold; padding:2px 0;">${d}</div>`);
    
    const first = new Date(year, month - 1, 1).getDay();
    const last = new Date(year, month, 0).getDate();
    
    for (let i = 0; i < first; i++) {
        container.innerHTML += '<div></div>';
    }
    
    for (let d = 1; d <= last; d++) {
        const dateStr = `${year}-${String(month).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
        const isActive = activeDates.includes(dateStr);
        container.innerHTML += `<div class="cal-cell ${isActive ? 'set-active' : ''}" style="aspect-ratio:1.2; font-size:0.8rem; border-radius:8px;" onclick="toggleSettingsWorkDate('${dateStr}')">${d}</div>`;
    }
    
    const countEl = document.getElementById('disp-settings-workdates-count');
    if (countEl) countEl.innerText = activeDates.length;
}

function toggleSettingsWorkDate(dateStr) {
    const sets = DB.load('taxi_v11_sets', {
        goal: CONFIG.DEFAULT_GOAL,
        days: CONFIG.DEFAULT_DAYS,
        baseStartTime: CONFIG.DEFAULT_START_TIME,
        standardWorkHours: CONFIG.DEFAULT_STANDARD_WORK_HOURS,
        standardWorkMinutes: CONFIG.DEFAULT_STANDARD_WORK_MINUTES
    });
    
    const [y, m] = dateStr.split('-').map(Number);
    const key = `${y}-${String(m).padStart(2, '0')}`;
    
    if (!sets.monthly) sets.monthly = {};
    if (!sets.monthly[key]) {
        sets.monthly[key] = {
            goal: sets.goal !== undefined ? sets.goal : CONFIG.DEFAULT_GOAL,
            days: sets.days !== undefined ? sets.days : CONFIG.DEFAULT_DAYS,
            weekdayGoal: 40000,
            weekendGoal: 60000,
            workDates: []
        };
    }
    if (!sets.monthly[key].workDates) sets.monthly[key].workDates = [];
    
    const idx = sets.monthly[key].workDates.indexOf(dateStr);
    if (idx > -1) {
        sets.monthly[key].workDates.splice(idx, 1);
    } else {
        sets.monthly[key].workDates.push(dateStr);
    }
    
    // 全出勤日数を同期
    sets.monthly[key].days = sets.monthly[key].workDates.length;
    
    // 目標売上（税抜）を自動再計算して同期
    syncGoalWithMonthlyRates(sets, key);
    
    DB.save('taxi_v11_sets', sets);
    loadMonthlySettings();
    refreshCalc();
}

// --- 11. HOLIDAY & TARGET TYPE TOGGLE FUNCTIONS ---
function getJapaneseHolidayName(dateStr) {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return null;
    const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
    const w = d.getDay(); // 0:日, 6:土
    
    const getVernalEquinox = (year) => Math.floor(20.8431 + 0.242194 * (year - 1980)) - Math.floor((year - 1980) / 4);
    const getAutumnalEquinox = (year) => Math.floor(23.2488 + 0.242194 * (year - 1980)) - Math.floor((year - 1980) / 4);
    
    if (m === 1 && day === 1) return "元日";
    if (m === 2 && day === 11) return "建国記念の日";
    if (m === 2 && day === 23) return "天皇誕生日";
    if (m === 3 && day === getVernalEquinox(y)) return "春分の日";
    if (m === 4 && day === 29) return "昭和の日";
    if (m === 5 && day === 3) return "憲法記念日";
    if (m === 5 && day === 4) return "みどりの日";
    if (m === 5 && day === 5) return "こどもの日";
    if (m === 8 && day === 11) return "山の日";
    if (m === 9 && day === getAutumnalEquinox(y)) return "秋分の日";
    if (m === 11 && day === 3) return "文化の日";
    if (m === 11 && day === 23) return "勤労感謝の日";
    
    if (m === 1 && w === 1 && day >= 8 && day <= 14) return "成人の日";
    if (m === 7 && w === 1 && day >= 15 && day <= 21) return "海の日";
    if (m === 9 && w === 1 && day >= 15 && day <= 21) return "敬老の日";
    if (m === 10 && w === 1 && day >= 8 && day <= 14) return "スポーツの日";
    
    if (w === 1) {
        const prevDate = new Date(d);
        prevDate.setDate(day - 1);
        const prevDateStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth()+1).padStart(2,'0')}-${String(prevDate.getDate()).padStart(2,'0')}`;
        if (getJapaneseHolidayName(prevDateStr)) return "振替休日";
    }
    return null;
}

function getDayGoalType(dateStr) {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return 'weekday';
    
    // 1. その日自身が祝日
    if (getJapaneseHolidayName(dateStr)) return 'holiday';
    
    const w = d.getDay();
    
    // 2. 日曜日
    if (w === 0) return 'sun';
    // 3. 土曜日
    if (w === 6) return 'sat';
    // 4. 金曜日
    if (w === 5) return 'fri';
    
    // 5. 祝前日 (翌日が祝日の月〜木曜日)
    const nextDate = new Date(d);
    nextDate.setDate(d.getDate() + 1);
    const nextDateStr = `${nextDate.getFullYear()}-${String(nextDate.getMonth()+1).padStart(2,'0')}-${String(nextDate.getDate()).padStart(2,'0')}`;
    if (getJapaneseHolidayName(nextDateStr)) {
        return 'eve';
    }
    
    // 6. 平日 (月〜木)
    return 'weekday';
}

function syncGoalWithMonthlyRates(sets, key) {
    const m = sets.monthly[key];
    if (!m) return;
    
    let total = 0;
    let customTotal = 0;
    const workDates = m.workDates || [];
    workDates.forEach(dateStr => {
        const type = getDayGoalType(dateStr);
        let defaultGoal = 40000;
        if (type === 'weekday') defaultGoal = m.weekdayGoal !== undefined ? m.weekdayGoal : 40000;
        else if (type === 'fri') defaultGoal = m.friGoal !== undefined ? m.friGoal : 60000;
        else if (type === 'sat') defaultGoal = m.satGoal !== undefined ? m.satGoal : 60000;
        else if (type === 'sun') defaultGoal = m.sunGoal !== undefined ? m.sunGoal : 60000;
        else if (type === 'holiday') defaultGoal = m.holidayGoal !== undefined ? m.holidayGoal : 60000;
        else if (type === 'eve') defaultGoal = m.eveGoal !== undefined ? m.eveGoal : 60000;
        
        total += defaultGoal;
        
        if (m.customGoals && m.customGoals[dateStr] !== undefined) {
            customTotal += m.customGoals[dateStr];
        } else {
            customTotal += defaultGoal;
        }
    });
    
    m.goal = total;
    m.customGoalTotal = customTotal;
    
    const goalInput = document.getElementById('set-goal');
    if (goalInput) {
        goalInput.value = total;
    }
    
    const customGoalInput = document.getElementById('set-custom-goal-total');
    if (customGoalInput) {
        customGoalInput.value = customTotal;
    }
}
function changeWorkHours() {
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    const inputEl = document.getElementById('input-work-hours');
    if (inputEl) {
        const val = parseFloat(inputEl.value);
        if (!isNaN(val) && val >= 0) {
            stateObj.manualWorkHours = Math.round(val * 10) / 10;
        } else {
            stateObj.manualWorkHours = null;
        }
        saveWorkState(dateStr, stateObj);
        refreshCalc();
    }
}
function resetWorkHours() {
    const dateStr = getSelectedDateStr();
    const stateObj = loadWorkState(dateStr);
    stateObj.manualWorkHours = null;
    saveWorkState(dateStr, stateObj);
    refreshCalc();
}
function updateAnalytics() {
    const el = document.getElementById('analytics-content');
    const periodSelect = document.getElementById('analytics-period');
    if (!el) return;

    const history = DB.load('taxi_v11_hist', []);
    if (history.length === 0) {
        el.innerHTML = '<div style="text-align: center; padding: 10px 0;">売上データがありません。分析を開始するには売上を記録してください。</div>';
        if (periodSelect) periodSelect.style.display = 'none';
        return;
    }
    if (periodSelect) periodSelect.style.display = 'inline-block';

    // 期間選択肢の動的生成
    if (periodSelect) {
        const dates = history.map(h => h.date).filter(Boolean);
        const months = [...new Set(dates.map(d => d.substring(0, 7)))].sort().reverse();
        const years = [...new Set(dates.map(d => d.substring(0, 4)))].sort().reverse();

        let optionsHtml = '<option value="all">全期間</option>';
        
        // 年別グループ
        optionsHtml += '<optgroup label="年別">';
        years.forEach(y => {
            optionsHtml += `<option value="${y}">${y}年 (年間)</option>`;
        });
        optionsHtml += '</optgroup>';

        // 月別グループ
        optionsHtml += '<optgroup label="月別">';
        months.forEach(m => {
            const [y, mm] = m.split('-');
            optionsHtml += `<option value="${m}">${y}年${mm}月</option>`;
        });
        optionsHtml += '</optgroup>';

        const prevVal = periodSelect.value;
        periodSelect.innerHTML = optionsHtml;
        if (prevVal && [...periodSelect.options].some(opt => opt.value === prevVal)) {
            periodSelect.value = prevVal;
        } else {
            periodSelect.value = 'all';
        }
    }

    const period = periodSelect ? periodSelect.value : 'all';
    let filteredHistory = history;
    if (period !== 'all') {
        filteredHistory = history.filter(h => h.date.startsWith(period));
    }

    if (filteredHistory.length === 0) {
        el.innerHTML = '<div style="text-align: center; padding: 10px 0;">指定期間の売上データがありません。</div>';
        return;
    }

    const excludeIrregular = DB.load('taxi_v11_exclude_irregular', false);
    const workStates = DB.load('taxi_v11_work_states', {});
    const sets = DB.load('taxi_v11_sets', { standardWorkHours: 19, standardWorkMinutes: 40 });
    const stdHours = (sets.standardWorkHours !== undefined ? sets.standardWorkHours : 19) + (sets.standardWorkMinutes !== undefined ? sets.standardWorkMinutes : 40) / 60;

    // 除外されたイレギュラー日のリストを収集
    const excludedIrregularDays = [];
    const uniqueDatesInHistory = [...new Set(filteredHistory.map(h => h.date))];
    uniqueDatesInHistory.forEach(dStr => {
        if (workStates[dStr] && workStates[dStr].isIrregular) {
            excludedIrregularDays.push({ date: dStr, note: workStates[dStr].irregularNote });
        }
    });

    const daysData = {
        0: { name: '日', color: '#ff453a', netSum: 0, grossSum: 0, workedDays: new Set(), totalHours: 0 },
        1: { name: '月', color: 'var(--text-main)', netSum: 0, grossSum: 0, workedDays: new Set(), totalHours: 0 },
        2: { name: '火', color: 'var(--text-main)', netSum: 0, grossSum: 0, workedDays: new Set(), totalHours: 0 },
        3: { name: '水', color: 'var(--text-main)', netSum: 0, grossSum: 0, workedDays: new Set(), totalHours: 0 },
        4: { name: '木', color: 'var(--text-main)', netSum: 0, grossSum: 0, workedDays: new Set(), totalHours: 0 },
        5: { name: '金', color: 'var(--text-main)', netSum: 0, grossSum: 0, workedDays: new Set(), totalHours: 0 },
        6: { name: '土', color: '#30d158', netSum: 0, grossSum: 0, workedDays: new Set(), totalHours: 0 }
    };

    const todayStr = new Date().toISOString().split('T')[0];

    filteredHistory.forEach(item => {
        // 営業中の「本日」のデータは集計から除外（未確定の途中経過による平均低下を防ぐため）
        if (item.date === todayStr) {
            return;
        }

        const d = new Date(item.date);
        if (isNaN(d.getTime())) return;
        
        // イレギュラー除外ONの時、対象日のデータを集計から除外
        if (excludeIrregular && workStates[item.date] && workStates[item.date].isIrregular) {
            return;
        }

        const wday = d.getDay();
        daysData[wday].netSum += item.net;
        daysData[wday].grossSum += item.gross;
        daysData[wday].workedDays.add(item.date);
    });

    Object.keys(daysData).forEach(wkey => {
        const wday = parseInt(wkey);
        const data = daysData[wday];
        data.workedDays.forEach(dateStr => {
            const state = workStates[dateStr];
            let hours = stdHours;
            if (state) {
                if (state.manualWorkHours !== null && state.manualWorkHours !== undefined) {
                    hours = state.manualWorkHours;
                } else if (state.endTime) {
                    const [sh, sm] = state.startTime.split(':').map(Number);
                    const [eh, em] = state.endTime.split(':').map(Number);
                    let start = new Date(dateStr);
                    start.setHours(sh, sm, 0, 0);
                    let end = new Date(dateStr);
                    end.setHours(eh, em, 0, 0);
                    if (end <= start) {
                        end.setDate(end.getDate() + 1);
                    }
                    const diffMin = (end - start) / 60000;
                    const breakMin = state.breakMinutes || 0;
                    hours = Math.max(6, diffMin - breakMin) / 60;
                }
            }
            data.totalHours += hours;
        });
    });

    const mode = DB.load('taxi_v11_analytics_mode', 'table'); // デフォルトは表表示
    
    // スイッチのHTML
    const switchHtml = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; gap: 8px; flex-wrap: wrap;">
            <label style="display: inline-flex; align-items: center; gap: 6px; cursor: pointer; font-size: 0.78rem; font-weight: bold; color: ${excludeIrregular ? '#ff9f0a' : 'var(--text-muted)'}; background: ${excludeIrregular ? 'rgba(255, 159, 10, 0.12)' : 'rgba(255,255,255,0.03)'}; padding: 6px 10px; border-radius: 8px; border: 1px solid ${excludeIrregular ? '#ff9f0a' : 'var(--border)'}; -webkit-tap-highlight-color: transparent;">
                <input type="checkbox" onchange="toggleExcludeIrregular(this.checked)" ${excludeIrregular ? 'checked' : ''} style="accent-color: #ff9f0a; width: 16px; height: 16px; cursor: pointer;">
                <span>⚠️ イレギュラー日を除外</span>
            </label>

            <div style="display: flex; gap: 6px; font-size: 0.75rem;">
                <button onclick="setAnalyticsMode('table')" style="background: ${mode === 'table' ? 'rgba(10, 132, 255, 0.15)' : 'var(--bg-main)'}; border: 1px solid ${mode === 'table' ? 'var(--ios-blue)' : 'var(--border)'}; color: ${mode === 'table' ? 'var(--ios-blue)' : 'var(--text-muted)'}; padding: 6px 12px; border-radius: 8px; font-weight: bold; cursor: pointer; transition: all 0.2s;">📋 表形式</button>
                <button onclick="setAnalyticsMode('graph')" style="background: ${mode === 'graph' ? 'rgba(10, 132, 255, 0.15)' : 'var(--bg-main)'}; border: 1px solid ${mode === 'graph' ? 'var(--ios-blue)' : 'var(--border)'}; color: ${mode === 'graph' ? 'var(--ios-blue)' : 'var(--text-muted)'}; padding: 6px 12px; border-radius: 8px; font-weight: bold; cursor: pointer; transition: all 0.2s;">📊 グラフ</button>
            </div>
        </div>
    `;

    // イレギュラー除外情報のサマリー表示 (年・月グループ化 & 折りたたみ対応)
    let irregularSummaryHtml = '';
    if (excludeIrregular && excludedIrregularDays.length > 0) {
        // 年 ➔ 月 のグループマップ生成
        const yearMap = {};
        excludedIrregularDays.forEach(item => {
            const [y, m, d] = item.date.split('-');
            if (!yearMap[y]) yearMap[y] = {};
            if (!yearMap[y][m]) yearMap[y][m] = [];
            yearMap[y][m].push({ day: d, date: item.date, note: item.note });
        });

        let treeHtml = '';
        Object.keys(yearMap).sort().reverse().forEach(y => {
            let monthHtml = '';
            Object.keys(yearMap[y]).sort().reverse().forEach(m => {
                const items = yearMap[y][m];
                const dayListHtml = items.map(it => {
                    const noteStr = it.note ? `: ${it.note}` : '';
                    return `
                        <div style="display: flex; justify-content: space-between; align-items: center; padding: 4px 0; border-bottom: 1px dashed rgba(255,159,10,0.15); font-size: 0.72rem;">
                            <span style="color: var(--text-main);">📅 ${parseInt(m)}/${parseInt(it.day)} <span style="color: #ff9f0a; font-weight: bold;">${noteStr}</span></span>
                            <button onclick="openIrregularModal('${it.date}')" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #ff9f0a; padding: 2px 7px; border-radius: 4px; font-size: 0.68rem; cursor: pointer; font-weight: bold; -webkit-tap-highlight-color: transparent;">✏️ 編集</button>
                        </div>
                    `;
                }).join('');

                monthHtml += `
                    <details style="margin-bottom: 6px; border-left: 2px solid rgba(255,159,10,0.4); padding-left: 8px;">
                        <summary style="font-weight: bold; cursor: pointer; color: #ff9f0a; font-size: 0.75rem; margin-bottom: 4px;">
                            ${parseInt(m)}月 (${items.length}日分)
                        </summary>
                        <div style="padding-left: 4px; display: flex; flex-direction: column; gap: 2px;">
                            ${dayListHtml}
                        </div>
                    </details>
                `;
            });

            treeHtml += `
                <details open style="margin-bottom: 6px;">
                    <summary style="font-weight: 800; cursor: pointer; color: var(--text-main); font-size: 0.78rem; margin-bottom: 4px;">
                        🗓️ ${y}年
                    </summary>
                    <div style="padding-left: 6px;">
                        ${monthHtml}
                    </div>
                </details>
            `;
        });

        irregularSummaryHtml = `
            <div style="font-size: 0.76rem; background: rgba(255, 159, 10, 0.08); border: 1px solid rgba(255, 159, 10, 0.35); color: #ff9f0a; border-radius: 10px; margin-bottom: 12px; overflow: hidden;">
                <div onclick="toggleIrregularSummaryDetails()" style="padding: 9px 12px; display: flex; justify-content: space-between; align-items: center; cursor: pointer; font-weight: bold; -webkit-tap-highlight-color: transparent;">
                    <span>⚠️ ${excludedIrregularDays.length}日分のイレギュラー日を除外中</span>
                    <span id="irr-summary-arrow" style="font-size: 0.7rem; opacity: 0.85; background: rgba(255,159,10,0.15); padding: 2px 6px; border-radius: 4px;">▼ 詳細を見る</span>
                </div>
                <div id="irr-summary-details-box" style="display: none; border-top: 1px solid rgba(255, 159, 10, 0.2); padding: 10px 12px; background: rgba(0,0,0,0.25);">
                    ${treeHtml}
                </div>
            </div>
        `;
    } else if (!excludeIrregular && excludedIrregularDays.length > 0) {
        irregularSummaryHtml = `
            <div style="font-size: 0.72rem; color: var(--text-muted); margin-bottom: 10px; line-height: 1.4;">
                ※登録済みのイレギュラー日（${excludedIrregularDays.length}件）を含む全体の集計結果です。
            </div>
        `;
    }

    const wdayStats = [];
    const weekdays = [1, 2, 3, 4, 5, 6, 0];
    let maxHourly = 0;
    
    weekdays.forEach(wday => {
        const data = daysData[wday];
        const daysCount = data.workedDays.size;
        const avgNet = daysCount > 0 ? Math.round(data.netSum / daysCount) : 0;
        const avgGross = daysCount > 0 ? Math.round(data.grossSum / daysCount) : 0;
        const hourlyNet = data.totalHours > 0 ? Math.round(data.netSum / data.totalHours) : 0;
        if (hourlyNet > maxHourly) {
            maxHourly = hourlyNet;
        }
        wdayStats.push({ wday, data, daysCount, avgNet, avgGross, hourlyNet });
    });

    if (mode === 'graph') {
        let listHtml = '';
        wdayStats.forEach(stat => {
            const pct = maxHourly > 0 ? Math.round((stat.hourlyNet / maxHourly) * 100) : 0;
            let barColor = 'var(--text-muted)';
            let statusBadge = 'データ無';
            
            if (stat.daysCount > 0) {
                if (pct >= 90) {
                    barColor = 'linear-gradient(90deg, #30d158, #248a3d)';
                    statusBadge = '超得意';
                } else if (pct >= 80) {
                    barColor = 'linear-gradient(90deg, #0a84ff, #30d158)';
                    statusBadge = '得意';
                } else if (pct >= 65) {
                    barColor = 'linear-gradient(90deg, #ff9f0a, #0a84ff)';
                    statusBadge = '普通';
                } else {
                    barColor = 'linear-gradient(90deg, #ff453a, #ff9f0a)';
                    statusBadge = '苦手傾向';
                }
            }

            listHtml += `
                <div style="background: rgba(255,255,255,0.02); border: 1px solid var(--border); padding: 12px 10px; border-radius: 14px; display: flex; flex-direction: column; gap: 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: nowrap;">
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <span style="font-size: 1.15rem; font-weight: 900; color: ${stat.data.color};">${stat.data.name}曜日</span>
                            <span style="font-size: 0.78rem; color: var(--text-muted); font-weight: bold; background: rgba(255,255,255,0.05); padding: 2px 7px; border-radius: 6px;">出勤 ${stat.daysCount}回</span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <span style="font-size: 0.72rem; font-weight: 800; padding: 2px 6px; border-radius: 6px; background: ${stat.daysCount > 0 ? barColor : 'rgba(255,255,255,0.05)'}; color: #fff;">${statusBadge}</span>
                            <span style="font-size: 1.08rem; font-weight: bold; color: #5e5ce6;">¥${stat.hourlyNet.toLocaleString()}/h</span>
                        </div>
                    </div>
                    
                    <div style="width: 100%; height: 8px; background: rgba(255,255,255,0.06); border-radius: 4px; overflow: hidden; position: relative;">
                        <div style="width: ${stat.daysCount > 0 ? pct : 0}%; height: 100%; background: ${barColor}; border-radius: 4px; transition: width 0.5s ease-out;"></div>
                    </div>
                    
                    <div style="display: flex; justify-content: space-between; align-items: flex-end; text-align: center; gap: 4px;">
                        <div style="flex: 1.05; background: rgba(255,255,255,0.03); padding: 6px 2px; border-radius: 8px;">
                            <div style="font-size: 0.7rem; color: var(--text-muted); margin-bottom: 2px;">平均税抜</div>
                            <div style="color: #FFE596; font-weight: 900; font-size: 1.18rem; white-space: nowrap; letter-spacing: -0.02em;">¥${stat.avgNet.toLocaleString()}</div>
                        </div>
                        <div style="flex: 1.05; background: rgba(255,255,255,0.03); padding: 6px 2px; border-radius: 8px;">
                            <div style="font-size: 0.7rem; color: var(--text-muted); margin-bottom: 2px;">平均税込</div>
                            <div style="color: var(--success); font-weight: 900; font-size: 1.18rem; white-space: nowrap; letter-spacing: -0.02em;">¥${stat.avgGross.toLocaleString()}</div>
                        </div>
                        <div style="flex: 0.9; background: rgba(255,255,255,0.03); padding: 6px 2px; border-radius: 8px;">
                            <div style="font-size: 0.7rem; color: var(--text-muted); margin-bottom: 2px;">総労働</div>
                            <div style="color: var(--text-main); font-weight: 900; font-size: 1.18rem; white-space: nowrap; letter-spacing: -0.02em;">${stat.daysCount > 0 ? Math.round(stat.data.totalHours * 10) / 10 : 0}h</div>
                        </div>
                    </div>
                </div>
            `;
        });

        el.innerHTML = `
            ${switchHtml}
            ${irregularSummaryHtml}
            <div style="font-size: 0.72rem; color: var(--text-muted); margin-bottom: 12px; line-height: 1.4;">
                ※ 指定期間のデータから曜日別の平均時給を算出し、パフォーマンス度合い（得意・苦手）を視覚化しています。（※ 営業中の本日のデータは過去確定日のみ集計）
            </div>
            <div style="display: flex; flex-direction: column; gap: 10px;">
                ${listHtml}
            </div>
        `;
    } else {
        // 従来のテーブル（表形式）の描画
        let rowsHtml = '';
        wdayStats.forEach(stat => {
            rowsHtml += `
                <tr style="border-bottom: 1px solid var(--border);">
                    <td style="padding: 10px 6px; font-weight: bold; color: ${stat.data.color}; font-size: 0.9rem;">${stat.data.name}</td>
                    <td style="padding: 10px 6px; text-align: center; color: var(--text-main); font-weight: 600;">${stat.daysCount}回</td>
                    <td style="padding: 10px 6px; text-align: right; color: #FFE596; font-weight: 700;">¥${stat.avgNet.toLocaleString()}</td>
                    <td style="padding: 10px 6px; text-align: right; color: var(--success); font-weight: 700;">¥${stat.avgGross.toLocaleString()}</td>
                    <td style="padding: 10px 6px; text-align: right; color: #5e5ce6; font-weight: bold;">¥${stat.hourlyNet.toLocaleString()}/h</td>
                </tr>
            `;
        });

        el.innerHTML = `
            ${switchHtml}
            ${irregularSummaryHtml}
            <div style="font-size: 0.72rem; color: var(--text-muted); margin-bottom: 10px; line-height: 1.4;">
                ※ 指定期間の売上履歴・勤務時間データを集計した、曜日別の平均値です。（※ 営業中の本日のデータは過去確定日のみ集計）
            </div>
            <table style="width: 100%; border-collapse: collapse; font-size: 0.8rem;">
                <thead>
                    <tr style="border-bottom: 1px solid var(--border); color: var(--text-muted); font-size: 0.75rem;">
                        <th style="padding: 6px; text-align: left;">曜日</th>
                        <th style="padding: 6px; text-align: center;">出勤</th>
                        <th style="padding: 6px; text-align: right; color: #FFE596;">平均(税抜)</th>
                        <th style="padding: 6px; text-align: right; color: var(--success);">平均(税込)</th>
                        <th style="padding: 6px; text-align: right; color: #5e5ce6;">平均時給</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>
        `;
    }
}

function setAnalyticsMode(mode) {
    DB.save('taxi_v11_analytics_mode', mode);
    updateAnalytics();
}

function toggleExcludeIrregular(checked) {
    DB.save('taxi_v11_exclude_irregular', checked);
    updateAnalytics();
}

function toggleIrregularSummaryDetails() {
    const box = document.getElementById('irr-summary-details-box');
    const arrow = document.getElementById('irr-summary-arrow');
    if (box) {
        const isHidden = box.style.display === 'none';
        box.style.display = isHidden ? 'block' : 'none';
        if (arrow) arrow.innerText = isHidden ? '▲ 閉じる' : '▼ 詳細を見る';
    }
}

// 🎯 目標売上編集モーダル用関数群
function openGoalEditModal() {
    const selectedDate = document.getElementById('work-date').value;
    const dateParts = selectedDate.split('-');
    const mSets = getMonthlySettings(parseInt(dateParts[0]), parseInt(dateParts[1]));
    const goalType = getDayGoalType(selectedDate);
    
    // 現在の目標売上（税抜）を決定
    let todayTargetNet = mSets.weekdayGoal !== undefined ? mSets.weekdayGoal : 40000;
    if (goalType === 'fri') todayTargetNet = mSets.friGoal !== undefined ? mSets.friGoal : 60000;
    else if (goalType === 'sat') todayTargetNet = mSets.satGoal !== undefined ? mSets.satGoal : 60000;
    else if (goalType === 'sun') todayTargetNet = mSets.sunGoal !== undefined ? mSets.sunGoal : 60000;
    else if (goalType === 'holiday') todayTargetNet = mSets.holidayGoal !== undefined ? mSets.holidayGoal : 60000;
    else if (goalType === 'eve') todayTargetNet = mSets.eveGoal !== undefined ? mSets.eveGoal : 60000;
    
    if (mSets && mSets.customGoals && mSets.customGoals[selectedDate] !== undefined) {
        todayTargetNet = mSets.customGoals[selectedDate];
    }
    
    const inputNet = document.getElementById('input-goal-net');
    const inputGross = document.getElementById('input-goal-gross');
    if (inputNet && inputGross) {
        inputNet.value = todayTargetNet;
        inputGross.value = Math.round(todayTargetNet * 1.1);
    }
    
    UI.show('goal-edit-modal', true);
}

function closeGoalEditModal() {
    UI.show('goal-edit-modal', false);
}

function saveGoalEditModal() {
    try {
        const workDateEl = document.getElementById('work-date');
        if (!workDateEl) {
            alert('システムエラー: 日付入力フィールドが見つかりません。');
            return;
        }
        const selectedDate = workDateEl.value;
        if (!selectedDate) {
            alert('システムエラー: 日付が設定されていません。');
            return;
        }
        const dateParts = selectedDate.split('-');
        if (dateParts.length < 2) {
            alert('システムエラー: 日付の形式が不正です: ' + selectedDate);
            return;
        }
        const year = parseInt(dateParts[0]);
        const month = parseInt(dateParts[1]);
        const key = `${year}-${String(month).padStart(2, '0')}`;
        
        const inputNet = document.getElementById('input-goal-net');
        if (!inputNet) {
            alert('システムエラー: 入力フォームが見つかりません。');
            return;
        }
        const val = parseFloat(inputNet.value);
        
        if (isNaN(val) || val < 0) {
            alert('正しい数値（0以上）を入力してください。');
            return;
        }
        
        // taxi_v11_sets を更新して保存
        const sets = DB.load('taxi_v11_sets', {});
        if (!sets.monthly) sets.monthly = {};
        if (!sets.monthly[key]) {
            sets.monthly[key] = {
                goal: sets.goal !== undefined ? sets.goal : CONFIG.DEFAULT_GOAL,
                days: sets.days !== undefined ? sets.days : CONFIG.DEFAULT_DAYS,
                weekdayGoal: 40000,
                weekendGoal: 60000,
                workDates: [],
                customGoals: {}
            };
        }
        if (!sets.monthly[key].customGoals) {
            sets.monthly[key].customGoals = {};
        }
        
        sets.monthly[key].customGoals[selectedDate] = val;
        syncGoalWithMonthlyRates(sets, key);
        DB.save('taxi_v11_sets', sets);
        
        // 表示の更新
        try {
            refreshCalc();
        } catch (sumErr) {
            alert('画面更新中にエラーが発生しました: ' + sumErr.message);
        }
        
        try {
            loadMonthlySettings(); // 設定画面とも同期
        } catch (setErr) {
            // 設定画面が初期化されていない時のエラーは許容
        }
        
        closeGoalEditModal();
    } catch (err) {
        alert('保存処理全体でエラーが発生しました: ' + err.message);
    }
}

function resetTodayGoal() {
    try {
        const selectedDate = document.getElementById('work-date').value;
        const dateParts = selectedDate.split('-');
        const year = parseInt(dateParts[0]);
        const month = parseInt(dateParts[1]);
        const key = `${year}-${String(month).padStart(2, '0')}`;
        
        // 保存
        const sets = DB.load('taxi_v11_sets', {});
        if (sets.monthly && sets.monthly[key] && sets.monthly[key].customGoals) {
            delete sets.monthly[key].customGoals[selectedDate];
            syncGoalWithMonthlyRates(sets, key);
            DB.save('taxi_v11_sets', sets);
        }
        
        // 表示の更新
        try {
            refreshCalc();
        } catch (sumErr) {
            alert('画面更新中にエラーが発生しました: ' + sumErr.message);
        }
        
        try {
            loadMonthlySettings();
        } catch (setErr) {
            // 許容
        }
        
        closeGoalEditModal();
    } catch (err) {
        alert('リセット処理中にエラーが発生しました: ' + err.message);
    }
}

function removeCustomGoalFromSettings(dateStr) {
    try {
        if (!confirm(`${dateStr} の個別目標設定を削除してよろしいですか？`)) {
            return;
        }
        
        const dateParts = dateStr.split('-');
        const year = parseInt(dateParts[0]);
        const month = parseInt(dateParts[1]);
        const key = `${year}-${String(month).padStart(2, '0')}`;
        
        const sets = DB.load('taxi_v11_sets', {});
        if (sets.monthly && sets.monthly[key] && sets.monthly[key].customGoals) {
            delete sets.monthly[key].customGoals[dateStr];
            syncGoalWithMonthlyRates(sets, key);
            DB.save('taxi_v11_sets', sets);
        }
        
        // メモリ内の設定変数の実体があればそこからも同期・削除
        if (typeof mSets !== 'undefined' && mSets && mSets.customGoals && mSets.customGoals[dateStr] !== undefined) {
            delete mSets.customGoals[dateStr];
        }
        
        // 画面の更新
        refreshCalc();
        loadMonthlySettings();
    } catch (err) {
        alert('削除処理中にエラーが発生しました: ' + err.message);
    }
}

// ⚠️ イレギュラー日設定モーダル用関数群
let currentIrregularTargetDate = null;

function openIrregularModal(dateStr) {
    const targetDate = dateStr || getSelectedDateStr();
    currentIrregularTargetDate = targetDate;
    
    const stateObj = loadWorkState(targetDate);
    const dateLabelEl = document.getElementById('irregular-modal-date');
    const noteEl = document.getElementById('input-irregular-note');
    
    if (dateLabelEl) {
        const [y, m, d] = targetDate.split('-');
        dateLabelEl.innerText = `${y}年${m}月${d}日`;
    }
    
    toggleIrregularModalSwitch(!!stateObj.isIrregular);

    if (noteEl) {
        noteEl.value = stateObj.irregularNote || "";
    }
    
    UI.show('irregular-modal', true);
}

function toggleIrregularModalSwitch(forcedState) {
    const chkEl = document.getElementById('input-is-irregular');
    const boxEl = document.getElementById('irregular-switch-box');
    const trackEl = document.getElementById('irregular-toggle-track');
    const thumbEl = document.getElementById('irregular-toggle-thumb');

    if (!chkEl) return;

    const newState = (forcedState !== undefined) ? !!forcedState : !chkEl.checked;
    chkEl.checked = newState;

    if (newState) {
        if (boxEl) {
            boxEl.style.background = 'rgba(255, 159, 10, 0.15)';
            boxEl.style.border = '1.5px solid #ff9f0a';
        }
        if (trackEl) trackEl.style.background = '#ff9f0a';
        if (thumbEl) thumbEl.style.left = '25px';
    } else {
        if (boxEl) {
            boxEl.style.background = 'rgba(255, 255, 255, 0.03)';
            boxEl.style.border = '1.5px solid var(--border)';
        }
        if (trackEl) trackEl.style.background = 'rgba(255, 255, 255, 0.2)';
        if (thumbEl) thumbEl.style.left = '3px';
    }
}

function closeIrregularModal() {
    UI.show('irregular-modal', false);
}

function saveIrregularModal() {
    if (!currentIrregularTargetDate) return;
    const stateObj = loadWorkState(currentIrregularTargetDate);
    const chkEl = document.getElementById('input-is-irregular');
    const noteEl = document.getElementById('input-irregular-note');
    
    stateObj.isIrregular = chkEl ? chkEl.checked : false;
    stateObj.irregularNote = noteEl ? noteEl.value.trim() : "";
    
    saveWorkState(currentIrregularTargetDate, stateObj);
    closeIrregularModal();
    refreshCalc();
}

function resetIrregularModal() {
    if (!currentIrregularTargetDate) return;
    const stateObj = loadWorkState(currentIrregularTargetDate);
    stateObj.isIrregular = false;
    stateObj.irregularNote = "";
    
    saveWorkState(currentIrregularTargetDate, stateObj);
    closeIrregularModal();
    refreshCalc();
}
