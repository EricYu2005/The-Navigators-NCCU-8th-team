/**
 * app.js
 * 好選保健 PurePick - 跨品牌保健食品比較、去冗評估與服用日曆管理前端互動邏輯
 */

const SURVEYCAKE_URL = 'https://www.surveycake.com/s/8rpwQ';

// 研究驗證期間：一打開網站就開放全部功能（免填表、免登入）。
// 「方案」頁面只用來說明我們預計推出的收費方案，頁面最底下是填寫問卷按鈕。
// 若日後要恢復「填問卷才開通 Pro」的流程，把這裡改成 false 即可。
const ALL_FEATURES_OPEN = true;

const state = {
  supplements: [],
  wishlist: [],
  purchased: [],
  calendarLogs: {},
  wishlistAnalysis: null,
  finderResult: null,
  activeView: 'view-finder',
  shibaStep: 1,
  shibaBalloonOpen: false,
  shibaBubbleDismissed: false,
  expandedMobileCardIds: new Set(),
  catalogCategory: 'all',
  calendarYear: new Date().getFullYear(),
  calendarMonth: new Date().getMonth() + 1, // 1-12
  selectedDateStr: formatDateStr(new Date()),
  currentUser: null,
  isDemoCleared: false,
  _isPro: localStorage.getItem('purepick_pro') === 'true',
  get isPro() { return ALL_FEATURES_OPEN || this._isPro; },
  set isPro(value) { this._isPro = !!value; },
  hasProEntitlement: localStorage.getItem('purepick_pro_entitled') === 'true',
  userLead: null,
  analysisAccordions: {
    alerts: false,
    dosage: false,
    timing: false
  },
  reminderCardOpen: false,
  reminderSettings: {
    enabled: false,
    morning_time: '07:00',
    noon_time: '11:50',
    evening_time: '17:50',
    bedtime_time: '22:00',
    botBasicId: '@044ihumq',
    lineMessagingConfigured: false
  },
  familyContext: {
    group: null,
    myMember: null,
    members: [],
    maxMembers: 5
  },
  activeMemberId: null,
  elderPreviewMode: false,
  elderScanMode: false,
  pendingInviteCode: ''
};

function readLeadReceiptFromLocal(uid) {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(`purepick_lead_receipt_${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.name && parsed.email) return parsed;
    return null;
  } catch (e) {
    return null;
  }
}

function saveLeadReceiptToLocal(uid, receipt) {
  if (!uid || !receipt || !receipt.name || !receipt.email) return;
  try {
    localStorage.setItem(`purepick_lead_receipt_${uid}`, JSON.stringify({
      ...receipt,
      submittedAt: new Date().toISOString()
    }));
  } catch (e) {}
}

function getRealLineUserId() {
  return (state.currentUser && state.currentUser.userId) ? String(state.currentUser.userId).trim() : '';
}

function getOrCreateGuestWorkspaceId() {
  let gid = localStorage.getItem('purepick_guest_workspace_id');
  if (!gid) {
    gid = 'guest_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
    localStorage.setItem('purepick_guest_workspace_id', gid);
  }
  return gid;
}

function isUserEntitledToPro() {
  if (ALL_FEATURES_OPEN) return true;
  if (localStorage.getItem('purepick_survey_unlocked') === 'true') return true;
  const uid = getRealLineUserId();
  if (!uid) return false;
  if (state.userLead && (state.userLead.id || state.userLead.email)) return true;
  if (readLeadReceiptFromLocal(uid)) return true;
  if (state.hasProEntitlement && localStorage.getItem(`purepick_entitled_${uid}`) === 'true') return true;
  return false;
}
window.isUserEntitledToPro = isUserEntitledToPro;

function restoreProStatus() {
  if (!isUserEntitledToPro()) {
    openSurveyAndUnlockPro('restore_guard');
    return;
  }

  state.isPro = true;
  state.hasProEntitlement = true;
  localStorage.setItem('purepick_pro', 'true');
  localStorage.removeItem('purepick_demo_mode_guest');
  const uid = getRealLineUserId();
  if (uid) {
    localStorage.setItem(`purepick_pro_${uid}`, 'true');
    localStorage.setItem(`purepick_entitled_${uid}`, 'true');
    localStorage.removeItem(`purepick_demo_mode_${uid}`);
  }
  renderAuthUI();
  if (state.activeView === 'view-wishlist') {
    renderWishlistView();
  }
  if (state.activeView === 'view-calendar') {
    renderCalendarView();
  }
  closeSubscriptionModal();
  closeLeadModal();
  showToast('已一鍵恢復 Pro 方案，所有功能已全面解鎖！');
}
window.restoreProStatus = restoreProStatus;

let deferredPwaPrompt = null;

function formatDateStr(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function showToast(message, options = {}) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const { actionLabel, onAction, duration } = options || {};
  const el = document.createElement('div');
  el.className = actionLabel ? 'toast-msg toast-with-action' : 'toast-msg';

  const textSpan = document.createElement('span');
  textSpan.className = 'toast-text';
  textSpan.textContent = message;
  el.appendChild(textSpan);

  let timerId = null;
  const dismiss = () => {
    if (timerId) clearTimeout(timerId);
    el.remove();
  };

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action-btn';
    btn.textContent = actionLabel;
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = '復原中...';
      if (timerId) clearTimeout(timerId);
      try {
        await onAction();
      } finally {
        el.remove();
      }
    });
    el.appendChild(btn);
  }

  container.appendChild(el);
  const timeoutMs = typeof duration === 'number' ? duration : (actionLabel ? 6000 : 3200);
  timerId = setTimeout(dismiss, timeoutMs);
}

function getActiveProfileMember() {
  const members = state.familyContext?.members || [];
  if (members.length === 0) return null;
  if (state.activeMemberId) {
    const found = members.find(m => Number(m.id) === Number(state.activeMemberId));
    if (found) return found;
  }
  return state.familyContext?.myMember || members[0] || null;
}

function getActiveProfileDisplayName() {
  const active = getActiveProfileMember();
  if (active && active.displayName) return active.displayName;
  return state.currentUser?.displayName || '本人';
}

function isElderSimpleModeActive() {
  const myRole = state.familyContext?.myMember?.role || '';
  return myRole === 'elder' || !!state.elderPreviewMode;
}

function getActiveLineUserId() {
  const activeMember = getActiveProfileMember();
  if (activeMember && activeMember.storageKey) {
    return String(activeMember.storageKey).trim();
  }
  const realUid = getRealLineUserId();
  if (realUid) return realUid;
  if (localStorage.getItem('purepick_guest_isolated') === 'true' && localStorage.getItem('purepick_guest_use_demo') !== 'true') {
    return getOrCreateGuestWorkspaceId();
  }
  return '';
}

function getUserStateStorageKey() {
  const uid = getActiveLineUserId();
  return uid ? `purepick_user_state_v2_${uid}` : null;
}

function saveLoggedInUserStateToLocal() {
  const key = getUserStateStorageKey();
  if (!key) return;
  try {
    const customSupplements = (state.supplements || []).filter(s => Number(s.id) > 24 || s.source_channel === '消費者新增');
    const payload = {
      wishlistIds: (state.wishlist || []).map(x => Number(x.id)),
      purchasedIds: (state.purchased || []).map(x => Number(x.id)),
      customSupplements,
      calendarLogs: state.calendarLogs || {},
      reminderSettings: state.reminderSettings || null,
      updatedAt: Date.now()
    };
    localStorage.setItem(key, JSON.stringify(payload));
  } catch (e) {
    console.error('儲存本機使用者狀態失敗:', e);
  }
}

function readLoggedInUserStateFromLocal() {
  const key = getUserStateStorageKey();
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

// ========================================================
// 1. 初始化與資料載入
// ========================================================
function applyThemeMode(mode) {
  const effective = mode === 'system'
    ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : (mode === 'dark' ? 'dark' : 'light');

  document.documentElement.setAttribute('data-theme', effective);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', effective === 'dark' ? '#0F172A' : '#FCFCFA');
  }
  document.querySelectorAll('#theme-selector-grid .theme-option-card').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.themeOpt === mode);
  });
}

function initThemeMode() {
  const saved = localStorage.getItem('purepick_theme_mode') || 'light';
  state.themeMode = saved;
  applyThemeMode(saved);
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) {
      mq.addEventListener('change', () => {
        if ((localStorage.getItem('purepick_theme_mode') || 'light') === 'system') {
          applyThemeMode('system');
        }
      });
    }
  }
}

function setThemeMode(mode) {
  const validMode = ['light', 'dark', 'system'].includes(mode) ? mode : 'light';
  state.themeMode = validMode;
  localStorage.setItem('purepick_theme_mode', validMode);
  applyThemeMode(validMode);
  const labels = {
    light: '已切換為「明亮臨床模式」',
    dark: '已切換為「深色護眼模式」',
    system: '已設定為「跟隨系統自動切換」'
  };
  showToast(labels[validMode]);
}
window.setThemeMode = setThemeMode;

document.addEventListener('DOMContentLoaded', async () => {
  initThemeMode();
  checkIosPwaPrompt();
  const initialParams = new URLSearchParams(window.location.search);
  const requestedView = initialParams.get('view');
  const urlInvite = (initialParams.get('family_invite') || '').trim().toUpperCase();
  const isReturningFromLine = initialParams.get('line_login') === 'success';
  if (urlInvite) {
    state.pendingInviteCode = urlInvite;
    try { sessionStorage.setItem('purepick_pending_invite', urlInvite); } catch (e) {}
  } else {
    try {
      const savedInv = sessionStorage.getItem('purepick_pending_invite');
      if (savedInv) state.pendingInviteCode = savedInv;
    } catch (e) {}
  }

  await initUserAuth();
  await loadFamilyContext();
  await loadBootstrapData();
  await handleIncomingPwaShare();
  applyRoleExperienceUI();

  if (state.pendingInviteCode) {
    const codeToHandle = state.pendingInviteCode;
    if (isReturningFromLine && getRealLineUserId()) {
      await submitJoinFamilyByCode(codeToHandle, true);
    } else {
      await openFamilyInviteModal(codeToHandle);
    }
  } else if (isElderSimpleModeActive()) {
    switchView(requestedView === 'settings' ? 'view-settings' : 'view-elder-home');
  } else if (requestedView === 'calendar') {
    switchView('view-calendar');
  } else if (requestedView === 'wishlist') {
    switchView('view-wishlist');
  } else if (requestedView === 'settings') {
    switchView('view-settings');
  }
});

let lastVisibilitySyncAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && getActiveLineUserId()) {
    const now = Date.now();
    if (now - lastVisibilitySyncAt > 8000) {
      lastVisibilitySyncAt = now;
      loadBootstrapData(true);
    }
  }
});

async function loadBootstrapData(skipLocalSync = false) {
  try {
    const uid = getActiveLineUserId();
    const qs = new URLSearchParams();
    if (uid) qs.set('lineUserId', uid);
    qs.set('_t', String(Date.now()));

    const res = await fetch(`/api/bootstrap?${qs.toString()}`, { cache: 'no-store' });
    const json = await res.json();
    if (json.success && json.data) {
      let data = json.data;

      // 已登入會員：僅在伺服器因重啟重置為空時，才由本機還原遺失資料；絕不用舊本機快取覆蓋伺服器上其他裝置的最新紀錄
      if (uid && !skipLocalSync) {
        const localState = readLoggedInUserStateFromLocal();
        if (localState) {
          const srvListEmpty = (data.wishlist || []).length === 0 && (data.purchased || []).length === 0;
          const locHasLists = (localState.wishlistIds || []).length > 0 || (localState.purchasedIds || []).length > 0;
          const srvLogKeys = Object.keys(data.calendarLogs || {}).length;
          const locLogEntries = Object.entries(localState.calendarLogs || {}).filter(([, l]) => {
            if (!l) return false;
            return (Array.isArray(l.takenIds) && l.takenIds.length > 0) || !!(l.energyLevel || l.digestionStatus || l.sleepEyeStatus || l.eyeStatus || l.note || l.isSickMode);
          });
          const needListRestore = srvListEmpty && locHasLists;
          const needLogsRestore = srvLogKeys === 0 && locLogEntries.length > 0;
          const needReminderRestore = !!(localState.reminderSettings && localState.reminderSettings.enabled && (!data.reminderSettings || !data.reminderSettings.enabled));

          if (needListRestore || needLogsRestore || needReminderRestore) {
            const syncBody = {
              lineUserId: uid,
              userName: state.currentUser?.displayName || '消費者'
            };
            if (needListRestore) {
              syncBody.wishlistIds = localState.wishlistIds || [];
              syncBody.purchasedIds = localState.purchasedIds || [];
              syncBody.customSupplements = localState.customSupplements || [];
            }
            if (needLogsRestore) {
              syncBody.calendarLogs = Object.fromEntries(locLogEntries);
            }
            if (needReminderRestore) {
              syncBody.reminderSettings = localState.reminderSettings;
            }
            const syncRes = await fetch('/api/user-state/sync', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(syncBody)
            });
            const syncJson = await syncRes.json();
            if (syncJson.success && syncJson.data) {
              data = { ...data, ...syncJson.data };
            }
          }
        }
      }

      state.supplements = data.supplements || [];
      state.wishlist = data.wishlist || [];
      state.purchased = data.purchased || [];
      state.calendarLogs = data.calendarLogs || {};
      state.wishlistAnalysis = data.wishlistAnalysis || null;
      if (data.reminderSettings) {
        state.reminderSettings = { ...state.reminderSettings, ...data.reminderSettings };
      }
      state.isDemoCleared = state.wishlist.length === 0 && state.purchased.length === 0;
      if (uid) {
        saveLoggedInUserStateToLocal();
      }

      // 依 SurveyCake 解鎖狀態或伺服器資料庫確認 Pro 資格
      const realUid = getRealLineUserId();
      const surveyUnlocked = localStorage.getItem('purepick_survey_unlocked') === 'true';
      if (realUid) {
        let entitled = !!data.hasProEntitlement || surveyUnlocked;
        let leadObj = data.userLead || null;

        if (!entitled) {
          const localReceipt = readLeadReceiptFromLocal(realUid);
          if (localReceipt) {
            try {
              const resRestore = await fetch('/api/leads', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  name: localReceipt.name,
                  age: localReceipt.age || '35~49歲',
                  email: localReceipt.email,
                  satisfaction_score: localReceipt.satisfaction_score || 5,
                  note: localReceipt.note || '',
                  source: 'auto_restore_after_restart',
                  line_user_id: realUid
                })
              });
              const restoreJson = await resRestore.json();
              if (restoreJson && restoreJson.success) {
                entitled = true;
                leadObj = { id: restoreJson.data?.leadId || 1, ...localReceipt };
              }
            } catch (e) {
              entitled = true;
              leadObj = localReceipt;
            }
          }
        } else if (leadObj && leadObj.name && leadObj.contact_value && !readLeadReceiptFromLocal(realUid)) {
          saveLeadReceiptToLocal(realUid, {
            name: leadObj.name,
            age: '',
            email: leadObj.contact_value,
            satisfaction_score: leadObj.satisfaction_score || 5,
            note: ''
          });
        }

        state.hasProEntitlement = entitled;
        state.userLead = leadObj;

        if (!entitled) {
          state.isPro = false;
          localStorage.removeItem(`purepick_entitled_${realUid}`);
          localStorage.setItem(`purepick_pro_${realUid}`, 'false');
          localStorage.setItem('purepick_pro', 'false');
        } else {
          localStorage.setItem(`purepick_entitled_${realUid}`, 'true');
          const manualDemo = localStorage.getItem(`purepick_demo_mode_${realUid}`);
          if (manualDemo === 'free') {
            state.isPro = false;
            localStorage.setItem(`purepick_pro_${realUid}`, 'false');
            localStorage.setItem('purepick_pro', 'false');
          } else {
            state.isPro = true;
            localStorage.setItem(`purepick_pro_${realUid}`, 'true');
            localStorage.setItem('purepick_pro', 'true');
          }
        }
      } else if (surveyUnlocked) {
        state.hasProEntitlement = true;
        state.userLead = null;
        const manualDemo = localStorage.getItem('purepick_demo_mode_guest');
        state.isPro = manualDemo !== 'free';
        localStorage.setItem('purepick_pro', state.isPro ? 'true' : 'false');
        localStorage.setItem('purepick_pro_entitled', 'true');
      } else {
        state.isPro = false;
        state.hasProEntitlement = false;
        state.userLead = null;
        localStorage.setItem('purepick_pro', 'false');
        localStorage.removeItem('purepick_pro_entitled');
      }

      if (uid) {
        saveLoggedInUserStateToLocal();
      }

      updateNavBadges();
      renderAuthUI();
      renderCatalog();
      renderWishlistView();
      renderCalendarView();
      renderLineReminderCard();
    }
  } catch (err) {
    console.error('載入平台資料失敗:', err);
  }
}

function updateNavBadges() {
  const wCount = state.wishlist.length;
  const pCount = state.purchased.length;

  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setTxt('nav-wishlist-count', wCount);
  setTxt('nav-purchased-count', pCount);
  setTxt('m-wishlist-count', wCount);
  setTxt('m-purchased-count', pCount);
  setTxt('wishlist-panel-count', `${wCount} 款`);
  setTxt('purchased-cabinet-count', `${pCount} 款`);
  setTxt('analysis-purchased-count', `${pCount} 款服用中`);

  updateFinderNextStepBar();

  const demoBtn = document.getElementById('btn-toggle-demo');
  const demoLabel = document.getElementById('btn-toggle-demo-label');
  if (demoBtn) {
    demoBtn.title = state.isDemoCleared ? '恢復預設範例' : '清空範例';
    demoBtn.setAttribute('aria-label', demoBtn.title);
    demoBtn.classList.toggle('active', state.isDemoCleared);
    if (demoLabel) {
      demoLabel.textContent = state.isDemoCleared ? '恢復預設示範案例' : '清空目前示範資料';
    }
    if (state.currentUser) {
      demoBtn.style.display = 'none';
    }
  }
}

function updateFinderNextStepBar() {
  const bar = document.getElementById('finder-next-step-bar');
  const countEl = document.getElementById('fns-count-text');
  if (!bar) return;

  const wCount = (state.wishlist || []).length;
  const activeView = state.activeView || 'view-finder';
  if (activeView === 'view-finder' && wCount > 0) {
    const wCost = Math.round(state.wishlist.reduce((sum, x) => sum + Number(x.monthly_cost || 0), 0));
    if (countEl) {
      countEl.textContent = `已選 ${wCount} 款（月 $${wCost}）`;
    }
    bar.style.display = 'inline-flex';
  } else {
    bar.style.display = 'none';
  }
}
window.updateFinderNextStepBar = updateFinderNextStepBar;

function renderSettingsView() {
  renderAuthUI();
  renderFamilyManagementCard();
  renderLineReminderCard();
  applyThemeMode(localStorage.getItem('purepick_theme_mode') || 'light');
}
window.renderSettingsView = renderSettingsView;

function toggleSettingsView() {
  if (state.activeView === 'view-settings') {
    closeSettingsView();
  } else {
    switchView('view-settings');
  }
}
window.toggleSettingsView = toggleSettingsView;

function closeSettingsView() {
  if (isElderSimpleModeActive()) {
    switchView('view-elder-home');
    return;
  }
  const fallback = (state.previousView && state.previousView !== 'view-settings')
    ? state.previousView
    : 'view-finder';
  switchView(fallback);
}
window.closeSettingsView = closeSettingsView;

let shibaRunTimer = null;

function handleShibaPresenceOnViewSwitch(prevView, nextView) {
  const dock = document.getElementById('shiba-side-dock');
  if (!dock) return;

  if (shibaRunTimer) {
    clearTimeout(shibaRunTimer);
    shibaRunTimer = null;
  }

  // 從「尋找」切往「分析／日曆／設定」：收起對話氣泡並讓小柴犬轉身往左側小跑步退場
  if (prevView === 'view-finder' && nextView !== 'view-finder') {
    closeShibaWizard(true);
    const bubbleText = document.getElementById('shiba-dock-bubble-text');
    if (bubbleText) {
      bubbleText.innerHTML = '<strong>先去旁邊等你，汪！</strong><span>需要找保健品隨時回「尋找」叫我喔！</span>';
    }
    dock.classList.remove('is-hidden', 'is-running-in');
    dock.classList.add('is-running-away');
    shibaRunTimer = setTimeout(() => {
      dock.classList.remove('is-running-away');
      dock.classList.add('is-hidden');
    }, 370);
  } else if (prevView !== 'view-finder' && nextView === 'view-finder') {
    // 切回「尋找」頁：小柴犬從畫面左側輕快小跑步回來坐好
    const bubble = document.getElementById('shiba-dock-bubble');
    const bubbleText = document.getElementById('shiba-dock-bubble-text');
    if (bubbleText) {
      bubbleText.innerHTML = state.finderResult
        ? '<strong>汪！我回來啦！</strong><span>點我可以隨時重新配對不同預算方案 &rarr;</span>'
        : '<strong>汪！想找什麼保健品呢？</strong><span>點我對話，3 步幫你挑出不重複組合 &rarr;</span>';
    }
    if (bubble && !state.shibaBubbleDismissed && !state.shibaBalloonOpen) {
      bubble.style.display = 'block';
    }
    dock.classList.remove('is-hidden', 'is-running-away');
    dock.classList.add('is-running-in');
    shibaRunTimer = setTimeout(() => {
      dock.classList.remove('is-running-in');
    }, 450);
  } else if (nextView !== 'view-finder') {
    dock.classList.add('is-hidden');
  }
}

function switchView(viewId) {
  let targetView = viewId;
  if (isElderSimpleModeActive() && !['view-elder-home', 'view-settings'].includes(targetView)) {
    targetView = 'view-elder-home';
  }
  const prevView = state.activeView;
  if (prevView && prevView !== 'view-settings' && targetView === 'view-settings') {
    state.previousView = prevView;
  }
  state.activeView = targetView;
  document.querySelectorAll('.view-section').forEach(sec => {
    sec.classList.toggle('active', sec.id === targetView);
  });
  document.querySelectorAll('.b-tab-item[data-target]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.target === targetView);
  });
  const headerSettingsBtn = document.getElementById('btn-header-settings');
  if (headerSettingsBtn) {
    headerSettingsBtn.classList.toggle('is-active', targetView === 'view-settings');
  }

  handleShibaPresenceOnViewSwitch(prevView, targetView);
  updateFinderNextStepBar();

  if (typeof closeMobileDailyDrawer === 'function') {
    closeMobileDailyDrawer();
  }
  if (targetView === 'view-elder-home') {
    renderElderHomeView();
  } else if (targetView === 'view-wishlist') {
    renderWishlistView();
  } else if (targetView === 'view-calendar') {
    renderCalendarView();
  } else if (targetView === 'view-settings') {
    renderSettingsView();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
window.switchView = switchView;

// ========================================================
// 2. 【功能一：尋找】互動式需求表單與跨品牌比較
// ========================================================
function fillFinderSample(sampleId) {
  const samples = {
    1: {
      text: '我是軟體工程師，每天看電腦螢幕超過 10 小時，下午眼睛非常乾澀酸疲；平常三餐都吃外食便當，幾乎沒吃魚，想找真正高濃度划算的護眼跟魚油組合。',
      goals: ['eye', 'cardio'],
      budget: '1200_2000',
      diet: 'all',
      form: 'all'
    },
    2: {
      text: '最近趕專案常熬夜到凌晨，白天上班精神很差、容易嘴破；可是晚上躺到床上又很淺眠多夢、半夜容易醒來，希望白天有精神、晚上能放鬆好睡。',
      goals: ['energy', 'bone'],
      budget: '1200_2000',
      diet: 'all',
      form: 'all'
    },
    3: {
      text: '平常青菜吃得少，常常兩三天才排便一次而且肚子容易脹氣；之前買過市售乳酸菌覺得太甜像在吃糖粉，想找無添加糖跟香料的足量益生菌。',
      goals: ['gut'],
      budget: '500_1200',
      diet: 'vegan',
      form: 'powder'
    },
    4: {
      text: '想幫家裡長輩挑保健品，長輩最近走路上下樓梯覺得關節卡卡、晚上睡不好容易抽筋，而且很怕吞大顆的膠囊，預算大概兩千到三千元以內。',
      goals: ['bone', 'cardio'],
      budget: '2000_3000',
      diet: 'all',
      form: 'small'
    }
  };

  const s = samples[sampleId];
  if (!s) return;

  const textEl = document.getElementById('finder-free-text');
  if (textEl) textEl.value = s.text;

  document.querySelectorAll('#goal-checkbox-grid input[name="goal"]').forEach(cb => {
    cb.checked = s.goals.includes(cb.value);
  });

  document.querySelectorAll('#budget-radio-grid input[name="budgetTier"]').forEach(rb => {
    rb.checked = rb.value === s.budget;
  });

  const dietEl = document.getElementById('finder-diet');
  if (dietEl) dietEl.value = s.diet;
  document.querySelectorAll('input[name="shibaDietRadio"]').forEach(rb => {
    rb.checked = rb.value === s.diet;
  });

  const formEl = document.getElementById('finder-form-pref');
  if (formEl) formEl.value = s.form;
  document.querySelectorAll('input[name="shibaFormRadio"]').forEach(rb => {
    rb.checked = rb.value === s.form;
  });

  handleFinderSubmit();
}
window.fillFinderSample = fillFinderSample;

let shibaAutoStepTimer = null;

function setShibaWizardMood(mood, speechText) {
  const dock = document.getElementById('shiba-side-dock');
  const speechEl = document.getElementById('shiba-wizard-speech');
  const moods = ['mood-idle', 'mood-listening', 'mood-searching', 'mood-happy'];

  if (dock) {
    moods.forEach(m => dock.classList.remove(m));
    dock.classList.add(`mood-${mood}`);
  }

  if (speechEl && speechText) {
    speechEl.textContent = speechText;
  }
}
window.setShibaWizardMood = setShibaWizardMood;

function dismissShibaDockBubble(e) {
  if (e) e.stopPropagation();
  state.shibaBubbleDismissed = true;
  const bubble = document.getElementById('shiba-dock-bubble');
  if (bubble) bubble.style.display = 'none';
}
window.dismissShibaDockBubble = dismissShibaDockBubble;

function toggleShibaFreeText() {
  const wrap = document.getElementById('shiba-freetext-wrap');
  const label = document.getElementById('shiba-freetext-toggle-label');
  if (!wrap) return;
  const willShow = wrap.style.display === 'none';
  wrap.style.display = willShow ? 'block' : 'none';
  if (label) {
    label.textContent = willShow ? '收起補充說明' : '用一句話自己補充狀況（選填）';
  }
  if (willShow) {
    const ta = document.getElementById('finder-free-text');
    if (ta) ta.focus();
    setShibaWizardMood('listening', '汪！把你的生活習慣或困擾寫下來，我一併幫你考量！');
  }
}
window.toggleShibaFreeText = toggleShibaFreeText;

function goToShibaWizardStep(stepNum) {
  const step = Math.min(3, Math.max(1, Number(stepNum) || 1));
  state.shibaStep = step;

  document.querySelectorAll('.shiba-step-pane').forEach(pane => {
    pane.classList.toggle('active', Number(pane.dataset.stepPane) === step);
  });

  const stepBadge = document.getElementById('shiba-step-indicator');
  if (stepBadge) {
    stepBadge.textContent = `${step} / 3`;
  }

  const prevBtn = document.getElementById('btn-shiba-prev');
  const nextBtn = document.getElementById('btn-shiba-next');
  const submitBtn = document.getElementById('btn-run-finder');

  if (prevBtn) prevBtn.style.display = step > 1 ? 'inline-flex' : 'none';
  if (nextBtn) nextBtn.style.display = step < 3 ? 'inline-flex' : 'none';
  if (submitBtn) submitBtn.style.display = step === 3 ? 'inline-flex' : 'none';

  if (step === 1) {
    setShibaWizardMood('idle', '汪！最近最想改善哪個狀況呢？（可複選）');
  } else if (step === 2) {
    setShibaWizardMood('listening', '收到！每個月預算大概想控制在多少？');
  } else if (step === 3) {
    setShibaWizardMood('idle', '最後確認！有特別的飲食或吞膠囊習慣嗎？');
  }
}
window.goToShibaWizardStep = goToShibaWizardStep;

function onShibaGoalChange() {
  const checked = Array.from(document.querySelectorAll('#goal-checkbox-grid input[name="goal"]:checked')).map(el => el.value);
  const lines = {
    eye: '盯螢幕眼睛乾酸嗎？游離型葉黃素交給我比價！',
    cardio: '外食少吃魚對吧？幫你找高濃度划算魚油！',
    energy: '常熬夜沒精神嗎？幫你挑足量 B 群且避開重複！',
    gut: '排便不順脹氣收到！幫你挑無糖粉足量益生菌！',
    bone: '想提升睡眠與補鈣嗎？幫你鎖定好吸收配方！',
    beauty: '想養出好氣色收到！挑單純膠原不花冤枉錢！'
  };
  if (checked.length === 0) {
    setShibaWizardMood('listening', '汪？至少勾選 1 個狀況（或點下方補充說明）喔！');
  } else {
    const latest = checked[checked.length - 1];
    setShibaWizardMood('listening', lines[latest] || `已記下 ${checked.length} 項需求，點「下一步」選預算吧！`);
  }
}
window.onShibaGoalChange = onShibaGoalChange;

function onShibaBudgetRowClick(val) {
  document.querySelectorAll('#budget-radio-grid input[name="budgetTier"]').forEach(rb => {
    rb.checked = rb.value === val;
  });
  setShibaWizardMood('listening', '好喔！預算記下來了，最後確認一下習慣！');
  if (shibaAutoStepTimer) clearTimeout(shibaAutoStepTimer);
  shibaAutoStepTimer = setTimeout(() => {
    goToShibaWizardStep(3);
  }, 170);
}
window.onShibaBudgetRowClick = onShibaBudgetRowClick;

function syncShibaSelect(selectId, val) {
  const el = document.getElementById(selectId);
  if (el) el.value = val;
  const tips = {
    vegan: '收到！只幫你挑全素可食的配方，汪！',
    powder: '怕吞膠囊沒問題！優先幫你找粉包與好入口劑型！',
    small: '偏好小顆好吞記下來囉！按下按鈕我就出發翻找！'
  };
  setShibaWizardMood('listening', tips[val] || '設定好囉！按下「開始幫我找」我就拿放大鏡出發！');
}
window.syncShibaSelect = syncShibaSelect;

function openShibaWizard(initialStep = 1) {
  if (state.activeView !== 'view-finder') {
    switchView('view-finder');
  }
  const balloon = document.getElementById('shiba-speech-balloon');
  const dockBubble = document.getElementById('shiba-dock-bubble');
  if (dockBubble) dockBubble.style.display = 'none';
  if (balloon) {
    balloon.style.display = 'block';
  }
  state.shibaBalloonOpen = true;
  goToShibaWizardStep(initialStep);
}
window.openShibaWizard = openShibaWizard;

function closeShibaWizard(silent = false) {
  const balloon = document.getElementById('shiba-speech-balloon');
  const dockBubble = document.getElementById('shiba-dock-bubble');
  if (balloon) {
    balloon.style.display = 'none';
  }
  state.shibaBalloonOpen = false;
  if (dockBubble && !state.shibaBubbleDismissed && state.activeView === 'view-finder') {
    dockBubble.style.display = 'block';
  }
  if (!silent) {
    setShibaWizardMood('idle');
  }
}
window.closeShibaWizard = closeShibaWizard;

function toggleShibaBalloon() {
  if (state.shibaBalloonOpen) {
    closeShibaWizard();
  } else {
    openShibaWizard(1);
  }
}
window.toggleShibaBalloon = toggleShibaBalloon;

function toggleFinderDrawer(forceOpen) {
  if (forceOpen === false) {
    closeShibaWizard();
  } else {
    openShibaWizard(1);
  }
}
window.toggleFinderDrawer = toggleFinderDrawer;

async function handleFinderSubmit(e) {
  if (e) e.preventDefault();

  const freeText = document.getElementById('finder-free-text')?.value || '';
  const goals = Array.from(document.querySelectorAll('#goal-checkbox-grid input[name="goal"]:checked')).map(el => el.value);
  const budgetTier = document.querySelector('#budget-radio-grid input[name="budgetTier"]:checked')?.value || '1200_2000';
  const diet = document.getElementById('finder-diet')?.value || 'all';
  const formPref = document.getElementById('finder-form-pref')?.value || 'all';

  const btn = document.getElementById('btn-run-finder');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '翻找中...';
  }
  setShibaWizardMood('searching', '汪汪！正在翻找 24 款成分表、幫你踢掉重複與溢價品...');

  try {
    const [res] = await Promise.all([
      fetch('/api/finder/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ freeText, goals, diet, formPref, budgetTier })
      }),
      new Promise(r => setTimeout(r, 750))
    ]);
    const json = await res.json();
    if (json.success && json.data) {
      state.finderResult = json.data;
      renderFinderResult(json.data);
      const bundleCount = (json.data.recommendedBundle || []).length;
      const maxCap = json.data.budgetRange?.max || 0;
      if (bundleCount > 0) {
        setShibaWizardMood('happy', `汪！找到囉！嚴格控制在預算內挑出 ${bundleCount} 款高 CP 組合（月花費 $${json.data.bundleMonthlyCost}）！`);
      } else {
        setShibaWizardMood('listening', `汪！這個品類市售最低價超過每月 $${maxCap}，幫你守住預算不亂湊，下方列出單品供參考！`);
      }

      state.shibaBubbleDismissed = false;
      const bubbleText = document.getElementById('shiba-dock-bubble-text');
      if (bubbleText) {
        bubbleText.innerHTML = bundleCount > 0
          ? `<strong>汪！預算內配好 ${bundleCount} 款組合囉！</strong><span>想換條件重挑，隨時再點我對話 &rarr;</span>`
          : `<strong>汪！已幫你守住預算上限！</strong><span>想調整預算或目標，隨時再點我對話 &rarr;</span>`;
      }

      setTimeout(() => {
        closeShibaWizard(true);
        const area = document.getElementById('finder-result-area');
        if (area) {
          area.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 850);
    }
  } catch (err) {
    setShibaWizardMood('idle', '嗚...剛剛網路好像抖了一下，請再按一次讓我重找！');
    showToast('分析發生錯誤，請稍後再試');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '開始幫我找';
    }
  }
}
window.handleFinderSubmit = handleFinderSubmit;

function toggleFinderCriteriaDetails() {
  state.finderCriteriaOpen = !state.finderCriteriaOpen;
  const box = document.getElementById('finder-criteria-collapse');
  const btn = document.getElementById('btn-finder-criteria-toggle');
  if (box) box.style.display = state.finderCriteriaOpen ? 'block' : 'none';
  if (btn) btn.innerHTML = state.finderCriteriaOpen ? '收起挑選標準 &#9652;' : '查看挑選標準 &#9662;';
}
window.toggleFinderCriteriaDetails = toggleFinderCriteriaDetails;

function renderFinderResult(result) {
  const area = document.getElementById('finder-result-area');
  if (!area) return;

  const bundleItems = result.recommendedBundle || [];
  const bundleIds = bundleItems.map(x => x.id);
  const skippedCats = result.skippedCategories || [];
  const closestItem = result.closestSingleItem || null;
  const minCap = result.budgetRange?.min || 0;
  const maxCap = result.budgetRange?.max || 0;
  const hasUnlimitedCap = maxCap >= 90000;
  const rangeText = hasUnlimitedCap
    ? `NT$ ${minCap} 以上 / 月`
    : (minCap > 0 ? `NT$ ${minCap} ~ ${maxCap} / 月` : `NT$ ${maxCap} 以下 / 月`);

  let bundleBarHtml = '';
  if (bundleItems.length > 0) {
    let capSubNote = `預算區間最優組合（共 ${bundleItems.length} 款・符合 ${rangeText}）`;
    if (!hasUnlimitedCap && skippedCats.length > 0) {
      capSubNote = `嚴格守住 ${rangeText}・保留核心 ${bundleItems.length} 款（略過超額「${skippedCats.join('、')}」）`;
    } else if (minCap > 0 && result.bundleMonthlyCost < minCap) {
      capSubNote = `已選所選品類頂規方案（共 ${bundleItems.length} 款・市售高規合計 NT$ ${result.bundleMonthlyCost}/月，無須硬湊至 $${minCap}）`;
    }
    bundleBarHtml = `
      <div class="bundle-recommendation-bar" style="margin-bottom:0.85rem;">
        <div>
          <div style="font-size:0.8rem; color:#d1fae5;">${capSubNote}</div>
          <div style="font-size:1.02rem; font-weight:800; margin-top:0.15rem;">
            ${bundleItems.map(x => `${x.brand} ${x.name}`).join(' ＋ ')}
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:0.85rem; flex-wrap:wrap;">
          <div>
            <span class="bundle-price-tag">NT$ ${result.bundleMonthlyCost} / 月</span>
            <span style="font-size:0.78rem; color:#e2e8f0;">（日 $${result.bundleDailyCost}）</span>
          </div>
          <button type="button" class="btn btn-primary" style="background:#ffffff; color:#0E6251; font-weight:800;" onclick="addBundleToWishlist([${bundleIds.join(',')}])">
            一鍵檢查重複 &rarr;
          </button>
        </div>
      </div>
    `;
  } else {
    const closestText = closestItem
      ? `所選品類市售最低為「${closestItem.brand} ${closestItem.name}（NT$ ${closestItem.monthly_cost} / 月）」，可參考下方單品比較`
      : '目前所選條件下無符合預算上限之商品';
    bundleBarHtml = `
      <div class="bundle-recommendation-bar" style="margin-bottom:0.85rem;">
        <div>
          <div style="font-size:0.8rem; color:#fde68a;">嚴格守住 NT$ ${maxCap} / 月預算上限（不強行湊單超標）</div>
          <div style="font-size:0.95rem; font-weight:700; margin-top:0.15rem;">
            ${closestText}
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:0.85rem; flex-wrap:wrap;">
          <span class="bundle-price-tag">0 款（NT$ 0 / 月）</span>
          ${closestItem ? `
            <button type="button" class="btn btn-outline" style="border-color:#e2e8f0; color:#ffffff;" onclick="addBundleToWishlist([${closestItem.id}])">
              單獨評估最接近款 ($${closestItem.monthly_cost}/月)
            </button>
          ` : ''}
        </div>
      </div>
    `;
  }

  const reasonsHtml = (result.matchedReasons || []).map(r => `
    <div class="finder-reason-item">
      <strong>【${r.category}｜${r.label}】</strong>
      <span>${r.buyingAdvice}</span>
    </div>
  `).join('');

  const comparisonsHtml = (result.categoryComparisons || []).map(group => {
    const cardsHtml = (group.products || []).slice(0, 3).map(item => renderSupplementCardHtml(item, item.id === group.topPickId)).join('');
    return `
      <div style="margin-top: 1.15rem;">
        <h3 class="finder-cat-compare-title">
          【${group.category}】前 3 高 CP 比較
        </h3>
        <div class="catalog-grid">
          ${cardsHtml}
        </div>
      </div>
    `;
  }).join('');

  const compliance = result.complianceNotice || {
    highRiskDetected: false,
    highRiskMessage: '',
    generalDisclaimer: '本推薦結果由公開營養標示與衛福部 DRIs 第八版上限（UL）之確定性規則引擎試算排序，非 AI 醫療診斷、不含品牌業配；保健食品屬一般食品，不具預防、改善或治療疾病之醫療效能。慢性病用藥、懷孕哺乳或特殊體質者，補充前請務必諮詢醫師或藥師。'
  };
  const ulSafeLabel = (result.bundleUlCheck && result.bundleUlCheck.allSafe === false)
    ? '需留意 UL 上限'
    : 'DRIs 第八版 UL 檢核通過';

  const highRiskAlertHtml = compliance.highRiskDetected
    ? `
      <div class="finder-highrisk-alert" role="alert">
        <div class="finder-highrisk-head">
          <strong>⚠️ 醫療／特殊體質分流提醒（非疾病治療建議）</strong>
          <button type="button" class="btn btn-sm btn-outline finder-highrisk-btn" onclick="openDoctorFullscreenModal()">
            開啟看診保健卡 &rarr;
          </button>
        </div>
        <p>${escapeHtml(compliance.highRiskMessage)}</p>
      </div>
    `
    : '';

  const complianceBoxHtml = `
    <div class="finder-compliance-box" role="note" aria-label="推薦合規與試算依據">
      <div class="finder-compliance-tags">
        <span class="finder-compliance-tag is-rule">確定性規則引擎試算（非 AI 自由推薦）</span>
        <span class="finder-compliance-tag">${ulSafeLabel}</span>
        <span class="finder-compliance-tag">0 品牌業配</span>
        <span class="finder-compliance-tag is-neutral">一般食品・非醫療診斷</span>
      </div>
      <p class="finder-compliance-text">${escapeHtml(compliance.generalDisclaimer)}</p>
    </div>
  `;

  const isOpen = !!state.finderCriteriaOpen;
  area.style.display = 'block';
  area.innerHTML = `
    <div class="card finder-result-card">
      ${highRiskAlertHtml}
      ${bundleBarHtml}

      <div class="result-summary-box result-summary-slim">
        <div class="result-summary-slim-head">
          <p class="result-summary-lead">${result.personalizedSummary}</p>
          <button type="button" class="btn-criteria-toggle" id="btn-finder-criteria-toggle" onclick="toggleFinderCriteriaDetails()">
            ${isOpen ? '收起挑選標準 &#9652;' : '查看挑選標準 &#9662;'}
          </button>
        </div>
        <div id="finder-criteria-collapse" style="display:${isOpen ? 'block' : 'none'}; margin-top:0.65rem;">
          ${reasonsHtml}
          <div class="dont-waste-box">
            <strong>省錢提醒：</strong>${result.dontWasteMoneyOn}
          </div>
        </div>
      </div>

      ${complianceBoxHtml}

      ${comparisonsHtml}
    </div>
  `;

  area.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function addBundleToWishlist(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  for (const id of ids) {
    await addToUserList(id, 'wishlist', true);
  }
  showToast('已將推薦組合加入「有興趣清單」！正在為您開啟重疊去冗分析...');
  switchView('view-wishlist');
}
window.addBundleToWishlist = addBundleToWishlist;

// ========================================================
// 3. 跨品牌保健品透明比價庫渲染
// ========================================================
function setCatalogCategory(cat) {
  state.catalogCategory = cat;
  document.querySelectorAll('#category-filter-pills .cat-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.cat === cat);
  });
  const headerCatSelect = document.getElementById('header-cat-select');
  if (headerCatSelect && headerCatSelect.value !== cat) {
    headerCatSelect.value = cat;
  }
  renderCatalog();
}
window.setCatalogCategory = setCatalogCategory;

function handleHeaderCategoryChange(cat) {
  if (state.activeView !== 'view-finder') {
    switchView('view-finder');
  }
  setCatalogCategory(cat);
  const catalogSection = document.getElementById('catalog-section-card');
  if (catalogSection) {
    catalogSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
window.handleHeaderCategoryChange = handleHeaderCategoryChange;

function handleHeaderSearchInput(val) {
  if (state.activeView !== 'view-finder') {
    switchView('view-finder');
  }
  const desktopInput = document.getElementById('header-search-input');
  const mobileInput = document.getElementById('mobile-header-search-input');
  const catalogInput = document.getElementById('catalog-search-input');
  if (desktopInput && desktopInput.value !== val) desktopInput.value = val;
  if (mobileInput && mobileInput.value !== val) mobileInput.value = val;
  if (catalogInput && catalogInput.value !== val) catalogInput.value = val;
  renderCatalog();
}
window.handleHeaderSearchInput = handleHeaderSearchInput;

function getCategoryVisualTheme(category) {
  const map = {
    '魚油': {
      bg: 'linear-gradient(135deg, #FEF2F2 0%, #FFE4E6 100%)',
      accent: '#E11D48',
      en: 'OMEGA-3 EPA / DHA',
      svg: '<svg viewBox="0 0 24 24" stroke="#E11D48"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>'
    },
    '葉黃素': {
      bg: 'linear-gradient(135deg, #EFF6FF 0%, #DBEAFE 100%)',
      accent: '#3498DB',
      en: 'LUTEIN & ZEAXANTHIN',
      svg: '<svg viewBox="0 0 24 24" stroke="#3498DB"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>'
    },
    '益生菌': {
      bg: 'linear-gradient(135deg, #E8F8F5 0%, #D1FAE5 100%)',
      accent: '#1ABC9C',
      en: 'PROBIOTICS MICROBIOME',
      svg: '<svg viewBox="0 0 24 24" stroke="#1ABC9C"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg>'
    },
    'B群': {
      bg: 'linear-gradient(135deg, #FFFBEB 0%, #FEF3C7 100%)',
      accent: '#D97706',
      en: 'VITAMIN B COMPLEX',
      svg: '<svg viewBox="0 0 24 24" stroke="#D97706"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>'
    },
    '鈣鎂D': {
      bg: 'linear-gradient(135deg, #F5F3FF 0%, #EDE9FE 100%)',
      accent: '#6366F1',
      en: 'CALCIUM • MAGNESIUM • D3',
      svg: '<svg viewBox="0 0 24 24" stroke="#6366F1"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>'
    },
    '膠原蛋白': {
      bg: 'linear-gradient(135deg, #FDF2F8 0%, #FCE7F3 100%)',
      accent: '#EC4899',
      en: 'BIOACTIVE COLLAGEN',
      svg: '<svg viewBox="0 0 24 24" stroke="#EC4899"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>'
    }
  };
  return map[category] || map['益生菌'];
}

function renderCatalog() {
  const grid = document.getElementById('catalog-grid');
  if (!grid) return;

  const query = (document.getElementById('catalog-search-input')?.value || '').trim().toLowerCase();
  const sortBy = document.getElementById('catalog-sort-select')?.value || 'score_desc';

  let list = state.supplements.filter(item => {
    if (state.catalogCategory !== 'all' && item.category !== state.catalogCategory) {
      return false;
    }
    if (query) {
      const hay = `${item.brand} ${item.name} ${item.category} ${item.active_summary} ${item.absorption_form}`.toLowerCase();
      return hay.includes(query);
    }
    return true;
  });

  list.sort((a, b) => {
    if (sortBy === 'monthly_asc') return Number(a.monthly_cost) - Number(b.monthly_cost);
    if (sortBy === 'price_asc') return Number(a.price) - Number(b.price);
    return Number(a.daily_cost) - Number(b.daily_cost);
  });

  if (list.length === 0) {
    grid.innerHTML = `<div style="grid-column:1/-1; text-align:center; padding:2.5rem; color:var(--text-muted); background:var(--bg-subtle); border-radius:1rem;">找不到符合條件的保健食品，可嘗試切換分類或點選下方「＋」新增建檔。</div>`;
    return;
  }

  grid.innerHTML = list.map(item => renderSupplementCardHtml(item, false)).join('');
}
window.renderCatalog = renderCatalog;

function toggleMobileSuppCard(suppId, e) {
  if (e) {
    e.stopPropagation();
  }
  const id = Number(suppId);
  const isNowExpanded = !state.expandedMobileCardIds.has(id);
  if (isNowExpanded) {
    state.expandedMobileCardIds.add(id);
  } else {
    state.expandedMobileCardIds.delete(id);
  }
  document.querySelectorAll(`.supp-card[data-supp-id="${id}"]`).forEach(card => {
    card.classList.toggle('is-mobile-expanded', isNowExpanded);
    const labelEl = card.querySelector('.supp-mobile-expand-label');
    if (labelEl) {
      labelEl.textContent = isNowExpanded ? '收起' : '詳情';
    }
  });
}
window.toggleMobileSuppCard = toggleMobileSuppCard;

function renderSupplementCardHtml(item, isTopPick) {
  const inWishlist = state.wishlist.some(x => Number(x.id) === Number(item.id));
  const inPurchased = state.purchased.some(x => Number(x.id) === Number(item.id));
  const isExpanded = state.expandedMobileCardIds.has(Number(item.id));
  const theme = getCategoryVisualTheme(item.category);
  const score = Math.round(Number(item.value_score || 84));

  return `
    <div class="supp-card ${isTopPick ? 'top-recommended' : ''} ${isExpanded ? 'is-mobile-expanded' : ''}" data-supp-id="${item.id}">
      <div>
        <!-- 手機版專屬（<=768px）：緊湊橫式比價摘要列 -->
        <div class="supp-mobile-summary" onclick="toggleMobileSuppCard(${item.id}, event)">
          <div class="supp-mobile-icon-box" style="background:${theme.bg};">
            ${theme.svg}
          </div>
          <div class="supp-mobile-main">
            <div class="supp-mobile-meta">
              ${isTopPick ? '<span class="supp-mobile-top-tag">預算首選</span>' : ''}
              <span>${escapeHtml(item.category)}</span>
              <span>·</span>
              <span>${score}分</span>
              ${item.is_vegan ? '<span style="color:#10B981; font-weight:800;">· 全素</span>' : ''}
            </div>
            <h3 class="supp-mobile-title">${escapeHtml(item.brand)}｜${escapeHtml(item.name)}</h3>
            <div class="supp-mobile-ing">${escapeHtml(item.active_summary)}</div>
          </div>
          <div class="supp-mobile-price-col">
            <div class="supp-mobile-daily">NT$ ${Math.round(item.daily_cost)}<small>/日</small></div>
            <div class="supp-mobile-subprice">月 $${item.monthly_cost}</div>
          </div>
        </div>

        <!-- 電腦版（>768px）：精簡頂部視覺標頭 -->
        <div class="supp-visual-stage" style="background:${theme.bg};">
          <span class="supp-badge-topleft">
            ${isTopPick ? '預算首選・' : ''}效益 ${score} 分
          </span>
          <div class="supp-visual-inner">
            <div class="supp-visual-copy">
              <span class="supp-visual-en" style="color:${theme.accent};">${theme.en}</span>
              <span class="supp-visual-form">${escapeHtml(item.absorption_form || '標準配方')}</span>
            </div>
            <div class="supp-visual-icon-orb">
              ${theme.svg}
            </div>
          </div>
          <span class="supp-badge-bottomright">
            NT$ ${Math.round(item.daily_cost)} / 日・月 $${item.monthly_cost}
          </span>
          <div class="hover-gradient-overlay"></div>
        </div>

        <!-- 電腦版精簡主體（只留品名＋單行關鍵成分，優缺點預設收合） -->
        <div class="supp-desktop-compact">
          <div class="supp-sub-cat-row">
            <span>${escapeHtml(item.category)}</span>
            <span>•</span>
            <span>${escapeHtml(item.recommended_timing || '隨餐/飯後')}</span>
            ${item.is_vegan ? '<span style="color:#10B981; font-weight:800;">• 全素</span>' : ''}
          </div>
          <h3 class="supp-brand-title">${escapeHtml(item.brand)}｜${escapeHtml(item.name)}</h3>
          <div class="supp-compact-ing">${escapeHtml(item.active_summary)}</div>
        </div>

        <!-- 點擊「詳情」才展開的完整規格與優缺點（電腦與手機共用） -->
        <div class="supp-body-pad">
          <div class="supp-spec-list">
            <div class="spec-row">
              <span class="spec-tag">單盒規格：</span>
              <span>售價 $${item.price}（共 ${item.total_units} 份，每日 ${item.daily_units} 份，約吃 ${item.days_supply} 天）</span>
            </div>
            <div class="spec-row">
              <span class="spec-tag">劑型時段：</span>
              <span>${escapeHtml(item.dosage_form)}・${escapeHtml(item.recommended_timing || '隨餐/飯後')}</span>
            </div>
          </div>

          <div class="pros-cons-box">
            <div class="pro-line"><strong>優點：</strong>${escapeHtml(item.pros)}</div>
            <div class="con-line"><strong>注意：</strong>${escapeHtml(item.cons)}</div>
          </div>
        </div>
      </div>

      <div class="supp-actions-row">
        <button
          type="button"
          class="supp-mobile-expand-btn"
          onclick="toggleMobileSuppCard(${item.id}, event)"
        >
          <span class="supp-mobile-expand-label">${isExpanded ? '收起' : '詳情'}</span>
          <svg class="supp-expand-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <button
          type="button"
          class="btn btn-sm ${inWishlist ? 'btn-primary' : 'btn-outline'}"
          onclick="toggleUserListItem(${item.id}, 'wishlist')"
        >
          ${inWishlist ? '已在分析 ✓' : '加入分析'}
        </button>
        <button
          type="button"
          class="btn btn-sm ${inPurchased ? 'btn-teal' : 'btn-outline'}"
          onclick="toggleUserListItem(${item.id}, 'purchased')"
          title="加入已購買服用日曆櫃"
        >
          ${inPurchased ? '已在日曆 ✓' : '加入日曆'}
        </button>
      </div>
    </div>
  `;
}

// ========================================================
// 4. 【功能二：管理 A - 有興趣清單與嚴格去冗分析】
// ========================================================
async function toggleUserListItem(supplementId, status) {
  const list = status === 'wishlist' ? state.wishlist : state.purchased;
  const exists = list.some(x => Number(x.id) === Number(supplementId));

  if (exists) {
    await removeFromUserList(supplementId, status);
  } else {
    await addToUserList(supplementId, status, false);
  }
}
window.toggleUserListItem = toggleUserListItem;

async function addToUserList(supplementId, status, silent = false) {
  try {
    const userName = state.currentUser?.displayName || '消費者';
    const lineUserId = getActiveLineUserId();
    const res = await fetch('/api/user-supplements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ supplementId, status, userName, lineUserId })
    });
    const json = await res.json();
    if (json.success && json.data) {
      state.wishlist = json.data.wishlist || [];
      state.purchased = json.data.purchased || [];
      state.wishlistAnalysis = json.data.wishlistAnalysis || null;
      state.isDemoCleared = false;
      saveLoggedInUserStateToLocal();
      updateNavBadges();
      renderCatalog();
      if (state.finderResult) renderFinderResult(state.finderResult);
      renderWishlistView();
      renderCalendarView();

      if (!silent) {
        const label = status === 'wishlist' ? '「有興趣清單」（已自動更新重疊去冗分析）' : '「已購買與服用日曆」';
        showToast(`已將商品加入${label}`);
      }
    }
  } catch (err) {
    console.error(err);
  }
}
window.addToUserList = addToUserList;

async function removeFromUserList(supplementId, status) {
  try {
    const sourceList = status === 'purchased' ? (state.purchased || []) : (state.wishlist || []);
    const targetItem = sourceList.find(x => Number(x.id) === Number(supplementId));
    const itemLabel = targetItem ? `${targetItem.brand}｜${targetItem.name}` : '該項保健品';

    const uid = getActiveLineUserId();
    const qs = new URLSearchParams({ status });
    if (uid) qs.set('lineUserId', uid);
    const res = await fetch(`/api/user-supplements/${supplementId}?${qs.toString()}`, {
      method: 'DELETE',
      cache: 'no-store'
    });
    const json = await res.json();
    if (json.success && json.data) {
      state.wishlist = json.data.wishlist || [];
      state.purchased = json.data.purchased || [];
      state.wishlistAnalysis = json.data.wishlistAnalysis || null;
      saveLoggedInUserStateToLocal();
      updateNavBadges();
      renderCatalog();
      if (state.finderResult) renderFinderResult(state.finderResult);
      renderWishlistView();
      renderCalendarView();

      showToast(`已移除「${itemLabel}」`, {
        actionLabel: '復原',
        duration: 6000,
        onAction: async () => {
          await addToUserList(supplementId, status, true);
          showToast(`已復原「${itemLabel}」`);
        }
      });
    }
  } catch (err) {
    console.error(err);
  }
}
window.removeFromUserList = removeFromUserList;

async function moveWishlistToPurchased(supplementId) {
  try {
    const userName = state.currentUser?.displayName || '消費者';
    const lineUserId = getActiveLineUserId();
    const res = await fetch('/api/user-supplements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        supplementId,
        status: 'purchased',
        moveFromWishlist: true,
        userName,
        lineUserId
      })
    });
    const json = await res.json();
    if (json.success && json.data) {
      state.wishlist = json.data.wishlist || [];
      state.purchased = json.data.purchased || [];
      state.wishlistAnalysis = json.data.wishlistAnalysis || null;
      saveLoggedInUserStateToLocal();
      updateNavBadges();
      renderAuthUI();
      renderCatalog();
      renderWishlistView();
      renderCalendarView();
      renderLineReminderCard();
      showToast('已轉入「已購買與服用日曆」！現在可在日曆上打卡服用狀態。');
    }
  } catch (err) {
    console.error(err);
  }
}
window.moveWishlistToPurchased = moveWishlistToPurchased;

async function refreshWishlistAnalysis() {
  try {
    const uid = getActiveLineUserId();
    const qs = new URLSearchParams();
    if (uid) qs.set('lineUserId', uid);
    qs.set('_t', String(Date.now()));
    const res = await fetch(`/api/wishlist/analyze?${qs.toString()}`, { cache: 'no-store' });
    const json = await res.json();
    if (json.success && json.data) {
      state.wishlistAnalysis = json.data;
      renderWishlistView();
      showToast('已完成跨商品成分重疊與去冗省錢精算');
    }
  } catch (err) {
    console.error(err);
  }
}
window.refreshWishlistAnalysis = refreshWishlistAnalysis;

function renderWishlistView() {
  const kpiGrid = document.getElementById('wishlist-kpi-grid');
  const itemsContainer = document.getElementById('wishlist-items-container');
  const analysisContainer = document.getElementById('wishlist-analysis-container');
  if (!kpiGrid || !itemsContainer || !analysisContainer) return;

  const analysis = state.wishlistAnalysis || {
    wishlistMonthlyCost: 0,
    purchasedMonthlyCost: 0,
    potentialMonthlySavings: 0,
    optimizedMonthlyCost: 0,
    redundancyAlerts: [],
    dosageChecks: [],
    timingWarnings: [],
    overallVerdict: '目前尚未加入考慮購買商品。請先至「尋找」挑選商品以進行重複檢查與開銷精算。'
  };

  // 1. 頂部精簡 KPI
  kpiGrid.innerHTML = `
    <div class="kpi-stat-card">
      <div class="kpi-label">全買原月費</div>
      <div class="kpi-number">NT$ ${analysis.wishlistMonthlyCost} <span style="font-size:0.85rem;font-weight:600;">/ 月</span></div>
      <div class="kpi-sub">共 ${state.wishlist.length} 款考慮商品</div>
    </div>
    <div class="kpi-stat-card savings-highlight">
      <div class="kpi-label" style="color:#be123c;">剔除重複可省</div>
      <div class="kpi-number" style="color:#e11d48;">立省 NT$ ${analysis.potentialMonthlySavings} <span style="font-size:0.85rem;font-weight:600;">/ 月</span></div>
      <div class="kpi-sub">發現 ${(analysis.redundancyAlerts || []).length} 處重疊</div>
    </div>
    <div class="kpi-stat-card optimized-highlight">
      <div class="kpi-label" style="color:#047857;">精簡後月費</div>
      <div class="kpi-number" style="color:#059669;">NT$ ${analysis.optimizedMonthlyCost} <span style="font-size:0.85rem;font-weight:600;">/ 月</span></div>
      <div class="kpi-sub">另服用中 $${analysis.purchasedMonthlyCost} / 月</div>
    </div>
  `;

  // 2. 左欄：考慮清單卡片（單一紅綠燈標籤＋精簡按鈕）
  const redundantIds = new Set((analysis.redundancyAlerts || []).map(a => Number(a.dropProductId)));
  if (state.wishlist.length === 0) {
    itemsContainer.innerHTML = `
      <div style="text-align:center; padding:2rem 1rem; color:var(--text-muted);">
        <p style="margin-bottom:0.85rem;">目前尚未加入考慮商品</p>
        <button type="button" class="btn btn-primary btn-sm" onclick="switchView('view-finder')">前往尋找保健品</button>
      </div>
    `;
  } else {
    itemsContainer.innerHTML = state.wishlist.map(item => {
      const isFlagged = redundantIds.has(Number(item.id));
      return `
        <div class="managed-item-card ${isFlagged ? 'redundant-warning' : ''}">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem;">
            <div>
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <span style="font-size:0.75rem; font-weight:700; color:var(--text-muted);">${item.category}</span>
                ${isFlagged
                  ? '<span class="supp-cat-badge" style="background:#ffe4e6;color:#be123c;">重複建議刪</span>'
                  : '<span class="supp-cat-badge" style="background:#dcfce7;color:#15803d;">推薦保留</span>'}
              </div>
              <h4 style="font-size:0.96rem; font-weight:800; color:#0f172a; margin-top:0.3rem;">${item.brand}｜${item.name}</h4>
            </div>
            <div style="text-align:right; white-space:nowrap;">
              <div style="font-size:0.95rem; font-weight:800; color:#0284c7;">NT$ ${item.monthly_cost} / 月</div>
              <div style="font-size:0.74rem; color:var(--text-muted);">日 $${Math.round(item.daily_cost)}</div>
            </div>
          </div>
          <div style="font-size:0.79rem; color:var(--text-muted); margin:0.4rem 0 0.55rem 0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
            ${item.active_summary}
          </div>
          <div style="display:flex; gap:0.45rem; justify-content:flex-end;">
            <button type="button" class="btn btn-sm btn-outline" onclick="moveWishlistToPurchased(${item.id})">
              已買轉日曆
            </button>
            <button type="button" class="btn btn-sm btn-danger-soft" onclick="removeFromUserList(${item.id}, 'wishlist')">
              剔除
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  // 3. 右欄：有重複警告時預設自動展開，省去多點一次
  const rawAlerts = analysis.redundancyAlerts || [];
  const dosageList = analysis.dosageChecks || [];
  const dosageWarnCount = dosageList.filter(d => d.status === 'exceed_ul' || d.status === 'duplicate_high').length;

  if (!state.analysisAccordions) {
    state.analysisAccordions = { alerts: rawAlerts.length > 0, dosage: rawAlerts.length === 0 && dosageWarnCount > 0, timing: false };
    state.analysisAutoOpenedCount = rawAlerts.length;
  } else if (state.analysisAutoOpenedCount !== rawAlerts.length && !state.analysisUserManuallyClosedAlerts) {
    state.analysisAccordions.alerts = rawAlerts.length > 0;
    state.analysisAutoOpenedCount = rawAlerts.length;
  }

  let visibleAlerts = rawAlerts;
  if (!state.isPro && rawAlerts.length > 1) {
    visibleAlerts = rawAlerts.slice(0, 1);
  }

  const alertsHtml = visibleAlerts.map(alert => `
    <div class="redundancy-alert-card">
      <div class="redundancy-header">
        <span class="redundancy-title">建議無需購買【${alert.dropProductName}】</span>
        <span class="save-badge">刪除可省 NT$ ${alert.savedMonthly} / 月</span>
      </div>
      <p style="font-size:0.85rem; color:#881337; margin-bottom:0.65rem;">
        ${alert.reason}
      </p>
      <button type="button" class="btn btn-sm btn-danger-soft" onclick="removeFromUserList(${alert.dropProductId}, 'wishlist')">
        一鍵剔除（月省 $${alert.savedMonthly}）
      </button>
    </div>
  `).join('') + (!state.isPro && rawAlerts.length > 1 ? `
    <div style="padding:0.65rem 0.85rem; background:var(--bg-subtle); border:1px dashed #cbd5e1; border-radius:8px; font-size:0.8rem; color:var(--text-muted); margin-top:0.4rem;">
      免費版顯示第 1 則警告，尚有 <strong>${rawAlerts.length - 1} 則</strong>跨商品重複警告可於 Pro 方案完整檢視。
    </div>
  ` : '');

  const dosageHtml = dosageList.map(d => {
    const widthPct = Math.min(100, Math.max(12, Math.round((d.totalAmount / (d.recommended * 1.5)) * 100)));
    let barClass = 'fill-optimal';
    let badgeBg = '#dcfce7';
    let badgeColor = '#15803d';

    if (d.status === 'exceed_ul') {
      barClass = 'fill-exceed';
      badgeBg = '#ffe4e6';
      badgeColor = '#be123c';
    } else if (d.status === 'duplicate_high') {
      barClass = 'fill-high';
      badgeBg = '#fef3c7';
      badgeColor = '#b45309';
    } else if (d.status === 'low') {
      barClass = 'fill-low';
      badgeBg = '#f1f5f9';
      badgeColor = '#475569';
    }

    return `
      <div class="dosage-row">
        <div class="dosage-row-top">
          <span>${d.name}：合計 <strong>${d.totalAmount} ${d.unit}</strong>（建議量 ${d.recommended}${d.unit} / 安全上限 ${d.ul}${d.unit}）</span>
          <span class="dosage-status-pill status-${d.status}" style="font-size:0.74rem; padding:2px 8px; border-radius:999px; font-weight:800; background:${badgeBg}; color:${badgeColor};">${d.statusLabel}</span>
        </div>
        <div class="dosage-bar-track">
          <div class="dosage-bar-fill ${barClass}" style="width:${widthPct}%;"></div>
        </div>
        <div style="font-size:0.75rem; color:var(--text-muted);">
          來源商品：${(d.sources || []).join(' ＋ ')}
        </div>
      </div>
    `;
  }).join('');

  const timingList = analysis.timingWarnings || [];
  const timingHtml = timingList.map(w => `
    <div style="display:flex; align-items:flex-start; gap:0.45rem; padding:0.65rem 0.85rem; background:#fffbeb; border:1px solid #fde68a; border-radius:8px; font-size:0.83rem; color:#92400e; margin-bottom:0.5rem;">
      <svg class="icon-svg-sm" style="flex-shrink:0; margin-top:2px;" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
      <span>${w}</span>
    </div>
  `).join('');

  // Pro 門檻引導或開通徽章
  const proGateBannerHtml = !state.isPro ? `
    <div class="pro-gate-card">
      <div class="pro-gate-header">
        <span class="pro-badge">PRO 專屬功能</span>
        <h4>解鎖「無上限重複成分檢查」與「每日安全劑量把關」</h4>
      </div>
      <p>免費版僅支援最多 2 款基礎成分比對。想要一次比對多款保健品、省下每年數千元重複購買的冤枉錢嗎？</p>
      <div class="mvp-gate-note">
        <svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
        <span><strong>政大創創專題研究說明</strong>：本專案目前為學術研究階段，<strong>免收費、免綁定 LINE 登入</strong>。${isUserEntitledToPro() ? '您已具備 Pro 資格，點擊即可一鍵恢復！' : '點擊下方填寫回饋問卷，按下即刻開啟完整功能並清空示範案例！'}</span>
      </div>
      ${isUserEntitledToPro() ? `
        <button type="button" class="btn btn-primary" onclick="restoreProStatus()">
          一鍵切換回 Pro 版（免重填立即恢復）
        </button>
      ` : `
        <button type="button" class="btn btn-primary" onclick="openSurveyAndUnlockPro('wishlist_pro_gate')">
          填寫問卷（立即開啟完整功能）
        </button>
      `}
    </div>
  ` : '';

  const buildProOverlay = (title, desc, lockSource) => `
    <div class="pro-lock-overlay-btn-box">
      <div style="font-size:0.92rem; font-weight:800; color:#111827; margin-bottom:0.25rem;">
        ${title}
      </div>
      <p style="font-size:0.79rem; color:var(--text-muted); max-width:340px; margin-bottom:0.5rem;">
        ${desc}${isUserEntitledToPro() ? '您已具備 Pro 資格，可一鍵直接恢復！' : '點擊填寫回饋問卷，按下即開啟完整功能並清空範例！'}
      </p>
      ${isUserEntitledToPro() ? `
        <button type="button" class="btn btn-primary btn-sm" onclick="restoreProStatus()">
          一鍵恢復 Pro 權限（免重填）
        </button>
      ` : `
        <button type="button" class="btn btn-primary btn-sm" onclick="openSurveyAndUnlockPro('${lockSource}')">
          填寫問卷（開啟完整功能）
        </button>
      `}
    </div>
  `;

  // 區塊 1：重複購買警訊（可收合摘要卡）
  const isAlertsOpen = !!state.analysisAccordions.alerts;
  const alertsAccordionHtml = rawAlerts.length === 0 ? `
    <div class="analysis-acc-card acc-tone-safe">
      <div class="analysis-acc-static">
        <div class="acc-title-wrap">
          <span class="acc-icon-box acc-icon-safe">
            <svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/></svg>
          </span>
          <div class="acc-text-group">
            <strong>你有 0 則警告</strong>
            <span>1. 跨商品重複購買檢查・目前清單無重複或衝突，配置精準</span>
          </div>
        </div>
        <span class="acc-badge acc-badge-safe">無重複</span>
      </div>
    </div>
  ` : `
    <div class="analysis-acc-card acc-tone-danger ${isAlertsOpen ? 'is-open' : ''}" id="acc-card-alerts">
      <button type="button" class="analysis-acc-header" id="acc-btn-alerts" aria-expanded="${isAlertsOpen ? 'true' : 'false'}" onclick="toggleAnalysisAccordion('alerts')">
        <div class="acc-title-wrap">
          <span class="acc-icon-box acc-icon-danger">
            <svg class="icon-svg-sm" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          </span>
          <div class="acc-text-group">
            <strong>你有 <span class="acc-count-highlight">${rawAlerts.length}</span> 則警告</strong>
            <span>1. 跨商品重複購買檢查・剔除可月省 NT$ ${analysis.potentialMonthlySavings}</span>
          </div>
        </div>
        <div class="acc-toggle-right">
          <span class="acc-toggle-label" id="acc-label-alerts">${isAlertsOpen ? '收起' : '展開查看'}</span>
          <svg class="icon-svg-sm acc-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
        </div>
      </button>
      <div class="analysis-acc-body">
        <div class="analysis-acc-body-inner">
          ${alertsHtml}
        </div>
      </div>
    </div>
  `;

  // 區塊 2：合併每日營養素總量檢查（可收合摘要卡）
  const isDosageOpen = !!state.analysisAccordions.dosage;
  let dosageSubtitle = '';
  if (!state.isPro) {
    dosageSubtitle = `Pro 專屬把關・共追蹤 ${dosageList.length} 項主要營養素安全上限`;
  } else if (dosageList.length === 0) {
    dosageSubtitle = '目前清單尚無可計算之成分資料';
  } else if (dosageWarnCount > 0) {
    dosageSubtitle = `共 ${dosageList.length} 項成分・其中 ${dosageWarnCount} 項偏高或超過安全上限`;
  } else {
    dosageSubtitle = `共 ${dosageList.length} 項成分・皆落在每日建議安全範圍內`;
  }

  const dosageInnerContent = state.isPro ? `
    <div class="dosage-table-wrap">
      ${dosageHtml || '<p style="font-size:0.84rem;color:var(--text-muted);margin:0;">尚無成分資料</p>'}
    </div>
  ` : `
    <div class="pro-lock-overlay-wrap">
      <div class="pro-blur-content">
        <div class="dosage-table-wrap">
          ${dosageHtml || '<p style="font-size:0.84rem;color:var(--text-muted);margin:0;">尚無成分資料</p>'}
        </div>
      </div>
      ${buildProOverlay('解鎖每日安全劑量把關', '對照每日建議量與安全上限，避免單一營養素吃過量。', 'dosage_lock')}
    </div>
  `;

  const dosageAccordionHtml = `
    <div class="analysis-acc-card ${state.isPro && dosageWarnCount > 0 ? 'acc-tone-warn' : 'acc-tone-neutral'} ${isDosageOpen ? 'is-open' : ''}" id="acc-card-dosage">
      <button type="button" class="analysis-acc-header" id="acc-btn-dosage" aria-expanded="${isDosageOpen ? 'true' : 'false'}" onclick="toggleAnalysisAccordion('dosage')">
        <div class="acc-title-wrap">
          <span class="acc-icon-box ${state.isPro && dosageWarnCount > 0 ? 'acc-icon-warn' : 'acc-icon-neutral'}">
            <svg class="icon-svg-sm" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          </span>
          <div class="acc-text-group">
            <strong>2. 合併每日營養素總量檢查${!state.isPro ? ' <span class="acc-pro-mini">PRO</span>' : ''}</strong>
            <span>${dosageSubtitle}</span>
          </div>
        </div>
        <div class="acc-toggle-right">
          <span class="acc-toggle-label" id="acc-label-dosage">${isDosageOpen ? '收起' : '展開查看'}</span>
          <svg class="icon-svg-sm acc-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
        </div>
      </button>
      <div class="analysis-acc-body">
        <div class="analysis-acc-body-inner">
          ${dosageInnerContent}
        </div>
      </div>
    </div>
  `;

  // 區塊 3：服用時段與互相影響提醒（可收合摘要卡）
  const isTimingOpen = !!state.analysisAccordions.timing;
  let timingSubtitle = '';
  if (timingList.length === 0) {
    timingSubtitle = '目前清單無特殊吸收互斥，依包裝建議服用即可';
  } else if (!state.isPro) {
    timingSubtitle = `Pro 專屬提醒・偵測到 ${timingList.length} 則服用時段建議`;
  } else {
    timingSubtitle = `你有 ${timingList.length} 則服用時段與吸收搭配提醒`;
  }

  const timingInnerContent = timingList.length === 0 ? `
    <p style="font-size:0.84rem;color:var(--text-muted);margin:0;">目前清單內商品無明顯吸收互斥，按照各產品建議時段服用即可。</p>
  ` : (state.isPro ? timingHtml : `
    <div class="pro-lock-overlay-wrap">
      <div class="pro-blur-content">
        ${timingHtml}
      </div>
      ${buildProOverlay('解鎖服用時段與互斥提醒', '避開鈣鐵同時吃互相影響吸收，發揮營養素最佳效益。', 'dosage_lock')}
    </div>
  `);

  const timingAccordionHtml = `
    <div class="analysis-acc-card ${timingList.length > 0 ? 'acc-tone-warn' : 'acc-tone-neutral'} ${isTimingOpen ? 'is-open' : ''}" id="acc-card-timing">
      <button type="button" class="analysis-acc-header" id="acc-btn-timing" aria-expanded="${isTimingOpen ? 'true' : 'false'}" onclick="toggleAnalysisAccordion('timing')">
        <div class="acc-title-wrap">
          <span class="acc-icon-box ${timingList.length > 0 ? 'acc-icon-warn' : 'acc-icon-neutral'}">
            <svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          </span>
          <div class="acc-text-group">
            <strong>3. 服用時段與互相影響提醒${!state.isPro && timingList.length > 0 ? ' <span class="acc-pro-mini">PRO</span>' : ''}</strong>
            <span>${timingSubtitle}</span>
          </div>
        </div>
        <div class="acc-toggle-right">
          <span class="acc-toggle-label" id="acc-label-timing">${isTimingOpen ? '收起' : '展開查看'}</span>
          <svg class="icon-svg-sm acc-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
        </div>
      </button>
      <div class="analysis-acc-body">
        <div class="analysis-acc-body-inner">
          ${timingInnerContent}
        </div>
      </div>
    </div>
  `;

  analysisContainer.innerHTML = `
    ${proGateBannerHtml}

    <div class="analysis-accordions-stack">
      ${alertsAccordionHtml}
      ${dosageAccordionHtml}
      ${timingAccordionHtml}
    </div>
  `;
}

function toggleAnalysisAccordion(key) {
  if (!state.analysisAccordions) {
    state.analysisAccordions = { alerts: false, dosage: false, timing: false };
  }
  const nextOpen = !state.analysisAccordions[key];
  state.analysisAccordions[key] = nextOpen;
  if (key === 'alerts' && !nextOpen) {
    state.analysisUserManuallyClosedAlerts = true;
  }

  const card = document.getElementById(`acc-card-${key}`);
  const btn = document.getElementById(`acc-btn-${key}`);
  const label = document.getElementById(`acc-label-${key}`);
  if (card) card.classList.toggle('is-open', nextOpen);
  if (btn) btn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
  if (label) label.textContent = nextOpen ? '收起' : '展開查看';
}
window.toggleAnalysisAccordion = toggleAnalysisAccordion;

// ========================================================
// 5. 【功能三：管理 B - 已購買清單與月經日曆式服用追蹤】
// ========================================================
function renderCalendarView() {
  renderCalendarKpis();
  renderLineReminderCard();
  renderWeeklySummary();
  renderCalendarGrid();
  renderDailyTrackerPanel();
  renderPurchasedCabinet();
}

function buildHalfHourTimeOptions(startHour, endHour, selectedVal) {
  const opts = [];
  for (let h = startHour; h <= endHour; h++) {
    for (const m of [0, 30]) {
      if (h === endHour && m === 30) continue;
      const val = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
      opts.push(`<option value="${val}" ${selectedVal === val ? 'selected' : ''}>${val}</option>`);
    }
  }
  return opts.join('');
}

function toggleLineReminderCard() {
  state.reminderCardOpen = !state.reminderCardOpen;
  const card = document.getElementById('line-reminder-card');
  const btn = document.getElementById('btn-toggle-line-reminder');
  const label = document.getElementById('reminder-toggle-label');
  if (card) card.classList.toggle('is-open', state.reminderCardOpen);
  if (btn) btn.setAttribute('aria-expanded', state.reminderCardOpen ? 'true' : 'false');
  if (label) label.textContent = state.reminderCardOpen ? '收起' : '設定提醒';
}
window.toggleLineReminderCard = toggleLineReminderCard;

function renderLineReminderCard() {
  const card = document.getElementById('line-reminder-card');
  const pill = document.getElementById('reminder-status-pill');
  const sub = document.getElementById('reminder-summary-sub');
  const iconBox = document.getElementById('reminder-icon-box');
  const body = document.getElementById('line-reminder-body');
  if (!card || !body) return;

  const rs = state.reminderSettings || {};
  const botId = rs.botBasicId || '@044ihumq';
  const addFriendUrl = `https://line.me/R/ti/p/${encodeURIComponent(botId)}`;
  const isLoggedIn = !!(state.currentUser && state.currentUser.userId);
  const activeSlots = [
    rs.morning_time ? `早 ${rs.morning_time}` : '',
    rs.noon_time ? `午 ${rs.noon_time}` : '',
    rs.evening_time ? `晚 ${rs.evening_time}` : '',
    rs.bedtime_time ? `睡前 ${rs.bedtime_time}` : ''
  ].filter(Boolean);

  card.classList.toggle('is-open', !!state.reminderCardOpen);
  card.classList.toggle('acc-tone-safe', isLoggedIn && !!rs.enabled);
  card.classList.toggle('acc-tone-neutral', !(isLoggedIn && !!rs.enabled));

  if (iconBox) {
    iconBox.classList.toggle('acc-icon-safe', isLoggedIn && !!rs.enabled);
  }
  const calMiniStatus = document.getElementById('cal-reminder-mini-status');
  if (calMiniStatus) {
    calMiniStatus.textContent = (isLoggedIn && rs.enabled && activeSlots.length > 0)
      ? `已開啟（${activeSlots.join(' / ')}）`
      : '未開啟';
  }
  if (pill) {
    if (isLoggedIn && rs.enabled) {
      pill.textContent = '已開啟';
      pill.classList.add('is-active');
    } else {
      pill.textContent = '未開啟';
      pill.classList.remove('is-active');
    }
  }
  if (sub) {
    const activeMember = getActiveProfileMember();
    const targetPrefix = activeMember && !activeMember.isMe ? `【正在為「${activeMember.displayName}」設定】` : '';
    if (isLoggedIn && rs.enabled && activeSlots.length > 0) {
      sub.textContent = `${targetPrefix}每日 LINE 推播時段：${activeSlots.join(' / ')}`;
    } else {
      sub.textContent = `${targetPrefix}設定早、午、晚、睡前時段，透過 LINE 官方帳號定時提醒吃保健品`;
    }
  }

  if (!isLoggedIn) {
    body.innerHTML = `
      <div class="reminder-login-gate">
        <p>請先登入您的 LINE 帳號並加入官方帳號 <strong>${botId}</strong> 為好友，即可開啟每日定時服用提醒，並直接從 LINE 訊息一鍵回日曆打卡。</p>
        <button type="button" class="btn-line-auth" style="height:36px; padding:0 1rem; font-size:0.84rem;" onclick="startLineLogin()">
          <svg class="line-svg" viewBox="0 0 24 24" fill="currentColor"><path d="M19.365 9.863c.349.008.7.037 1.05.088C19.742 5.068 15.655 1.5 10.75 1.5 5.365 1.5 1 5.253 1 9.883c0 4.148 3.518 7.608 8.274 8.261.322.07.76.216.87.496.1.253.065.65.032.906l-.14 1.144c-.043.344-.2 1.346 1.18.734 1.38-.612 7.457-4.39 10.177-7.518.238-.273.456-.554.654-.84a8.92 8.92 0 0 0-2.682-3.203z"/></svg>
          <span>LINE 登入以開啟提醒</span>
        </button>
      </div>
    `;
    return;
  }

  const activeMember = getActiveProfileMember();
  const unboundNoticeHtml = (activeMember && !activeMember.isMe && !activeMember.isBoundLine)
    ? `<div class="family-managing-banner" style="margin-bottom:0.65rem;">
         <span>⚠️ 「${escapeHtml(activeMember.displayName)}」尚未點擊 LINE 邀請連結綁定帳號；您現在先設好時段，等對方點擊 LINE 加入後系統會自動開始準點推播至對方手機！</span>
       </div>`
    : '';

  body.innerHTML = `
    ${unboundNoticeHtml}
    <div class="reminder-friend-banner">
      <div>
        <strong>步驟 1：確認已加入官方帳號好友（${botId}）</strong>
        <span>需先加入 PurePick 官方帳號為好友，LINE 才能準時把提醒送到您的手機。</span>
      </div>
      <a href="${addFriendUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline reminder-friend-btn">
        加入好友
      </a>
    </div>

    <label class="reminder-master-toggle">
      <input type="checkbox" id="rem-enabled-chk" ${rs.enabled ? 'checked' : ''} />
      <div>
        <strong>步驟 2：啟用每日 LINE 定時提醒（支援餐前／餐後分類提示）</strong>
        <span>到點推播時會依保健品特性區分「餐前／空腹」與「餐後／隨餐」；若今日已全數打卡或生病暫停則自動跳過。</span>
      </div>
    </label>

    <div class="reminder-slots-grid">
      <div class="reminder-slot-item">
        <label class="slot-chk-label">
          <input type="checkbox" id="rem-chk-morning" ${rs.morning_time ? 'checked' : ''} />
          <span>早餐前／後</span>
        </label>
        <input type="time" id="rem-time-morning" class="form-input form-select-sm" value="${rs.morning_time || '07:00'}" />
      </div>

      <div class="reminder-slot-item">
        <label class="slot-chk-label">
          <input type="checkbox" id="rem-chk-noon" ${rs.noon_time ? 'checked' : ''} />
          <span>午餐前／後</span>
        </label>
        <input type="time" id="rem-time-noon" class="form-input form-select-sm" value="${rs.noon_time || '11:50'}" />
      </div>

      <div class="reminder-slot-item">
        <label class="slot-chk-label">
          <input type="checkbox" id="rem-chk-evening" ${rs.evening_time ? 'checked' : ''} />
          <span>晚餐前／後</span>
        </label>
        <input type="time" id="rem-time-evening" class="form-input form-select-sm" value="${rs.evening_time || '17:50'}" />
      </div>

      <div class="reminder-slot-item">
        <label class="slot-chk-label">
          <input type="checkbox" id="rem-chk-bedtime" ${rs.bedtime_time ? 'checked' : ''} />
          <span>睡前</span>
        </label>
        <input type="time" id="rem-time-bedtime" class="form-input form-select-sm" value="${rs.bedtime_time || '22:00'}" />
      </div>
    </div>

    <div class="reminder-actions-row">
      <button type="button" class="btn btn-primary btn-sm" id="btn-save-reminder" onclick="saveLineReminderSettings()">
        儲存提醒設定
      </button>
      <button type="button" class="btn btn-outline btn-sm" id="btn-test-reminder" onclick="sendTestLineReminder()">
        發送測試提醒到我的 LINE
      </button>
    </div>
  `;
}

async function saveLineReminderSettings() {
  const uid = getActiveLineUserId();
  if (!uid) {
    showToast('請先以 LINE 帳號登入');
    return;
  }

  const enabled = !!document.getElementById('rem-enabled-chk')?.checked;
  const morning_time = document.getElementById('rem-chk-morning')?.checked
    ? (document.getElementById('rem-time-morning')?.value || '07:00') : '';
  const noon_time = document.getElementById('rem-chk-noon')?.checked
    ? (document.getElementById('rem-time-noon')?.value || '11:50') : '';
  const evening_time = document.getElementById('rem-chk-evening')?.checked
    ? (document.getElementById('rem-time-evening')?.value || '17:50') : '';
  const bedtime_time = document.getElementById('rem-chk-bedtime')?.checked
    ? (document.getElementById('rem-time-bedtime')?.value || '22:00') : '';

  if (enabled && !morning_time && !noon_time && !evening_time && !bedtime_time) {
    showToast('請至少勾選一個提醒時段（早、午、晚或睡前）');
    return;
  }

  const btn = document.getElementById('btn-save-reminder');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '儲存中...';
  }

  try {
    const res = await fetch('/api/reminders/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lineUserId: uid,
        displayName: state.currentUser?.displayName || '消費者',
        enabled,
        morning_time,
        noon_time,
        evening_time,
        bedtime_time
      })
    });
    const json = await res.json();
    if (json.success && json.data) {
      state.reminderSettings = { ...state.reminderSettings, ...json.data };
      saveLoggedInUserStateToLocal();
      renderLineReminderCard();
      showToast(json.message || '已儲存提醒設定！');
    } else {
      showToast(json.message || '儲存失敗，請稍後再試');
    }
  } catch (err) {
    console.error(err);
    showToast('連線失敗，請檢查網路狀態');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '儲存提醒設定';
    }
  }
}
window.saveLineReminderSettings = saveLineReminderSettings;

async function sendTestLineReminder() {
  const uid = getActiveLineUserId();
  if (!uid) {
    showToast('請先以 LINE 帳號登入');
    return;
  }

  const btn = document.getElementById('btn-test-reminder');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '發送測試中...';
  }

  try {
    const res = await fetch('/api/reminders/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lineUserId: uid,
        displayName: state.currentUser?.displayName || ''
      })
    });
    const json = await res.json();
    if (json.success) {
      showToast(json.message || '測試提醒已發送！請檢查您的 LINE。');
    } else {
      showToast(json.message || '發送失敗，請確認已加好友與 Render Token 設定');
    }
  } catch (err) {
    console.error(err);
    showToast('連線失敗，請稍後再試');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '發送測試提醒到我的 LINE';
    }
  }
}
window.sendTestLineReminder = sendTestLineReminder;

function toggleWeeklySummaryCard() {
  state.weeklySummaryExpanded = !state.weeklySummaryExpanded;
  const body = document.getElementById('weekly-summary-body');
  const toggleBtn = document.getElementById('weekly-compact-toggle');
  const ctaEl = document.getElementById('weekly-compact-cta');
  if (body) body.style.display = state.weeklySummaryExpanded ? 'block' : 'none';
  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', state.weeklySummaryExpanded ? 'true' : 'false');
  if (ctaEl) ctaEl.innerHTML = state.weeklySummaryExpanded ? '收起 &#9652;' : '展開建議 &#9662;';
}
window.toggleWeeklySummaryCard = toggleWeeklySummaryCard;

function renderWeeklySummary() {
  const container = document.getElementById('weekly-summary-body');
  const headlineEl = document.getElementById('weekly-compact-headline');
  const ctaEl = document.getElementById('weekly-compact-cta');
  const toggleBtn = document.getElementById('weekly-compact-toggle');
  if (!container) return;

  container.style.display = state.weeklySummaryExpanded ? 'block' : 'none';
  if (toggleBtn) toggleBtn.setAttribute('aria-expanded', state.weeklySummaryExpanded ? 'true' : 'false');
  if (ctaEl) ctaEl.innerHTML = state.weeklySummaryExpanded ? '收起 &#9652;' : '展開建議 &#9662;';

  if (!state.isPro) {
    if (headlineEl) {
      headlineEl.textContent = '每週體感複盤與配方升級建議（點此解鎖）';
    }
    container.innerHTML = `
      <div style="padding:1.25rem; text-align:center; background:linear-gradient(135deg,#E8F8F5 0%,#EBF5FB 100%); border:1px solid #B7EFE4; border-radius:12px;">
        <div style="display:inline-flex; align-items:center; gap:0.4rem; color:#0E6251; font-weight:800; font-size:0.95rem; margin-bottom:0.35rem;">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <span>每週身體健康總結與 1-to-1 配方升級建議（Pro 專屬）</span>
        </div>
        <p style="font-size:0.83rem; color:var(--text-muted); max-width:540px; margin:0 auto 0.75rem auto; line-height:1.45;">
          系統會根據您過去 7 天的身體狀態日誌（如眼乾、疲勞、排便脹氣頻率），自動進行體感痛點複盤，並推薦同品類性價比更高的進化商品！
        </p>
        ${isUserEntitledToPro() ? `
          <button type="button" class="btn btn-primary btn-sm" onclick="restoreProStatus()">
            一鍵切換回 Pro 版（免重填立即恢復）
          </button>
        ` : `
          <button type="button" class="btn btn-primary btn-sm" onclick="openSurveyAndUnlockPro('weekly_summary_lock')">
            填寫問卷（立即開啟完整功能）
          </button>
        `}
      </div>
    `;
    return;
  }

  // 計算過去 7 天的日期陣列
  const today = new Date();
  const past7Days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(today.getDate() - i);
    past7Days.push(formatDateStr(d));
  }

  const purchasedIds = new Set(state.purchased.map(p => Number(p.id)));
  const totalPurchased = purchasedIds.size;

  let eyeDryCount = 0;
  let poorSleepCount = 0;
  let fatigueCount = 0;
  let digestionBadCount = 0;
  let sickCount = 0;
  let goodCount = 0;
  let takenTotal = 0;
  let weeklyFullDays = 0;
  let weeklyPartialDays = 0;

  past7Days.forEach(dateStr => {
    const log = state.calendarLogs[dateStr] || {};
    if (log.eyeStatus === '眼睛乾酸' || log.sleepEyeStatus === '眼睛乾酸') eyeDryCount++;
    if (log.sleepEyeStatus === '淺眠難睡') poorSleepCount++;
    if (log.energyLevel === '疲倦想睡') fatigueCount++;
    if (log.digestionStatus === '排便不順' || log.digestionStatus === '稍微脹氣') digestionBadCount++;
    if (log.isSickMode) sickCount++;
    if (log.energyLevel === '精神飽滿' || log.sleepEyeStatus === '睡眠深沉' || log.eyeStatus === '眼睛舒適' || log.sleepEyeStatus === '晶亮舒適') goodCount++;
    if (!log.isSickMode && Array.isArray(log.takenIds)) {
      const validTakenCount = new Set(log.takenIds.map(Number).filter(id => purchasedIds.has(id))).size;
      takenTotal += validTakenCount;
      if (totalPurchased > 0 && validTakenCount >= totalPurchased) {
        weeklyFullDays++;
      } else if (validTakenCount > 0) {
        weeklyPartialDays++;
      }
    }
  });

  const weeklyCompliancePillText = weeklyPartialDays > 0
    ? `近 7 日完整服用：${weeklyFullDays} 天（另 ${weeklyPartialDays} 天部分服用）`
    : `近 7 日完整服用：${weeklyFullDays} 天`;

  // 診斷是否有顯著痛點
  let diagnosisType = 'balanced';
  let compactHeadline = `完整服用 ${weeklyFullDays} 天・身心狀態平穩`;
  if (sickCount >= 2) {
    diagnosisType = 'sick';
    compactHeadline = `生病休養暫停 ${sickCount} 天・康復後正常續吃即可`;
  } else if (eyeDryCount >= 2) {
    diagnosisType = 'eye';
    compactHeadline = `完整服用 ${weeklyFullDays} 天・眼睛乾酸 ${eyeDryCount} 次（有升級建議）`;
  } else if (poorSleepCount >= 2) {
    diagnosisType = 'sleep';
    compactHeadline = `完整服用 ${weeklyFullDays} 天・淺眠難睡 ${poorSleepCount} 次（有升級建議）`;
  } else if (fatigueCount >= 2) {
    diagnosisType = 'fatigue';
    compactHeadline = `完整服用 ${weeklyFullDays} 天・疲倦 ${fatigueCount} 次（有升級建議）`;
  } else if (digestionBadCount >= 2) {
    diagnosisType = 'digestion';
    compactHeadline = `完整服用 ${weeklyFullDays} 天・排便脹氣 ${digestionBadCount} 次（有升級建議）`;
  }

  if (headlineEl) {
    headlineEl.textContent = compactHeadline;
  }

  const hasEye = state.purchased.some(p => p.category === '葉黃素' || p.name.includes('葉黃素'));
  let contentHtml = '';

  if (diagnosisType === 'eye') {
    contentHtml = `
      <div class="weekly-trend-row">
        <span class="weekly-trend-pill alert">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>
          眼睛乾酸高頻：過去 7 天累計 ${eyeDryCount} 日乾酸
        </span>
        <span class="weekly-trend-pill">${weeklyCompliancePillText}</span>
      </div>

      <div class="weekly-upgrade-box">
        <div class="weekly-upgrade-title">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          <span>本週配方進化建議：同品類 1-to-1 替換升級（改善眼睛乾酸）</span>
        </div>
        <p class="weekly-upgrade-desc">
          診斷分析：您本週眼睛乾酸頻繁。${hasEye ? '您目前服用的葉黃素多為基礎單方或低劑量，缺乏舒緩酸澀的輔助營養素。' : '您目前的保健品清單中尚未包含專門的護眼品項。'}
          比起盲目多買一瓶，我們建議您在下月補貨時替換升級為：<strong>悠活原力 金盞花萃取葉黃素 + 蝦紅素（好吸收游離型葉黃素 20毫克 + 蝦紅素）</strong>。
        </p>
        <div class="weekly-upgrade-footer">
          <span class="weekly-price-impact">每日花費僅微調 +NT$ 6 元｜有效吸收率提升 80%</span>
          <button type="button" class="btn btn-primary btn-sm" onclick="applyWeeklyUpgrade('葉黃素', '葉黃素')">
            將此升級方案加入心願清單去冗試算
          </button>
        </div>
      </div>
    `;
  } else if (diagnosisType === 'sleep') {
    contentHtml = `
      <div class="weekly-trend-row">
        <span class="weekly-trend-pill alert">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          睡眠淺眠高頻：過去 7 天累計 ${poorSleepCount} 日淺眠難睡
        </span>
        <span class="weekly-trend-pill">${weeklyCompliancePillText}</span>
      </div>

      <div class="weekly-upgrade-box">
        <div class="weekly-upgrade-title">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          <span>本週配方進化建議：睡前海藻鈣＋鎂放鬆配方評估</span>
        </div>
        <p class="weekly-upgrade-desc">
          診斷分析：您本週多次記錄淺眠難睡。建議檢視晚間是否有攝取幫助神經肌肉放鬆的足量鎂與鈣質（並將提神 B 群移至早午餐後服用，避免影響入睡）。
        </p>
        <div class="weekly-upgrade-footer">
          <span class="weekly-price-impact">睡前好吸收海藻鈣＋海洋鎂｜幫助放鬆入睡</span>
          <button type="button" class="btn btn-primary btn-sm" onclick="applyWeeklyUpgrade('鈣鎂D', '鈣')">
            將此升級方案加入心願清單去冗試算
          </button>
        </div>
      </div>
    `;
  } else if (diagnosisType === 'fatigue') {
    contentHtml = `
      <div class="weekly-trend-row">
        <span class="weekly-trend-pill alert">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
          體力疲倦高頻：過去 7 天累計 ${fatigueCount} 日疲憊
        </span>
        <span class="weekly-trend-pill">${weeklyCompliancePillText}</span>
      </div>

      <div class="weekly-upgrade-box">
        <div class="weekly-upgrade-title">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          <span>本週配方進化建議：長效緩釋 B 群替換（終結下午斷電）</span>
        </div>
        <p class="weekly-upgrade-desc">
          診斷分析：傳統水溶性 B 群在 2~3 小時即隨尿液排出。建議下月補貨將手邊普通 B 群替換升級為：<strong>大研生醫 B群緩釋雙層錠（含五味子與牛磺酸）或 克補 B群＋鋅/鐵強化款</strong>，長效 8 小時穩定釋放，避免單次過量浪費。
        </p>
        <div class="weekly-upgrade-footer">
          <span class="weekly-price-impact">月省重複維生素支出｜長效提神不中斷</span>
          <button type="button" class="btn btn-primary btn-sm" onclick="applyWeeklyUpgrade('精神體力', 'B群')">
            將此升級方案加入心願清單去冗試算
          </button>
        </div>
      </div>
    `;
  } else if (diagnosisType === 'digestion') {
    contentHtml = `
      <div class="weekly-trend-row">
        <span class="weekly-trend-pill alert">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/></svg>
          消化排便異常：過去 7 天累計 ${digestionBadCount} 日脹氣或不順
        </span>
        <span class="weekly-trend-pill">${weeklyCompliancePillText}</span>
      </div>

      <div class="weekly-upgrade-box">
        <div class="weekly-upgrade-title">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          <span>本週配方進化建議：專利包埋 300 億益生菌替換</span>
        </div>
        <p class="weekly-upgrade-desc">
          標示比對參考：低菌數或無包埋的益生菌易在胃酸環境失活。可比較具耐酸耐膽鹽包埋技術之品項，如 <strong>營養師輕食 300億機能益生菌 或 娘家 NTU 101 專利益生菌</strong>，作為日常維持消化道機能之營養補給參考。
        </p>
        <div class="weekly-upgrade-footer">
          <span class="weekly-price-impact">足量 300 億活菌保障｜告別無感安慰劑</span>
          <button type="button" class="btn btn-primary btn-sm" onclick="applyWeeklyUpgrade('消化排便', '益生菌')">
            將此升級方案加入心願清單去冗試算
          </button>
        </div>
      </div>
    `;
  } else if (diagnosisType === 'sick') {
    contentHtml = `
      <div class="weekly-trend-row">
        <span class="weekly-trend-pill alert">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
          生病休養暫停：過去 7 天累計 ${sickCount} 日
        </span>
      </div>
      <div class="weekly-upgrade-box">
        <div class="weekly-upgrade-title">
          <span>本週體況總結：感冒康復期防護與補服指引</span>
        </div>
        <p class="weekly-upgrade-desc">
          生病休養期間暫停口服保健品符合醫學規範。康復後請遵照「切勿隔日雙倍補吃」原則，已購商品效期與回購提醒已為您自動順延 ${sickCount} 天！
        </p>
      </div>
    `;
  } else {
    contentHtml = `
      <div class="weekly-trend-row">
        <span class="weekly-trend-pill positive">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
          本週身心狀態維持優良
        </span>
        <span class="weekly-trend-pill">${weeklyCompliancePillText}</span>
      </div>
      <div style="font-size:0.84rem; color:var(--text-muted); line-height:1.5;">
        診斷總結：過去 7 日您記錄的良好體感達標，無顯著疲倦或酸澀異常。您目前服用的保健品組合性價比均衡、無多餘成分超標，請繼續維持目前的服藥節奏！
      </div>
    `;
  }

  container.innerHTML = contentHtml;
}
window.renderWeeklySummary = renderWeeklySummary;

function applyWeeklyUpgrade(categoryKeyword, productKeyword) {
  // 找出比對庫中的對應優良升級品項
  const matched = state.supplements.find(s => 
    s.name.includes(productKeyword) || 
    s.category.includes(categoryKeyword) ||
    s.category.includes(productKeyword)
  ) || state.supplements[0];

  if (matched) {
    addToUserList(matched.id, 'wishlist');
    switchView('view-wishlist');
    showToast(`已將升級方案「${matched.brand}｜${matched.name}」加入心願清單去冗試算！`);
  } else {
    switchView('view-finder');
  }
}
window.applyWeeklyUpgrade = applyWeeklyUpgrade;

function renderCalendarKpis() {
  const kpiRow = document.getElementById('calendar-kpi-row');
  if (!kpiRow) return;

  const monthlyCost = state.purchased.reduce((acc, x) => acc + Number(x.monthly_cost || 0), 0);
  const purchasedIds = new Set(state.purchased.map(p => Number(p.id)));
  const pCount = purchasedIds.size;

  // 計算當月規律達標天數（僅計算「目前在清單中的保健品」且「當日全數皆已服用」的天數，排除已移除商品殘留與未來日期）
  const ymPrefix = `${state.calendarYear}-${String(state.calendarMonth).padStart(2, '0')}`;
  const today = new Date();
  const todayStr = formatDateStr(today);
  const isCurrentMonth = state.calendarYear === today.getFullYear() && state.calendarMonth === today.getMonth() + 1;
  const monthLogs = Object.values(state.calendarLogs).filter(l => {
    if (!l || !l.dateStr || !l.dateStr.startsWith(ymPrefix)) return false;
    if (isCurrentMonth && l.dateStr > todayStr) return false;
    return true;
  });

  let fullCompletedDays = 0;
  let partialDays = 0;
  for (const log of monthLogs) {
    if (log.isSickMode) continue;
    const validTakenCount = new Set(
      (log.takenIds || []).map(Number).filter(id => purchasedIds.has(id))
    ).size;
    if (pCount > 0 && validTakenCount >= pCount) {
      fullCompletedDays++;
    } else if (validTakenCount > 0) {
      partialDays++;
    }
  }

  const daysInMonth = new Date(state.calendarYear, state.calendarMonth, 0).getDate();
  const elapsedDays = isCurrentMonth ? Math.max(1, today.getDate()) : daysInMonth;
  const complianceRate = pCount > 0
    ? Math.min(100, Math.round((fullCompletedDays / elapsedDays) * 100))
    : 0;
  const complianceSubText = partialDays > 0
    ? `本月規律達標 ${fullCompletedDays} 天（另 ${partialDays} 天部分服用）`
    : `本月規律達標 ${fullCompletedDays} 天`;

  kpiRow.innerHTML = `
    <div class="kpi-stat-card">
      <div class="kpi-label">本月規律服用率</div>
      <div class="kpi-number" style="color:#059669;">${complianceRate}%</div>
      <div class="kpi-sub">${complianceSubText}</div>
    </div>
    <div class="kpi-stat-card">
      <div class="kpi-label">目前正在服用保健品</div>
      <div class="kpi-number">${pCount} <span style="font-size:0.88rem;">款</span></div>
      <div class="kpi-sub">依早空腹／隨餐／睡前分時段</div>
    </div>
    <div class="kpi-stat-card">
      <div class="kpi-label">已購買保健品每月花費</div>
      <div class="kpi-number" style="color:#0284c7;">NT$ ${Math.round(monthlyCost)}</div>
      <div class="kpi-sub">平均每天花費 NT$ ${Math.round(monthlyCost / 30)}</div>
    </div>
  `;
}

function changeCalendarMonth(delta) {
  let m = state.calendarMonth + delta;
  let y = state.calendarYear;
  if (m < 1) {
    m = 12;
    y -= 1;
  } else if (m > 12) {
    m = 1;
    y += 1;
  }
  state.calendarYear = y;
  state.calendarMonth = m;
  renderCalendarGrid();
  renderCalendarKpis();
}
window.changeCalendarMonth = changeCalendarMonth;

function openMobileDailyDrawer() {
  if (window.innerWidth > 768) return;
  const drawer = document.getElementById('daily-tracker-card');
  const backdrop = document.getElementById('daily-drawer-backdrop');
  if (drawer) drawer.classList.add('is-drawer-open');
  if (backdrop) backdrop.classList.add('is-open');
}
window.openMobileDailyDrawer = openMobileDailyDrawer;

function closeMobileDailyDrawer() {
  const drawer = document.getElementById('daily-tracker-card');
  const backdrop = document.getElementById('daily-drawer-backdrop');
  if (drawer) drawer.classList.remove('is-drawer-open');
  if (backdrop) backdrop.classList.remove('is-open');
}
window.closeMobileDailyDrawer = closeMobileDailyDrawer;

function jumpToToday() {
  const now = new Date();
  state.calendarYear = now.getFullYear();
  state.calendarMonth = now.getMonth() + 1;
  state.selectedDateStr = formatDateStr(now);
  renderCalendarView();
  openMobileDailyDrawer();
}
window.jumpToToday = jumpToToday;

function selectCalendarDate(dateStr) {
  state.selectedDateStr = dateStr;
  renderCalendarGrid();
  renderDailyTrackerPanel();
  openMobileDailyDrawer();
}
window.selectCalendarDate = selectCalendarDate;

function renderCalendarGrid() {
  const titleEl = document.getElementById('calendar-month-title');
  const gridEl = document.getElementById('calendar-days-grid');
  if (!titleEl || !gridEl) return;

  const y = state.calendarYear;
  const m = state.calendarMonth;
  titleEl.textContent = `${y} 年 ${m} 月`;

  const firstDayOfWeek = new Date(y, m - 1, 1).getDay(); // 0(Sun)..6(Sat)
  const daysInMonth = new Date(y, m, 0).getDate();
  const todayStr = formatDateStr(new Date());
  const totalPurchased = state.purchased.length;
  const purchasedIds = new Set(state.purchased.map(p => Number(p.id)));

  const cellsHtml = [];

  for (let i = 0; i < firstDayOfWeek; i++) {
    cellsHtml.push(`<div class="cal-day-cell empty"></div>`);
  }

  const moodIconMap = {
    '精神飽滿': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    '狀態平穩': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><line x1="8" y1="13" x2="16" y2="13"/></svg>',
    '疲倦想睡': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M16 16s-1.5-2-4-2-4 2-4 2"/></svg>',
    '排便順暢': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/></svg>',
    '稍微脹氣': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5"/></svg>',
    '排便不順': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    '睡眠深沉': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
    '睡眠普通': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><line x1="8" y1="13" x2="16" y2="13"/></svg>',
    '淺眠難睡': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>',
    '眼睛舒適': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
    '晶亮舒適': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
    '眼睛普通': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><line x1="8" y1="13" x2="16" y2="13"/></svg>',
    '眼睛乾酸': '<svg class="icon-svg-sm" viewBox="0 0 24 24"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><line x1="2" y1="2" x2="22" y2="22"/></svg>'
  };

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const isToday = dateStr === todayStr;
    const isSelected = dateStr === state.selectedDateStr;
    const log = state.calendarLogs[dateStr];

    const takenCount = log && !log.isSickMode
      ? new Set((log.takenIds || []).map(Number).filter(id => purchasedIds.has(id))).size
      : 0;

    let intakeBadge = '';
    if (totalPurchased > 0 && takenCount > 0) {
      const isFull = takenCount >= totalPurchased;
      intakeBadge = `
        <span class="cal-intake-pill ${isFull ? 'full' : 'partial'}">
          <svg class="icon-svg-sm" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
          ${takenCount}/${totalPurchased}
        </span>
      `;
    }

    const icons = [];
    if (log) {
      if (log.energyLevel && moodIconMap[log.energyLevel]) icons.push(moodIconMap[log.energyLevel]);
      if (log.digestionStatus && moodIconMap[log.digestionStatus]) icons.push(moodIconMap[log.digestionStatus]);
      if (log.sleepEyeStatus && moodIconMap[log.sleepEyeStatus]) icons.push(moodIconMap[log.sleepEyeStatus]);
      if (log.eyeStatus && moodIconMap[log.eyeStatus]) icons.push(moodIconMap[log.eyeStatus]);
      if (log.note) icons.push('<svg class="icon-svg-sm" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>');
    }

    cellsHtml.push(`
      <div
        class="cal-day-cell ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}"
        onclick="selectCalendarDate('${dateStr}')"
      >
        <div class="cal-day-num">
          <span>${day}</span>
          ${isToday ? '<span class="today-pill">今</span>' : ''}
        </div>
        <div class="cal-day-indicators">
          ${intakeBadge}
          ${icons.length > 0 ? `<div class="cal-mood-icons">${icons.join('')}</div>` : ''}
        </div>
      </div>
    `);
  }

  gridEl.innerHTML = cellsHtml.join('');
}

function getOrCreateSelectedDateLog() {
  const dateStr = state.selectedDateStr;
  if (!state.calendarLogs[dateStr]) {
    state.calendarLogs[dateStr] = {
      dateStr,
      takenIds: [],
      energyLevel: '',
      digestionStatus: '',
      sleepEyeStatus: '',
      eyeStatus: '',
      note: ''
    };
  } else {
    const existing = state.calendarLogs[dateStr];
    if (!existing.eyeStatus && (existing.sleepEyeStatus === '晶亮舒適' || existing.sleepEyeStatus === '眼睛舒適' || existing.sleepEyeStatus === '眼睛普通' || existing.sleepEyeStatus === '眼睛乾酸')) {
      existing.eyeStatus = existing.sleepEyeStatus === '晶亮舒適' ? '眼睛舒適' : existing.sleepEyeStatus;
      existing.sleepEyeStatus = '';
    }
  }
  return state.calendarLogs[dateStr];
}

function renderDailyTrackerPanel() {
  const dateTitle = document.getElementById('selected-date-title');
  const progressBadge = document.getElementById('daily-progress-badge');
  const checklistEl = document.getElementById('daily-checklist-container');
  const noteInput = document.getElementById('daily-note-input');
  if (!dateTitle || !checklistEl) return;

  const proTeaser = document.getElementById('pro-locked-log-teaser');
  const proControls = document.getElementById('pro-log-controls');
  if (proTeaser && proControls) {
    if (state.isPro) {
      proTeaser.style.display = 'none';
      proControls.style.display = 'block';
    } else {
      proTeaser.style.display = 'block';
      proControls.style.display = 'none';
      const teaserBtn = proTeaser.querySelector('button');
      if (teaserBtn) {
        if (isUserEntitledToPro()) {
          teaserBtn.textContent = '一鍵切換回 Pro 版（免重填立即恢復）';
          teaserBtn.onclick = () => restoreProStatus();
        } else {
          teaserBtn.textContent = '填寫問卷（立即開啟完整功能）';
          teaserBtn.onclick = () => openSurveyAndUnlockPro('daily_log_pro_lock');
        }
      }
    }
  }

  const todayStr = formatDateStr(new Date());
  const dateStr = state.selectedDateStr;
  dateTitle.textContent = dateStr === todayStr ? `${dateStr}（今天）` : dateStr;

  const log = getOrCreateSelectedDateLog();
  const takenSet = new Set((log.takenIds || []).map(Number));
  const totalCount = state.purchased.length;
  const doneCount = state.purchased.filter(p => takenSet.has(Number(p.id))).length;
  const isSick = !!log.isSickMode;

  const sickBar = document.getElementById('sick-mode-bar');
  const sickBtnText = document.getElementById('sick-mode-btn-text');
  if (sickBar) {
    sickBar.classList.toggle('active', isSick);
  }
  if (sickBtnText) {
    sickBtnText.textContent = isSick ? '已暫停 (休養中)' : '啟動暫停';
  }

  if (progressBadge) {
    if (isSick) {
      progressBadge.textContent = '生病休養中（暫停服用）';
      progressBadge.style.background = '#fef3c7';
      progressBadge.style.color = '#b45309';
      progressBadge.style.borderColor = '#fde68a';
    } else {
      progressBadge.textContent = `已吃 ${doneCount} / ${totalCount} 款`;
      progressBadge.style.background = '';
      progressBadge.style.color = '';
      progressBadge.style.borderColor = '';
    }
  }

  if (state.purchased.length === 0) {
    checklistEl.innerHTML = `
      <div style="padding:1rem; background:var(--bg-subtle); border-radius:8px; color:var(--text-muted); font-size:0.84rem; text-align:center;">
        您尚未將任何商品加入「已購買清單」。<br/>
        可從比價庫或點擊下方「＋」按鈕新增手邊保健品。
      </div>
    `;
  } else if (isSick) {
    checklistEl.innerHTML = `
      <div style="padding:0.9rem 1rem; background:#fffbeb; border:1.5px solid #fde68a; border-radius:8px; color:#92400e; font-size:0.84rem; line-height:1.45;">
        <strong>生病休養防護中：</strong><br />
        今日已為您暫停所有保健品提醒。重感冒或正服用感冒西藥期間，暫停口服補劑有助減輕肝腎代謝排泄負擔並杜絕潛在藥物拮抗。請遵照醫師處方多溫水休息！
      </div>
    `;
  } else {
    checklistEl.innerHTML = state.purchased.map(item => {
      const isChecked = takenSet.has(Number(item.id));
      const timing = item.intake_time || item.recommended_timing || '隨餐/飯後';
      return `
        <label class="intake-check-item ${isChecked ? 'checked' : ''}">
          <div class="intake-check-left">
            <input
              type="checkbox"
              ${isChecked ? 'checked' : ''}
              onchange="toggleSupplementTaken(${item.id}, this.checked)"
            />
            <div>
              <div class="intake-item-name">${item.brand}｜${item.name}</div>
              <div class="intake-item-dose">建議份量：每日 ${item.daily_units} 份（${item.dosage_form}）</div>
            </div>
          </div>
          <div style="display:flex; align-items:center; gap:0.4rem; flex-shrink:0;">
            <span class="timing-tag">${timing}</span>
            <button type="button" class="btn-intake-remove" title="從已購買清單移除此商品" onclick="event.preventDefault(); event.stopPropagation(); removeFromUserList(${item.id}, 'purchased')">移除</button>
          </div>
        </label>
      `;
    }).join('');
  }

  // 同步身體狀態按鈕選取狀態
  document.querySelectorAll('.mood-pills').forEach(group => {
    const field = group.dataset.field;
    const currentVal = log[field] || '';
    group.querySelectorAll('.mood-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.val === currentVal && currentVal !== '');
    });
  });

  if (noteInput) {
    noteInput.value = log.note || '';
  }

  // 動態健康反饋推薦檢查
  const feedbackCard = document.getElementById('dynamic-health-feedback');
  const fbTitle = document.getElementById('feedback-title');
  const fbDesc = document.getElementById('feedback-desc');

  if (feedbackCard && fbTitle && fbDesc) {
    if (isSick) {
      feedbackCard.style.display = 'block';
      fbTitle.textContent = '感冒康復期之動態打底建議';
      fbDesc.textContent = '偵測到今日記錄「重感冒/生病休養」。休養期間請多喝水休息；康復後建議前往尋找頁面重新比對好吸收的維生素 C 與維生素 D3 方案以提升保護力！';
      window.__activeFeedbackGoal__ = '全方位綜合';
      window.__activeFeedbackText__ = '近期有重感冒休養紀錄，想尋求康復後能鞏固防護力、好吸收且不與常備品重複的溫和打底方案。';
    } else if (log.eyeStatus === '眼睛乾酸' || log.sleepEyeStatus === '眼睛乾酸') {
      feedbackCard.style.display = 'block';
      fbTitle.textContent = '用眼疲勞提醒：動態調整護眼配方';
      fbDesc.textContent = '偵測到今日記錄「眼睛乾酸」。您目前的保健品組合可能缺乏足量游離型葉黃素 (10mg) 或蝦紅素，建議重新評估護眼配比！';
      window.__activeFeedbackGoal__ = '改善眼睛乾酸';
      window.__activeFeedbackText__ = '近期日誌記錄眼睛頻繁乾澀酸疲，希望比對高濃度游離型葉黃素、玉米黃素與花青素組合，並檢查是否與現有維他命重複。';
    } else if (log.sleepEyeStatus === '淺眠難睡') {
      feedbackCard.style.display = 'block';
      fbTitle.textContent = '睡眠品質提醒：評估睡前放鬆與鈣鎂補充';
      fbDesc.textContent = '偵測到今日記錄「淺眠難睡」。建議評估睡前好吸收海藻鈣與鎂配方，並避免在晚餐後服用高劑量提神 B 群！';
      window.__activeFeedbackGoal__ = '提升睡眠與補鈣';
      window.__activeFeedbackText__ = '近期日誌記錄晚上淺眠難睡，想找睡前能幫助放鬆好睡的鈣鎂配方，並確認與現有保健品不重複。';
    } else if (log.energyLevel === '疲倦想睡') {
      feedbackCard.style.display = 'block';
      fbTitle.textContent = '精神疲倦提醒：動態補給評估';
      fbDesc.textContent = '偵測到今日記錄「疲倦想睡」。建議檢視是否需要補充高單位緩釋型 B 群或牛磺酸，並透過去冗引擎避免與綜合維生素重複購買。';
      window.__activeFeedbackGoal__ = '補充精神體力';
      window.__activeFeedbackText__ = '近期日誌記錄常態疲倦想睡、工作壓力大，想尋找實惠長效的緩釋 B 群或體力補給，並避免重複過量。';
    } else if (log.digestionStatus === '排便不順' || log.digestionStatus === '稍微脹氣') {
      feedbackCard.style.display = 'block';
      fbTitle.textContent = '消化順暢度提醒：益生菌活菌數檢視';
      fbDesc.textContent = '偵測到今日記錄「脹氣/排便不順」。建議重新評估具有耐酸專利且菌數達 300 億以上的複合益生菌配方！';
      window.__activeFeedbackGoal__ = '幫助排便順暢';
      window.__activeFeedbackText__ = '近期日誌記錄排便不順與消化脹氣，想尋求真正有包埋專利、足量百億菌株且價格實惠的益生菌方案。';
    } else {
      feedbackCard.style.display = 'none';
      window.__activeFeedbackGoal__ = null;
      window.__activeFeedbackText__ = null;
    }
  }
}

async function toggleSupplementTaken(supplementId, isChecked) {
  const log = getOrCreateSelectedDateLog();
  const purchasedIds = new Set(state.purchased.map(p => Number(p.id)));
  const set = new Set((log.takenIds || []).map(Number).filter(id => purchasedIds.has(id)));
  if (isChecked) {
    set.add(Number(supplementId));
  } else {
    set.delete(Number(supplementId));
  }
  log.takenIds = Array.from(set);
  await persistCalendarLog(log, true);
}
window.toggleSupplementTaken = toggleSupplementTaken;

async function checkAllTodaySupplements() {
  const log = getOrCreateSelectedDateLog();
  log.takenIds = state.purchased.map(p => Number(p.id));
  await persistCalendarLog(log, false);
}
window.checkAllTodaySupplements = checkAllTodaySupplements;

async function toggleSickMode() {
  const log = getOrCreateSelectedDateLog();
  log.isSickMode = !log.isSickMode;
  if (log.isSickMode) {
    log.takenIds = [];
  }
  await persistCalendarLog(log, false);
  if (log.isSickMode) {
    showToast('已啟動生病休養模式：已暫停今日保健品提醒！');
  } else {
    showToast('已關閉生病休養模式，恢復正常服用排程！');
  }
}
window.toggleSickMode = toggleSickMode;

function applyHealthFeedbackToFinder() {
  const goal = window.__activeFeedbackGoal__ || '改善眼睛乾酸';
  const customText = window.__activeFeedbackText__ || '';

  // 切換至尋找分頁（小柴犬自動跑回）並開啟對話氣泡框
  switchView('view-finder');
  openShibaWizard(1);

  const textInput = document.getElementById('finder-free-text');
  if (textInput && customText) {
    textInput.value = customText;
  }

  const goalValueMap = {
    '改善眼睛乾酸': 'eye',
    '晶亮護眼': 'eye',
    '提升睡眠與補鈣': 'bone',
    '補充精神體力': 'energy',
    '精神體力': 'energy',
    '幫助排便順暢': 'gut',
    '消化排便': 'gut',
    '全方位綜合': 'energy'
  };
  const targetVal = goalValueMap[goal];
  if (targetVal) {
    document.querySelectorAll('#goal-checkbox-grid input[name="goal"]').forEach(cb => {
      cb.checked = cb.value === targetVal;
    });
  }

  setShibaWizardMood('listening', `汪！看到你日曆上的「${goal}」紀錄了，我已經幫你把狀況帶進來囉，點下一步選預算吧！`);
  showToast(`已將健康日誌狀態帶入選寶精靈（目標：${goal}）！`);
}
window.applyHealthFeedbackToFinder = applyHealthFeedbackToFinder;

async function selectDailyMood(field, value) {
  const log = getOrCreateSelectedDateLog();
  log[field] = log[field] === value ? '' : value;
  await persistCalendarLog(log, true);
}
window.selectDailyMood = selectDailyMood;

async function saveDailyCalendarLog() {
  const log = getOrCreateSelectedDateLog();
  const noteInput = document.getElementById('daily-note-input');
  if (noteInput) {
    log.note = noteInput.value.trim();
  }
  await persistCalendarLog(log, false);
}
window.saveDailyCalendarLog = saveDailyCalendarLog;

async function persistCalendarLog(log, silent = false) {
  try {
    const updatedBy = state.currentUser?.displayName || '消費者';
    const lineUserId = getActiveLineUserId();
    const res = await fetch('/api/calendar/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...log, updatedBy, lineUserId })
    });
    const json = await res.json();
    if (json.success && json.data) {
      state.calendarLogs[log.dateStr] = json.data;
      saveLoggedInUserStateToLocal();
      renderCalendarGrid();
      renderDailyTrackerPanel();
      renderCalendarKpis();
      renderWeeklySummary();
      if (!silent) {
        showToast(`已儲存 ${log.dateStr} 的服用打卡與身體日誌！`);
      }
    }
  } catch (err) {
    console.error(err);
  }
}

function getPlainDoctorReminder(item) {
  const txt = `${item.category || ''} ${item.name || ''} ${item.active_summary || ''}`;
  if (/(魚油|藻油|Omega|EPA|DHA)/i.test(txt)) {
    return '看診提醒：若有吃心血管或抗凝血西藥、或近期要拔牙與手術，請主動告訴醫生正在吃魚油';
  }
  if (/(紅麴|納豆)/i.test(txt)) {
    return '看診提醒：若有吃降血脂西藥，請主動給醫生看，避免重複服用';
  }
  if (/(鈣|鎂|鐵|鋅)/i.test(txt)) {
    return '看診提醒：若有吃抗生素、胃藥或甲狀腺西藥，建議與此保健品錯開 2 小時以上';
  }
  if (/(益生菌|乳酸菌)/i.test(txt)) {
    return '看診提醒：若有吃感冒抗生素西藥，建議與益生菌錯開 2 小時服用';
  }
  if (/(B群|維生素|維他命)/i.test(txt)) {
    return '看診提醒：看病或領藥時可出示給醫生確認日常補充劑量';
  }
  return '看診提醒：看病或去藥局時可出示此清單給醫生與藥師參考';
}

function renderPurchasedCardsHtml() {
  return state.purchased.map(item => {
    const doctorNote = getPlainDoctorReminder(item);
    return `
      <div class="managed-item-card doctor-item-card">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem;">
          <div>
            <span class="supp-cat-badge">${escapeHtml(item.category)}</span>
            <span class="timing-tag" style="margin-left:4px; display:inline-flex; align-items:center; gap:2px;"><svg class="icon-svg-sm" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>${escapeHtml(item.intake_time || item.recommended_timing || '隨餐/飯後')}</span>
            <h4 style="font-size:1rem; font-weight:800; color:#0f172a; margin-top:0.35rem;">${escapeHtml(item.brand)}｜${escapeHtml(item.name)}</h4>
          </div>
          <button type="button" class="btn btn-sm btn-danger-soft" onclick="removeFromUserList(${item.id}, 'purchased')">移除</button>
        </div>
        <div style="font-size:0.84rem; color:#374151; margin-top:0.45rem; line-height:1.5;">
          <div><strong>主要成分：</strong>${escapeHtml(item.active_summary)}</div>
          <div><strong>每日吃法：</strong>每天 ${item.daily_units || 1} 份（${escapeHtml(item.dosage_form || '膠囊/錠劑')}）｜每日花費約 NT$ ${Math.round(item.daily_cost || 0)}</div>
          <div class="doctor-inline-tip">${escapeHtml(doctorNote)}</div>
        </div>
      </div>
    `;
  }).join('');
}

function renderPurchasedCabinet() {
  const grid = document.getElementById('purchased-cabinet-grid');
  const countEl = document.getElementById('purchased-cabinet-count');
  if (countEl) {
    countEl.textContent = `${state.purchased.length} 款服用中`;
  }
  if (!grid) return;

  if (state.purchased.length === 0) {
    grid.innerHTML = `
      <div style="grid-column:1/-1; text-align:center; padding:1.5rem; color:var(--text-muted); background:var(--bg-subtle); border-radius:10px;">
        目前尚無已購買服用的保健品。
      </div>
    `;
    return;
  }

  grid.innerHTML = renderPurchasedCardsHtml();
}

// ========================================================
// 6. 新增市售保健品 Modal（含 Vertex AI 拍照辨識）、訂閱方案 Modal 與範例清空切換
// ========================================================
let aiScannedSupplementMeta = null;

const VERTEX_NUTRIENT_LABELS = {
  omega3: { label: 'Omega-3', unit: 'mg' },
  lutein: { label: '葉黃素', unit: 'mg' },
  zeaxanthin: { label: '玉米黃素', unit: 'mg' },
  probiotics: { label: '益生菌', unit: '億' },
  vitamin_b: { label: 'B群', unit: '%' },
  calcium: { label: '鈣', unit: 'mg' },
  magnesium: { label: '鎂', unit: 'mg' },
  vitamin_d: { label: '維生素D3', unit: 'IU' },
  vitamin_c: { label: '維生素C', unit: 'mg' },
  zinc: { label: '鋅', unit: 'mg' },
  iron: { label: '鐵', unit: 'mg' },
  collagen: { label: '膠原蛋白', unit: 'mg' },
  gaba: { label: 'GABA', unit: 'mg' },
  uc2: { label: 'UC-II', unit: 'mg' }
};

function triggerVertexPhotoInput(mode) {
  const inputId = mode === 'camera' ? 'vertex-camera-input' : 'vertex-gallery-input';
  const input = document.getElementById(inputId);
  if (input) {
    input.value = '';
    input.click();
  }
}
window.triggerVertexPhotoInput = triggerVertexPhotoInput;

function resetVertexScanUI() {
  aiScannedSupplementMeta = null;
  const previewWrap = document.getElementById('vertex-preview-wrap');
  const previewImg = document.getElementById('vertex-preview-img');
  const statusEl = document.getElementById('vertex-scan-status');
  const chipsEl = document.getElementById('vertex-parsed-badges');
  const camInput = document.getElementById('vertex-camera-input');
  const galInput = document.getElementById('vertex-gallery-input');
  if (previewWrap) previewWrap.style.display = 'none';
  if (previewImg) previewImg.src = '';
  if (statusEl) {
    statusEl.textContent = '';
    statusEl.className = 'vertex-status-text';
  }
  if (chipsEl) chipsEl.innerHTML = '';
  if (camInput) camInput.value = '';
  if (galInput) galInput.value = '';
}
window.resetVertexScanUI = resetVertexScanUI;

function compressImageFileToDataUrl(file, maxDimension = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('無法讀取圖片檔案'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve({ dataUrl: reader.result, mimeType: file.type || 'image/jpeg' });
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxDimension || height > maxDimension) {
            if (width >= height) {
              height = Math.round((height * maxDimension) / width);
              width = maxDimension;
            } else {
              width = Math.round((width * maxDimension) / height);
              height = maxDimension;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve({ dataUrl, mimeType: 'image/jpeg' });
        } catch (_) {
          resolve({ dataUrl: reader.result, mimeType: file.type || 'image/jpeg' });
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function flashAiFilledField(el) {
  if (!el) return;
  el.classList.remove('ai-filled-flash');
  void el.offsetWidth;
  el.classList.add('ai-filled-flash');
}

async function handleVertexPhotoSelected(event) {
  const file = event?.target?.files?.[0];
  if (!file) return;

  const previewWrap = document.getElementById('vertex-preview-wrap');
  const previewImg = document.getElementById('vertex-preview-img');
  const statusEl = document.getElementById('vertex-scan-status');
  const chipsEl = document.getElementById('vertex-parsed-badges');
  const btnCamera = document.getElementById('btn-vertex-camera');
  const btnGallery = document.getElementById('btn-vertex-gallery');

  if (btnCamera) btnCamera.disabled = true;
  if (btnGallery) btnGallery.disabled = true;

  try {
    const { dataUrl } = await compressImageFileToDataUrl(file);
    if (previewImg) previewImg.src = dataUrl;
    if (previewWrap) previewWrap.style.display = 'flex';
    if (chipsEl) chipsEl.innerHTML = '';
    if (statusEl) {
      statusEl.className = 'vertex-status-text';
      statusEl.innerHTML = '<span class="vertex-spinner"></span><span>Vertex AI 正在辨識包裝與營養成分表，請稍候...</span>';
    }

    const res = await fetch('/api/ai/analyze-supplement-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl })
    });
    const json = await res.json();

    if (!res.ok || !json.success || !json.data) {
      throw new Error(json.message || '辨識失敗，請換一張更清晰的照片或改為手動輸入');
    }

    const d = json.data;
    aiScannedSupplementMeta = {
      nutrients: d.nutrients || {},
      dosage_form: d.dosage_form || '',
      absorption_form: d.absorption_form || '',
      additives_note: d.additives_note || '',
      source_channel: 'Vertex AI 拍照辨識'
    };

    const setVal = (id, val) => {
      if (val === null || val === undefined || val === '') return;
      const el = document.getElementById(id);
      if (el) {
        el.value = val;
        flashAiFilledField(el);
      }
    };

    setVal('new-supp-brand', d.brand);
    setVal('new-supp-name', d.name);
    setVal('new-supp-category', d.category);
    setVal('new-supp-timing', d.recommended_timing);
    if (d.price) setVal('new-supp-price', d.price);
    if (d.total_units) setVal('new-supp-total', d.total_units);
    if (d.daily_units) setVal('new-supp-daily', d.daily_units);
    setVal('new-supp-summary', d.active_summary);

    const hasRecognizedText = !!(d.brand || d.name || d.active_summary || Object.keys(d.nutrients || {}).length);
    if (statusEl) {
      statusEl.className = hasRecognizedText ? 'vertex-status-text is-success' : 'vertex-status-text is-error';
      const note = d.confidence_note || '已自動填入辨識結果，請確認單盒售價與欄位後按「儲存並自動換算」。';
      statusEl.textContent = hasRecognizedText ? `辨識完成！${note}` : note;
    }

    if (chipsEl && d.nutrients && Object.keys(d.nutrients).length > 0) {
      chipsEl.innerHTML = Object.entries(d.nutrients)
        .map(([k, v]) => {
          const meta = VERTEX_NUTRIENT_LABELS[k] || { label: k, unit: '' };
          return `<span class="vertex-nutrient-chip">${escapeHtml(meta.label)} ${escapeHtml(String(v))}${escapeHtml(meta.unit)}</span>`;
        })
        .join('');
    }

    if (hasRecognizedText) {
      showToast('Vertex AI 已自動填入保健品資訊，請確認售價後按儲存！');
    }
  } catch (err) {
    if (statusEl) {
      statusEl.className = 'vertex-status-text is-error';
      statusEl.textContent = err.message || 'AI 辨識發生錯誤，請改為手動輸入';
    }
    showToast(err.message || 'AI 辨識失敗，請稍後再試');
  } finally {
    if (btnCamera) btnCamera.disabled = false;
    if (btnGallery) btnGallery.disabled = false;
  }
}
window.handleVertexPhotoSelected = handleVertexPhotoSelected;

function openAddSupplementModal(defaultList = 'purchased') {
  const modal = document.getElementById('add-supplement-modal');
  const selectEl = document.getElementById('new-supp-target-list');
  if (selectEl && defaultList) {
    selectEl.value = defaultList;
  }
  if (modal) modal.style.display = 'flex';
}
window.openAddSupplementModal = openAddSupplementModal;

function closeAddSupplementModal() {
  const modal = document.getElementById('add-supplement-modal');
  if (modal) modal.style.display = 'none';
}
window.closeAddSupplementModal = closeAddSupplementModal;

async function handleAddSupplementSubmit(e) {
  e.preventDefault();
  const brand = document.getElementById('new-supp-brand')?.value || '';
  const name = document.getElementById('new-supp-name')?.value || '';
  const category = document.getElementById('new-supp-category')?.value || '魚油';
  const recommended_timing = document.getElementById('new-supp-timing')?.value || '隨餐/飯後';
  const price = document.getElementById('new-supp-price')?.value || 980;
  const total_units = document.getElementById('new-supp-total')?.value || 60;
  const daily_units = document.getElementById('new-supp-daily')?.value || 2;
  const active_summary = document.getElementById('new-supp-summary')?.value || '';
  const isElderScan = !!state.elderScanMode || isElderSimpleModeActive();
  const add_to_status = isElderScan
    ? 'wishlist'
    : (document.getElementById('new-supp-target-list')?.value || 'purchased');

  const payload = {
    brand,
    name,
    category,
    recommended_timing,
    price,
    total_units,
    daily_units,
    active_summary,
    add_to_status,
    user_name: getActiveProfileDisplayName(),
    line_user_id: getActiveLineUserId()
  };

  if (aiScannedSupplementMeta) {
    if (aiScannedSupplementMeta.nutrients && Object.keys(aiScannedSupplementMeta.nutrients).length > 0) {
      payload.nutrients = aiScannedSupplementMeta.nutrients;
    }
    if (aiScannedSupplementMeta.dosage_form) payload.dosage_form = aiScannedSupplementMeta.dosage_form;
    if (aiScannedSupplementMeta.absorption_form) payload.absorption_form = aiScannedSupplementMeta.absorption_form;
    if (aiScannedSupplementMeta.additives_note) payload.additives_note = aiScannedSupplementMeta.additives_note;
    if (aiScannedSupplementMeta.source_channel) payload.source_channel = aiScannedSupplementMeta.source_channel;
  }

  try {
    const res = await fetch('/api/supplements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (json.success) {
      closeAddSupplementModal();
      document.getElementById('add-supplement-form')?.reset();
      resetVertexScanUI();
      state.elderScanMode = false;
      await loadBootstrapData(true);
      await loadFamilyContext();

      if (isElderScan) {
        try {
          const notifyRes = await fetch('/api/family/elder-review-notify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              elderStorageKey: getActiveLineUserId(),
              supplementBrand: brand,
              supplementName: name
            })
          });
          const notifyJson = await notifyRes.json();
          showToast(notifyJson.message || `已將【${brand} ${name}】送給子女幫忙把關！`, { duration: 4800 });
        } catch (e) {
          showToast(`已將【${brand} ${name}】加入待把關清單，子女打開即可幫您檢查！`, { duration: 4500 });
        }
        switchView('view-elder-home');
      } else {
        showToast(`已新增【${brand} ${name}】並完成每日花費與成分建檔！`);
        if (add_to_status === 'wishlist') {
          switchView('view-wishlist');
        } else if (add_to_status === 'purchased') {
          switchView('view-calendar');
        }
      }
    }
  } catch (err) {
    showToast('新增商品失敗，請檢查欄位');
  }
}
window.handleAddSupplementSubmit = handleAddSupplementSubmit;

function openSubscriptionModal() {
  const modal = document.getElementById('subscription-modal');
  // 全功能開放期間，方案頁只做說明，底部固定顯示填寫問卷按鈕（寫在 index.html）
  const actionArea = ALL_FEATURES_OPEN ? null : document.getElementById('sub-pro-action-area');
  if (actionArea) {
    if (state.isPro) {
      actionArea.innerHTML = `
        <div style="padding:0.6rem 0.85rem; background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.4); border-radius:8px; color:#059669; font-size:0.85rem; font-weight:700; text-align:center;">
          完整 Pro 功能已開啟
        </div>
        <a href="${SURVEYCAKE_URL}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-block" style="text-align:center; text-decoration:none;">
          前往填寫回饋問卷 &nearr;
        </a>
        <button type="button" class="btn btn-sm btn-outline btn-block" onclick="toggleProStatusForDemo()">
          切換回免費版（展示未開通狀態）
        </button>
      `;
    } else if (isUserEntitledToPro()) {
      actionArea.innerHTML = `
        <div style="padding:0.6rem 0.85rem; background:rgba(148,163,184,0.14); border:1px solid rgba(148,163,184,0.35); border-radius:8px; color:var(--text-body); font-size:0.85rem; font-weight:700; text-align:center;">
          您已具備 Pro 資格（目前處於免費版展示模式）
        </div>
        <button type="button" class="btn btn-primary btn-block" onclick="restoreProStatus()">
          一鍵切換回 Pro 版（免重填立即恢復）
        </button>
        <a href="${SURVEYCAKE_URL}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-outline btn-block" style="text-align:center; text-decoration:none;">
          前往填寫回饋問卷 &nearr;
        </a>
      `;
    } else {
      actionArea.innerHTML = `
        <button type="button" class="btn btn-primary btn-block" onclick="openSurveyAndUnlockPro('subscription_modal')">
          填寫問卷（立即開啟完整功能）
        </button>
      `;
    }
  }
  if (modal) modal.style.display = 'flex';
}
window.openSubscriptionModal = openSubscriptionModal;

function closeSubscriptionModal() {
  const modal = document.getElementById('subscription-modal');
  if (modal) modal.style.display = 'none';
}
window.closeSubscriptionModal = closeSubscriptionModal;

function toggleProStatusForDemo() {
  if (!state.isPro && !isUserEntitledToPro()) {
    openSurveyAndUnlockPro('subscription_modal');
    return;
  }

  state.isPro = !state.isPro;
  const realUid = getRealLineUserId();
  localStorage.setItem('purepick_pro', state.isPro ? 'true' : 'false');
  if (realUid) {
    localStorage.setItem(`purepick_pro_${realUid}`, state.isPro ? 'true' : 'false');
    if (!state.isPro) {
      localStorage.setItem(`purepick_demo_mode_${realUid}`, 'free');
    } else {
      localStorage.removeItem(`purepick_demo_mode_${realUid}`);
    }
  } else {
    if (!state.isPro) {
      localStorage.setItem('purepick_demo_mode_guest', 'free');
    } else {
      localStorage.removeItem('purepick_demo_mode_guest');
    }
  }
  renderAuthUI();
  if (state.activeView === 'view-wishlist') {
    renderWishlistView();
  }
  if (state.activeView === 'view-calendar') {
    renderCalendarView();
  }
  closeSubscriptionModal();
  showToast(state.isPro ? '已切換為 Pro 方案（展示全功能解鎖狀態）' : '已切換為 免費版（展示未開通狀態）');
}
window.toggleProStatusForDemo = toggleProStatusForDemo;

async function toggleDemoData() {
  try {
    const realUid = getRealLineUserId();
    if (!state.isDemoCleared) {
      if (!realUid) {
        getOrCreateGuestWorkspaceId();
        localStorage.setItem('purepick_guest_isolated', 'true');
        localStorage.removeItem('purepick_guest_use_demo');
      }
      const uid = getActiveLineUserId();
      await fetch('/api/demo/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lineUserId: uid })
      });
      state.isDemoCleared = true;
      await loadBootstrapData(true);
      saveLoggedInUserStateToLocal();
      showToast('已清空範例清單與日曆，可自由新增保健品。');
    } else {
      if (!realUid) {
        localStorage.setItem('purepick_guest_use_demo', 'true');
      }
      await fetch('/api/demo/restore', { method: 'POST' });
      state.isDemoCleared = false;
      await loadBootstrapData(true);
      showToast('已恢復預設範例清單與日曆紀錄！');
    }
  } catch (err) {
    console.error(err);
  }
}
window.toggleDemoData = toggleDemoData;

// ========================================================
// 7. LINE 登入、個人數據填寫與示範情境切換
// ========================================================
async function initUserAuth() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('line_login') === 'success') {
    const user = {
      displayName: params.get('name') || 'LINE 使用者',
      pictureUrl: params.get('pic') || '',
      userId: params.get('uid') || 'line_user'
    };
    state.currentUser = user;
    localStorage.setItem('purepick_user', JSON.stringify(user));
    if (params.get('pro') === '1') {
      state.isPro = true;
      state.hasProEntitlement = true;
      localStorage.setItem(`purepick_entitled_${user.userId}`, 'true');
      localStorage.setItem(`purepick_pro_${user.userId}`, 'true');
      localStorage.setItem('purepick_pro', 'true');
    } else {
      state.isPro = false;
      state.hasProEntitlement = false;
      localStorage.removeItem(`purepick_entitled_${user.userId}`);
      localStorage.setItem(`purepick_pro_${user.userId}`, 'false');
      localStorage.setItem('purepick_pro', 'false');
    }
    window.history.replaceState({}, document.title, '/');

    // 各 LINE 會員資料已與示範帳號嚴格隔離，登入後直接載入該會員自己的獨立資料
    renderAuthUI();
    showToast(`歡迎回來，${user.displayName}！已切換至您的個人獨立空間。`);
    return;
  } else if (params.get('auth_error')) {
    const err = params.get('auth_error');
    window.history.replaceState({}, document.title, '/');
    showToast(`LINE 授權未完成：${err}`);
  } else if (params.get('auth_notice') === 'line_config_needed') {
    window.history.replaceState({}, document.title, '/');
    showToast('LINE 憑證未設定：請在 Render 後台設定 LINE_CHANNEL_ID 與 LINE_CHANNEL_SECRET');
  }

  const saved = localStorage.getItem('purepick_user');
  if (saved) {
    try {
      state.currentUser = JSON.parse(saved);
      if (localStorage.getItem('purepick_survey_unlocked') === 'true' || (state.currentUser?.userId && localStorage.getItem(`purepick_entitled_${state.currentUser.userId}`) === 'true')) {
        state.hasProEntitlement = true;
        const manualDemo = localStorage.getItem(`purepick_demo_mode_${state.currentUser.userId}`);
        state.isPro = manualDemo !== 'free';
        localStorage.setItem('purepick_pro', state.isPro ? 'true' : 'false');
      } else {
        state.isPro = false;
        state.hasProEntitlement = false;
        localStorage.setItem('purepick_pro', 'false');
      }
    } catch (e) {}
  } else if (localStorage.getItem('purepick_survey_unlocked') === 'true') {
    state.hasProEntitlement = true;
    state.isPro = localStorage.getItem('purepick_demo_mode_guest') !== 'free';
    localStorage.setItem('purepick_pro', state.isPro ? 'true' : 'false');
  }
  renderAuthUI();
}

function renderAuthUI() {
  const guestBox = document.getElementById('settings-guest-box');
  const loginBtn = document.getElementById('btn-line-login');
  const chip = document.getElementById('user-logged-in-chip');
  const nameEl = document.getElementById('user-display-name');
  const logoutDemoBtn = document.getElementById('btn-logout-demo');
  const toggleDemoBtn = document.getElementById('btn-toggle-demo');
  const headerAvatar = document.getElementById('header-avatar-dot');
  const headerLabel = document.getElementById('header-settings-label');
  const settingsAvatar = document.getElementById('settings-avatar-circle');
  const proBadge = document.getElementById('settings-pro-badge');

  if (proBadge) {
    proBadge.textContent = ALL_FEATURES_OPEN ? '全功能免費開放中' : state.isPro ? 'PRO 專業版已開通' : '免費體驗版';
  }

  if (state.currentUser) {
    const dispName = String(state.currentUser.displayName || '會員').trim();
    const initial = dispName.charAt(0).toUpperCase() || 'U';
    if (guestBox) guestBox.style.display = 'none';
    if (loginBtn) loginBtn.style.display = 'none';
    if (toggleDemoBtn) toggleDemoBtn.style.display = 'none';
    if (chip) chip.style.display = 'flex';
    if (nameEl) nameEl.textContent = dispName;
    if (logoutDemoBtn) logoutDemoBtn.style.display = 'inline-flex';
    if (settingsAvatar) settingsAvatar.textContent = initial;
    if (headerAvatar) {
      headerAvatar.textContent = initial;
      headerAvatar.style.display = 'inline-flex';
    }
    if (headerLabel) headerLabel.textContent = dispName.slice(0, 6);
  } else {
    if (guestBox) guestBox.style.display = 'flex';
    if (loginBtn) loginBtn.style.display = 'inline-flex';
    if (toggleDemoBtn) toggleDemoBtn.style.display = 'inline-flex';
    if (chip) chip.style.display = 'none';
    if (logoutDemoBtn) logoutDemoBtn.style.display = 'none';
    if (headerAvatar) headerAvatar.style.display = 'none';
    if (headerLabel) headerLabel.textContent = '設定・登入';
  }
}

function startLineLogin() {
  // 直接跳轉官方真實 LINE OAuth 授權登入
  window.location.href = '/auth/line';
}
window.startLineLogin = startLineLogin;

async function logoutAndRestoreDemo() {
  try {
    // 1. 呼叫後端還原示範情境
    await fetch('/api/demo/restore', { method: 'POST' });
    // 2. 清除本地登入與家庭共管狀態
    state.currentUser = null;
    state.familyContext = { group: null, myMember: null, members: [], maxMembers: 5 };
    state.activeMemberId = null;
    state.elderPreviewMode = false;
    state.elderScanMode = false;
    localStorage.removeItem('purepick_user');
    localStorage.removeItem('purepick_active_member_id');
    document.body.classList.remove('elder-mode-active');
    state.isDemoCleared = false;
    state.isPro = false;
    state.hasProEntitlement = false;
    localStorage.setItem('purepick_pro', 'false');
    localStorage.removeItem('purepick_pro_entitled');
    // 3. 重新載入初始示範資料
    await loadBootstrapData();
    renderAuthUI();
    renderFamilySwitcherBar();
    renderFamilyManagementCard();
    switchView('view-finder');
    showToast('已登出並重新載入示範案例！');
  } catch (err) {
    console.error(err);
    showToast('還原示範案例失敗，請稍後再試');
  }
}
window.logoutAndRestoreDemo = logoutAndRestoreDemo;

function logoutLine() {
  logoutAndRestoreDemo();
}
window.logoutLine = logoutLine;

// ========================================================
// 8. PWA 安裝支援
// ========================================================
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(() => {});
  });
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPwaPrompt = e;
  const btn = document.getElementById('pwa-install-btn');
  if (btn) btn.style.display = 'inline-flex';
});

window.addEventListener('appinstalled', () => {
  const btn = document.getElementById('pwa-install-btn');
  if (btn) btn.style.display = 'none';
  deferredPwaPrompt = null;
  showToast('已成功將「好選保健」加到您的手機主畫面！');
});

async function triggerPwaInstall() {
  if (deferredPwaPrompt) {
    deferredPwaPrompt.prompt();
    const choice = await deferredPwaPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      const btn = document.getElementById('pwa-install-btn');
      if (btn) btn.style.display = 'none';
      closeWebAppModal();
    }
    deferredPwaPrompt = null;
  } else {
    showToast('請點選手機瀏覽器選單中的「分享 → 加入主畫面」或網址列右側的「安裝」圖示即可加到桌面！');
  }
}
window.triggerPwaInstall = triggerPwaInstall;

function checkIosPwaPrompt() {
  const isIos = /iphone|ipad|ipod/.test(window.navigator.userAgent.toLowerCase());
  const isStandalone = window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  const isDismissed = localStorage.getItem('purepick_ios_banner_dismissed');
  if (isIos && !isStandalone && !isDismissed) {
    const banner = document.getElementById('ios-pwa-banner');
    if (banner) banner.style.display = 'block';
  }
}
window.checkIosPwaPrompt = checkIosPwaPrompt;

function dismissIosBanner() {
  const banner = document.getElementById('ios-pwa-banner');
  if (banner) banner.style.display = 'none';
  localStorage.setItem('purepick_ios_banner_dismissed', '1');
}
window.dismissIosBanner = dismissIosBanner;

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ========================================================
// 9. 潛在消費者名單登記與使用回饋 (Lead Capture & Feedback)
// ========================================================
function setLeadScore(score) {
  const scoreInput = document.getElementById('lead-satisfaction');
  if (scoreInput) scoreInput.value = score;

  const hintEl = document.getElementById('rating-text-hint');
  const labels = {
    1: '1 分（最不流暢）',
    2: '2 分（略為卡頓）',
    3: '3 分（普通尚可）',
    4: '4 分（良好流暢）',
    5: '5 分（非常流暢）'
  };
  if (hintEl) hintEl.textContent = labels[score] || `${score} 分`;

  document.querySelectorAll('#satisfaction-rating-group .rating-pill').forEach(btn => {
    btn.classList.toggle('active', Number(btn.dataset.score) === Number(score));
  });
}
window.setLeadScore = setLeadScore;

async function openSurveyAndUnlockPro(source = 'general') {
  // 1. 於使用者點擊手勢內同步開啟 SurveyCake 問卷新分頁（避免行動瀏覽器阻擋視窗）
  window.open(SURVEYCAKE_URL, '_blank', 'noopener,noreferrer');

  // 2. 立即開啟完整 Pro 功能（免登入 LINE）
  localStorage.setItem('purepick_survey_unlocked', 'true');
  localStorage.setItem('purepick_pro', 'true');
  localStorage.setItem('purepick_pro_entitled', 'true');
  localStorage.removeItem('purepick_demo_mode_guest');
  state.isPro = true;
  state.hasProEntitlement = true;

  const realUid = getRealLineUserId();
  if (realUid) {
    localStorage.setItem(`purepick_entitled_${realUid}`, 'true');
    localStorage.setItem(`purepick_pro_${realUid}`, 'true');
    localStorage.removeItem(`purepick_demo_mode_${realUid}`);
  } else {
    getOrCreateGuestWorkspaceId();
    localStorage.setItem('purepick_guest_isolated', 'true');
    localStorage.removeItem('purepick_guest_use_demo');
  }

  closeSubscriptionModal();
  closeLeadModal();

  // 3. 洗掉示範案例，切換為乾淨的個人使用空間
  try {
    const activeUid = getActiveLineUserId();
    if (activeUid) {
      await fetch('/api/demo/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lineUserId: activeUid })
      });
    }
    state.wishlist = [];
    state.purchased = [];
    state.calendarLogs = {};
    state.isDemoCleared = true;
    await loadBootstrapData(true);
    saveLoggedInUserStateToLocal();
  } catch (err) {
    console.error(err);
  }

  renderAuthUI();
  renderCatalog();
  renderWishlistView();
  renderCalendarView();
  showToast('已開啟回饋問卷！完整功能已同步開啟並清空示範案例，歡迎實際試用後填答！', { duration: 5000 });
}
window.openSurveyAndUnlockPro = openSurveyAndUnlockPro;

function openLeadModal(source = 'general') {
  openSurveyAndUnlockPro(source);
}
window.openLeadModal = openLeadModal;

function toggleLeadFormForUpdate() {
  const alreadyProBox = document.getElementById('lead-already-pro-box');
  const formContent = document.getElementById('lead-capture-form');
  if (alreadyProBox) alreadyProBox.style.display = 'none';
  if (formContent) formContent.style.display = 'block';
}
window.toggleLeadFormForUpdate = toggleLeadFormForUpdate;

async function loginWithDemoLineUser() {
  const demoUser = {
    displayName: '政大受測者（LINE 實名）',
    userId: 'line_user_nccu_' + Math.random().toString(36).substring(2, 8),
    pictureUrl: ''
  };
  state.currentUser = demoUser;
  state.isPro = false;
  state.hasProEntitlement = false;
  state.userLead = null;
  localStorage.setItem('purepick_user', JSON.stringify(demoUser));
  localStorage.setItem('purepick_pro', 'false');
  localStorage.removeItem(`purepick_entitled_${demoUser.userId}`);
  localStorage.removeItem('purepick_pro_entitled');
  renderAuthUI();
  await loadBootstrapData();
  showToast('已成功以【LINE 官方實名認證】會員登入！');
  const source = document.getElementById('lead-source')?.value || 'general';
  openLeadModal(source);
}
window.loginWithDemoLineUser = loginWithDemoLineUser;

function closeLeadModal() {
  const modal = document.getElementById('lead-capture-modal');
  if (modal) modal.style.display = 'none';
}
window.closeLeadModal = closeLeadModal;

async function handleLeadSubmit(event) {
  event.preventDefault();

  if (!state.currentUser || !state.currentUser.userId) {
    showToast('為維護數據真實性，請先登入 LINE 帳號後再送出');
    openLeadModal(document.getElementById('lead-source')?.value || 'general');
    return;
  }

  const btn = document.getElementById('btn-submit-lead');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '回饋傳送中...';
  }

  const name = (document.getElementById('lead-name')?.value || '').trim();
  const age = document.getElementById('lead-age')?.value || '';
  const email = (document.getElementById('lead-email')?.value || '').trim();
  const satisfaction_score = parseInt(document.getElementById('lead-satisfaction')?.value, 10) || 5;
  const note = (document.getElementById('lead-note')?.value || '').trim();
  const source = document.getElementById('lead-source')?.value || 'general';
  const line_user_id = state.currentUser.userId;
  const line_display_name = state.currentUser.displayName || '';

  try {
    const res = await fetch('/api/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        age,
        email,
        satisfaction_score,
        note,
        source,
        line_user_id,
        line_display_name
      })
    });
    const json = await res.json();
    if (json.success) {
      state.isPro = true;
      state.hasProEntitlement = true;
      state.userLead = { id: json.data?.leadId || 1, name, contact_value: email, satisfaction_score };
      localStorage.setItem('purepick_pro', 'true');
      if (state.currentUser?.userId) {
        saveLeadReceiptToLocal(state.currentUser.userId, { name, age, email, satisfaction_score, note });
        localStorage.setItem(`purepick_pro_${state.currentUser.userId}`, 'true');
        localStorage.setItem(`purepick_entitled_${state.currentUser.userId}`, 'true');
        localStorage.removeItem(`purepick_demo_mode_${state.currentUser.userId}`);
      }
      closeLeadModal();
      showToast('【登記成功】感謝您的寶貴回饋！已為您免費開通 Pro 完整重複檢查、身體狀態日誌與每週總結！');
      if (state.activeView === 'view-wishlist') {
        renderWishlistView();
      } else if (state.activeView === 'view-calendar') {
        renderCalendarView();
      }
      const noteEl = document.getElementById('lead-note');
      if (noteEl) noteEl.value = '';
    } else {
      showToast(json.message || '登記失敗，請檢查資料後再試');
    }
  } catch (err) {
    console.error(err);
    showToast('連線失敗，請檢查網路狀態');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '送出回饋並解鎖 Pro 權限';
    }
  }
}
window.handleLeadSubmit = handleLeadSubmit;

// ========================================================
// 10. 手機版 Web App 教學、Web Share Target 接收與看診大字卡
// ========================================================
function openUserGuideModal() {
  const modal = document.getElementById('user-guide-modal');
  if (modal) modal.style.display = 'flex';
}
window.openUserGuideModal = openUserGuideModal;

function closeUserGuideModal() {
  const modal = document.getElementById('user-guide-modal');
  if (modal) modal.style.display = 'none';
}
window.closeUserGuideModal = closeUserGuideModal;

function openWebAppModal() {
  const modal = document.getElementById('webapp-install-modal');
  if (modal) modal.style.display = 'flex';
}
window.openWebAppModal = openWebAppModal;

function closeWebAppModal() {
  const modal = document.getElementById('webapp-install-modal');
  if (modal) modal.style.display = 'none';
}
window.closeWebAppModal = closeWebAppModal;

async function shareAppUrlToFriends() {
  const shareData = {
    title: '好選保健 PurePick｜保健品比價與看診清單',
    text: '幫您跨品牌比對保健食品每日花費、抓出重複購買，還能整理「告知醫生目前使用的保健品」看診清單！',
    url: window.location.origin
  };
  if (navigator.share) {
    try {
      await navigator.share(shareData);
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(`${shareData.title}\n${shareData.text}\n${shareData.url}`);
    showToast('已複製平台連結，可直接貼到 LINE 分享給親友！');
  } catch (e) {
    showToast('請複製上方網址分享給親友');
  }
}
window.shareAppUrlToFriends = shareAppUrlToFriends;

async function importSharedProductByName(productText, sourceChannel = '手機分享匯入') {
  const cleanText = String(productText || '').trim();
  if (!cleanText) return;

  try {
    const res = await fetch('/api/purchased/quick-import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: cleanText,
        source_channel: sourceChannel,
        lineUserId: getActiveLineUserId(),
        userName: state.currentUser?.displayName || '消費者'
      })
    });
    const json = await res.json();
    if (json.success && json.data) {
      state.wishlist = json.data.wishlist || state.wishlist;
      state.purchased = json.data.purchased || state.purchased;
      state.wishlistAnalysis = json.data.wishlistAnalysis || state.wishlistAnalysis;
      saveLoggedInUserStateToLocal();
      updateNavBadges();
      renderAuthUI();
      renderCatalog();
      renderWishlistView();
      renderCalendarView();
      renderLineReminderCard();
      switchView('view-calendar');
      showToast(json.message || '已成功加入已購買清單！');
    } else {
      showToast(json.message || '未偵測到保健食品名稱，系統已自動排除非保健品');
    }
  } catch (err) {
    console.error(err);
    showToast('匯入失敗，請稍後再試');
  }
}

async function handleIncomingPwaShare() {
  const params = new URLSearchParams(window.location.search);
  const sharedTitle = params.get('share_title') || '';
  const sharedText = params.get('share_text') || '';
  const sharedUrl = params.get('share_url') || '';
  const combined = `${sharedTitle} ${sharedText}`.trim();

  if (combined || sharedUrl) {
    window.history.replaceState({}, document.title, '/');
    if (combined) {
      await importSharedProductByName(combined, '手機購物分享匯入');
    }
  }
}

function openDoctorFullscreenModal() {
  const modal = document.getElementById('doctor-fullscreen-modal');
  const body = document.getElementById('doctor-fullscreen-body');
  if (!modal || !body) return;

  const userName = getActiveProfileDisplayName();
  const activeMember = getActiveProfileMember();
  const todayStr = formatDateStr(new Date());

  if (!state.purchased || state.purchased.length === 0) {
    body.innerHTML = `
      <div class="doctor-empty-state">
        <p class="doctor-empty-title">目前「已購買清單」尚無正在服用的保健品。</p>
        <p class="doctor-empty-desc">當您的已購買清單有商品時，點擊此按鈕即會自動將清單匯出成大字看診卡。</p>
      </div>
    `;
  } else {
    const itemsHtml = state.purchased.map((item, idx) => {
      const doctorNote = getPlainDoctorReminder(item);
      return `
        <div class="doctor-show-row">
          <div class="doctor-show-index">${idx + 1}</div>
          <div class="doctor-show-main">
            <div class="doctor-show-top">
              <span class="doctor-show-cat">${escapeHtml(item.category)}</span>
              <span class="doctor-show-timing">服用時段：${escapeHtml(item.intake_time || item.recommended_timing || '隨餐/飯後')}｜每日 ${item.daily_units || 1} 份</span>
            </div>
            <div class="doctor-show-name">${escapeHtml(item.brand)}｜${escapeHtml(item.name)}</div>
            <div class="doctor-show-ing"><strong>主要成分與含量：</strong>${escapeHtml(item.active_summary)}</div>
            <div class="doctor-show-note">${escapeHtml(doctorNote)}</div>
          </div>
        </div>
      `;
    }).join('');

    body.innerHTML = `
      <div class="doctor-patient-bar">
        <div><strong>服用者：</strong>${escapeHtml(userName)}（共 ${state.purchased.length} 款日常保健品）</div>
        <div><strong>整理日期：</strong>${todayStr}</div>
      </div>

      <div class="doctor-general-alert">
        <strong>致看診醫師與藥師：</strong>
        以下為本人目前日常固定食用的保健食品與每日攝取量。若今日開立慢性病處方、抗凝血藥、降血脂藥或抗生素，懇請協助確認是否需要暫停或錯開時間服用。
      </div>

      <div class="doctor-show-list">
        ${itemsHtml}
      </div>
    `;
  }

  modal.style.display = 'flex';
}
window.openDoctorFullscreenModal = openDoctorFullscreenModal;

function closeDoctorFullscreenModal() {
  const modal = document.getElementById('doctor-fullscreen-modal');
  if (modal) modal.style.display = 'none';
}
window.closeDoctorFullscreenModal = closeDoctorFullscreenModal;

async function shareDoctorList() {
  if (!state.purchased || state.purchased.length === 0) {
    showToast('目前清單內尚無保健品，請先新增正在吃的保健品');
    return;
  }

  const userName = getActiveProfileDisplayName();
  const activeMember = getActiveProfileMember();
  const todayStr = formatDateStr(new Date());
  const lines = [
    `【告知醫生目前使用的保健品清單（看診與親屬備查）】`,
    `整理對象：${userName}｜日期：${todayStr}`,
    activeMember && activeMember.cardUrl ? `免登入即時同步看診卡網址：${activeMember.cardUrl}` : '',
    `備註：供看診醫師與藥師評估用藥交互作用；亦可透過 LINE 傳送給家人或陪病親屬，同步掌握目前服用的保健品與劑量。`,
    `--------------------------------`
  ].filter(Boolean);

  state.purchased.forEach((item, idx) => {
    lines.push(`${idx + 1}. 【${item.category}】${item.brand} - ${item.name}`);
    lines.push(`   • 每日用量：每天 ${item.daily_units || 1} 份（${item.intake_time || item.recommended_timing || '隨餐/飯後'}）`);
    lines.push(`   • 主要成分：${item.active_summary}`);
    lines.push(`   • ${getPlainDoctorReminder(item)}`);
  });

  lines.push(`--------------------------------`);
  lines.push(`（由 好選保健 PurePick 整理，供看診醫師評估用藥安全及親屬照護備查）`);

  const fullText = lines.join('\n');

  if (navigator.share) {
    try {
      await navigator.share({
        title: '告知醫生目前使用的保健品清單（看診與親屬備查）',
        text: fullText
      });
      showToast('已開啟手機分享選單，可直接傳送至 LINE 給家人或親屬！');
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }

  try {
    await navigator.clipboard.writeText(fullText);
    showToast('已將「告知醫生目前使用的保健品」清單複製！可直接貼到 LINE 傳給家人、親屬或看診備查。');
  } catch (e) {
    showToast('複製失敗，請使用全螢幕大字看診卡直接出示給醫生看');
  }
}
window.shareDoctorList = shareDoctorList;

// ========================================================
// 11. 單頁 A4 使用者訪談評估報告生成與列印工作室
// ========================================================
function openA4ReportPromptModal() {
  const totalCount = (state.purchased?.length || 0) + (state.wishlist?.length || 0);
  if (totalCount === 0) {
    showToast('請先在「尋找」分頁將受測者的保健品加入「考慮購買」或「正在服用」清單後，再生成報告！');
    return;
  }

  const summaryEl = document.getElementById('a4-modal-list-summary');
  if (summaryEl) {
    summaryEl.innerHTML = `已載入受測者清單：<strong>正在服用 ${state.purchased.length} 款</strong> ＋ <strong>考慮購買 ${state.wishlist.length} 款</strong>（共 ${totalCount} 款商品）`;
  }

  const nameInput = document.getElementById('a4-subject-name');
  if (nameInput && !nameInput.value.trim()) {
    nameInput.value = state.currentUser?.displayName || '受測者 #01';
  }

  const modal = document.getElementById('a4-report-input-modal');
  if (modal) modal.style.display = 'flex';
}
window.openA4ReportPromptModal = openA4ReportPromptModal;

function closeA4InputModal() {
  const modal = document.getElementById('a4-report-input-modal');
  if (modal) modal.style.display = 'none';
}
window.closeA4InputModal = closeA4InputModal;

function fillA4PresetNote(text) {
  const noteEl = document.getElementById('a4-subject-note');
  if (noteEl) {
    noteEl.value = text;
    noteEl.focus();
  }
}
window.fillA4PresetNote = fillA4PresetNote;

function reopenA4InputModal() {
  closeA4PreviewModal();
  openA4ReportPromptModal();
}
window.reopenA4InputModal = reopenA4InputModal;

function closeA4PreviewModal() {
  const modal = document.getElementById('a4-report-preview-modal');
  if (modal) modal.style.display = 'none';
  document.body.classList.remove('printing-a4-report');
}
window.closeA4PreviewModal = closeA4PreviewModal;

function printA4Report() {
  document.body.classList.add('printing-a4-report');
  const cleanup = () => {
    document.body.classList.remove('printing-a4-report');
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  setTimeout(() => {
    window.print();
  }, 80);
}
window.printA4Report = printA4Report;

async function generateAndOpenA4Report() {
  const btn = document.getElementById('btn-submit-a4-generate');
  const label = document.getElementById('btn-submit-a4-label');
  const subjectName = document.getElementById('a4-subject-name')?.value.trim() || '受測者 #01';
  const subjectNote = document.getElementById('a4-subject-note')?.value.trim() || '';

  if (btn) btn.disabled = true;
  if (label) label.textContent = 'AI 正在生成圖文報告（約 3~5 秒）...';

  try {
    const res = await fetch('/api/analysis/a4-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lineUserId: getActiveLineUserId(),
        subjectName,
        subjectNote,
        clientWishlist: state.wishlist || [],
        clientPurchased: state.purchased || []
      })
    });

    const json = await res.json();
    if (!res.ok || !json.success || !json.data) {
      throw new Error(json.message || '生成報告失敗');
    }

    renderA4ReportSheet(json.data);
    closeA4InputModal();
    const previewModal = document.getElementById('a4-report-preview-modal');
    if (previewModal) previewModal.style.display = 'flex';
  } catch (err) {
    console.error('生成 A4 報告錯誤:', err);
    showToast(err.message || '生成報告失敗，請稍後再試');
  } finally {
    if (btn) btn.disabled = false;
    if (label) label.textContent = '呼叫 AI 生成單頁 A4 報告';
  }
}
window.generateAndOpenA4Report = generateAndOpenA4Report;

function renderA4ReportSheet(reportData) {
  const sheet = document.getElementById('a4-printable-sheet');
  if (!sheet) return;

  const {
    generatedAt,
    model,
    subjectName,
    subjectNote,
    purchased = [],
    wishlist = [],
    analysis = {},
    narrative = {}
  } = reportData;

  const modelBadge = document.getElementById('a4-model-badge');
  if (modelBadge) {
    modelBadge.textContent = model && model !== 'local-rule-fallback'
      ? `Vertex AI (${model})`
      : 'PurePick 智慧引擎';
  }

  const dateStr = formatDateStr(generatedAt ? new Date(generatedAt) : new Date());
  const grade = ['A', 'B', 'C'].includes(narrative.overallGrade) ? narrative.overallGrade : 'B';
  const gradeLabelMap = { A: '精準優異', B: '可再精簡', C: '建議去冗' };
  const gradeColorMap = { A: '#1ABC9C', B: '#3498DB', C: '#E11D48' };
  const gradePctMap = { A: 92, B: 76, C: 58 };
  const gaugeColor = gradeColorMap[grade];
  const radius = 27;
  const circumference = Math.round(2 * Math.PI * radius);
  const dashOffset = Math.round(circumference * (1 - gradePctMap[grade] / 100));

  const currentTotalMonthly = Math.round(Number(analysis.purchasedMonthlyCost || 0) + Number(analysis.wishlistMonthlyCost || 0));
  const monthlySavings = Math.round(Number(analysis.potentialMonthlySavings || 0));
  const optimizedTotalMonthly = Math.max(0, currentTotalMonthly - monthlySavings);
  const optRatioPct = currentTotalMonthly > 0 ? Math.max(14, Math.round((optimizedTotalMonthly / currentTotalMonthly) * 100)) : 100;

  // 卡片 1 視覺：保留 vs 剔除對比（若無重複則顯示目前精選組合）
  const alerts = analysis.redundancyAlerts || [];
  const droppedIdSet = new Set(alerts.map(a => Number(a.dropProductId)));
  let card1VisualHtml = '';
  if (alerts.length > 0) {
    card1VisualHtml = alerts.slice(0, 3).map(a => `
      <div style="display:flex; flex-direction:column; gap:3px;">
        <div class="a4-vs-item a4-vs-keep">
          <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">保留主力：<strong>${escapeHtml(a.keepProductName)}</strong></span>
          <span class="a4-pill-mini" style="background:#1ABC9C; color:#fff;">高CP首選</span>
        </div>
        <div class="a4-vs-item a4-vs-drop">
          <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">建議剔除：${escapeHtml(a.dropProductName)}</span>
          <span class="a4-pill-mini" style="background:#E11D48; color:#fff;">-NT$ ${a.savedMonthly}/月</span>
        </div>
      </div>
    `).join('');
  } else {
    const allItems = [...purchased, ...wishlist];
    card1VisualHtml = `
      <div style="display:flex; flex-direction:column; gap:4px;">
        ${allItems.slice(0, 4).map(it => `
          <div class="a4-vs-item a4-vs-keep">
            <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;"><strong>[${escapeHtml(it.category)}]</strong> ${escapeHtml(it.brand)} ${escapeHtml(it.name)}</span>
            <span class="a4-pill-mini" style="background:#1ABC9C; color:#fff;">NT$ ${Math.round(Number(it.monthly_cost || 0))}/月</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  // 卡片 2 視覺：醫院抽血報告式 DRIs 參考區間尺（優先排超標/重疊項目，最多顯示 5 項）
  const priorityOrder = { exceed_ul: 0, duplicate_high: 1, optimal: 2, low: 3 };
  const sortedDosage = [...(analysis.dosageChecks || [])]
    .sort((a, b) => (priorityOrder[a.status] ?? 9) - (priorityOrder[b.status] ?? 9))
    .slice(0, 5);

  const card2VisualHtml = sortedDosage.length > 0 ? sortedDosage.map(d => {
    const ulDenom = d.ul ? d.ul / 0.85 : d.recommended * 2;
    const fillPct = Math.min(100, Math.max(12, Math.round((d.totalAmount / ulDenom) * 100)));
    let barColor = '#1ABC9C';
    let statusColor = '#0E6251';
    if (d.status === 'exceed_ul') {
      barColor = '#E11D48';
      statusColor = '#BE123C';
    } else if (d.status === 'duplicate_high') {
      barColor = '#F59E0B';
      statusColor = '#B45309';
    } else if (d.status === 'low') {
      barColor = '#3498DB';
      statusColor = '#1F618D';
    }
    return `
      <div class="a4-dri-row">
        <div class="a4-dri-meta">
          <span><strong>${escapeHtml(d.name)}</strong> ${d.totalAmount} ${escapeHtml(d.unit)} <span style="color:#111827;">(建議 ${d.recommended} / UL ${d.ul}${escapeHtml(d.unit)})</span></span>
          <span style="font-weight:800; color:${statusColor};">${escapeHtml(d.statusLabel)}</span>
        </div>
        <div class="a4-dri-track">
          <div class="a4-dri-fill" style="width:${fillPct}%; background:${barColor};"></div>
          <div class="a4-dri-ul-marker" title="衛福部每日安全上限 (UL)"></div>
        </div>
      </div>
    `;
  }).join('') : '<div style="font-size:0.72rem; color:#111827;">目前品項尚無可量化之微量營養素標示</div>';

  // 卡片 3 視覺：早・中・晚最佳吸收時序表（僅列入保留與服用品項）
  const activeStack = [...purchased, ...wishlist.filter(w => !droppedIdSet.has(Number(w.id)))];
  const morningSlot = [];
  const mealSlot = [];
  const bedSlot = [];
  activeStack.forEach(item => {
    const t = item.intake_time || item.recommended_timing || '隨餐/飯後';
    const shortName = `${item.brand} ${item.name}`.slice(0, 13);
    if (t.includes('空腹') || t.includes('早')) morningSlot.push(shortName);
    else if (t.includes('睡前')) bedSlot.push(shortName);
    else mealSlot.push(shortName);
  });

  const renderSlotItems = (arr) => arr.length > 0
    ? arr.slice(0, 4).map(s => `<span class="a4-slot-chip">• ${escapeHtml(s)}</span>`).join('')
    : '<span class="a4-slot-chip" style="color:#111827;">— 無排程品項 —</span>';

  const card3VisualHtml = `
    <div class="a4-slot-grid">
      <div class="a4-slot-col">
        <div class="a4-slot-head" style="color:#3498DB;">07:00 早上空腹</div>
        ${renderSlotItems(morningSlot)}
      </div>
      <div class="a4-slot-col">
        <div class="a4-slot-head" style="color:#1ABC9C;">午晚餐 隨餐飯後</div>
        ${renderSlotItems(mealSlot)}
      </div>
      <div class="a4-slot-col">
        <div class="a4-slot-head" style="color:#1F618D;">22:00 睡前放鬆</div>
        ${renderSlotItems(bedSlot)}
      </div>
    </div>
  `;

  // 卡片 4 視覺：看診溝通提醒標籤與重點產品清單
  const docRemindSet = new Set();
  [...purchased, ...wishlist].forEach(it => {
    const txt = `${it.category || ''} ${it.name || ''} ${it.active_summary || ''}`;
    if (/(魚油|藻油|EPA|DHA)/i.test(txt)) docRemindSet.add('魚油/EPA：手術拔牙或抗凝血西藥請告知醫師');
    if (/(鈣|鎂|鋅|鐵)/i.test(txt)) docRemindSet.add('礦物質：與抗生素/甲狀腺藥需間隔 2 小時');
    if (/(B群|維生素B)/i.test(txt)) docRemindSet.add('高單位B群：尿液偏黃屬核黃素正常代謝');
    if (/(葉黃素|維生素A|維生素D|維生素E)/i.test(txt)) docRemindSet.add('脂溶性成分：避免多罐複方長期超標囤積');
    if (/(益生菌)/i.test(txt)) docRemindSet.add('益生菌：與口服抗生素務必錯開 2 小時');
  });
  if (docRemindSet.size === 0) {
    docRemindSet.add('看診領取西藥時：建議出示大字看診卡並間隔 2 小時服用');
  }

  const card4VisualHtml = `
    <div class="a4-doc-badges">
      ${Array.from(docRemindSet).slice(0, 4).map(b => `<span class="a4-doc-badge">${escapeHtml(b)}</span>`).join('')}
    </div>
    <div style="font-size:0.68rem; color:#111827; margin-top:3px;">
      <strong>臨床盤點摘要：</strong>目前服用 ${purchased.length} 款 ＋ 考慮購入 ${wishlist.length} 款 → <strong>優化後建議保留 ${activeStack.length} 款</strong>
    </div>
  `;

  const questions = Array.isArray(narrative.interviewQuestions) ? narrative.interviewQuestions : [];
  const interviewHtml = questions.length > 0 ? `
    <div class="a4-interview-box">
      <strong>CLINICAL INTERVIEW PROMPTS｜使用者訪談追問：</strong>
      ${questions.map((q, idx) => `<span style="margin-right:0.85rem;">Q${idx + 1}. ${escapeHtml(q)}</span>`).join('')}
    </div>
  ` : '';

  const exceedCount = (analysis.dosageChecks || []).filter(d => d.status === 'exceed_ul').length;

  sheet.innerHTML = `
    <!-- 1. 極簡臨床頂部標題列 ＋ SVG Donut Gauge 評分儀表環 -->
    <header class="a4-header-banner">
      <div class="a4-header-main">
        <div class="a4-brand-row">
          <span>PUREPICK CLINICAL LAB REPORT｜跨品牌保健品去冗與安全劑量健檢</span>
          <span>• ${escapeHtml(dateStr)}</span>
        </div>
        <h2 class="a4-headline">${escapeHtml(narrative.headline || '跨品牌保健品配置與劑量安全健檢')}</h2>
        <div class="a4-subject-meta">
          <strong>受測對象：</strong>${escapeHtml(subjectName)}
          ${subjectNote ? ` ｜ <strong>生活與用藥背景：</strong>${escapeHtml(subjectNote)}` : ''}
        </div>
      </div>
      <div class="a4-donut-gauge" title="綜合配置評級 ${grade}">
        <svg viewBox="0 0 68 68">
          <circle cx="34" cy="34" r="${radius}" fill="none" stroke="#F3F4F6" stroke-width="5.5"></circle>
          <circle cx="34" cy="34" r="${radius}" fill="none" stroke="${gaugeColor}" stroke-width="5.5" stroke-linecap="round" stroke-dasharray="${circumference}" stroke-dashoffset="${dashOffset}"></circle>
        </svg>
        <div class="a4-donut-center">
          <span class="a4-grade-letter" style="color:${gaugeColor};">${grade}</span>
          <span class="a4-grade-caption">${gradeLabelMap[grade]}</span>
        </div>
      </div>
    </header>

    <!-- 2. AI 顧問執行摘要 ＋ Satoshi 前後月支出對比圖 -->
    <section class="a4-exec-strip">
      <div class="a4-exec-box">
        <strong>EXECUTIVE SUMMARY・AI 營養顧問總評</strong><br/>
        <span>${escapeHtml(narrative.executiveSummary || '')}</span>
      </div>
      <div class="a4-cost-compare-box">
        <div class="a4-cost-bar-row">
          <span class="a4-cost-bar-label">原月總支出</span>
          <div class="a4-cost-bar-track">
            <div class="a4-cost-bar-fill" style="width:100%; background:#9CA3AF;"></div>
          </div>
          <span class="a4-cost-val" style="color:#111827;">NT$ ${currentTotalMonthly}</span>
        </div>
        <div class="a4-cost-bar-row">
          <span class="a4-cost-bar-label" style="color:#0E6251;">優化後支出</span>
          <div class="a4-cost-bar-track">
            <div class="a4-cost-bar-fill" style="width:${optRatioPct}%; background:#1ABC9C;"></div>
          </div>
          <span class="a4-cost-val" style="color:#0E6251;">NT$ ${optimizedTotalMonthly}</span>
        </div>
        <div style="font-size:0.68rem; font-weight:800; color:#0E6251; text-align:right; margin-top:2px;">
          ${monthlySavings > 0 ? `每月精簡 NT$ ${monthlySavings}（預估年省 NT$ ${monthlySavings * 12}）` : '0 重複瓶罐浪費・預算配置精準'}
        </div>
      </div>
    </section>

    <!-- 3. 中央 2x2 臨床資訊圖表卡片（上方視覺圖表 ＋ 下方客製解說） -->
    <section class="a4-cards-grid">
      <!-- 卡片 1：重複購買與省錢去冗 -->
      <article class="a4-card">
        <div class="a4-card-head">
          <div class="a4-card-title">
            <span class="a4-card-num">01</span>
            <span>跨品牌重複購買與去冗比對</span>
          </div>
          <span class="a4-card-tag ${alerts.length > 0 ? 'tag-rose' : 'tag-teal'}">
            ${alerts.length > 0 ? `偵測到 ${alerts.length} 組重疊` : '無重複浪費'}
          </span>
        </div>
        <div class="a4-card-visual">
          ${card1VisualHtml}
        </div>
        <div class="a4-card-caption">
          <strong>去冗解析：</strong>${escapeHtml(narrative.redundancyNarrative || '')}
        </div>
      </article>

      <!-- 卡片 2：衛福部 DRIs 劑量與安全上限 -->
      <article class="a4-card">
        <div class="a4-card-head">
          <div class="a4-card-title">
            <span class="a4-card-num">02</span>
            <span>衛福部 DRIs 劑量與 UL 安全區間</span>
          </div>
          <span class="a4-card-tag ${exceedCount > 0 ? 'tag-rose' : 'tag-teal'}">
            ${exceedCount > 0 ? `${exceedCount} 項突破 UL` : '紅線為 UL 上限'}
          </span>
        </div>
        <div class="a4-card-visual">
          ${card2VisualHtml}
        </div>
        <div class="a4-card-caption">
          <strong>安全評估：</strong>${escapeHtml(narrative.dosageSafetyNarrative || '')}
        </div>
      </article>

      <!-- 卡片 3：早中晚最佳吸收時序 -->
      <article class="a4-card">
        <div class="a4-card-head">
          <div class="a4-card-title">
            <span class="a4-card-num">03</span>
            <span>早・中・晚最佳生物吸收時序</span>
          </div>
          <span class="a4-card-tag tag-blue">協同吸收・錯開拮抗</span>
        </div>
        <div class="a4-card-visual">
          ${card3VisualHtml}
        </div>
        <div class="a4-card-caption">
          <strong>服用建議：</strong>${escapeHtml(narrative.timingNarrative || '')}
        </div>
      </article>

      <!-- 卡片 4：門診溝通與具體行動 -->
      <article class="a4-card">
        <div class="a4-card-head">
          <div class="a4-card-title">
            <span class="a4-card-num">04</span>
            <span>門診看診提醒與優先調整行動</span>
          </div>
          <span class="a4-card-tag tag-teal">醫病安全對照</span>
        </div>
        <div class="a4-card-visual">
          ${card4VisualHtml}
        </div>
        <div class="a4-card-caption">
          <strong>行動方案：</strong>${escapeHtml(narrative.doctorAndActionNarrative || '')}
        </div>
      </article>
    </section>

    <!-- 4. 訪談追問引導與底部免責聲明 -->
    ${interviewHtml}
    <footer class="a4-footer">
      <span>STANDARDS: 衛福部國健署《國人膳食營養素參考攝取量 (DRIs) 第八版》每日建議量與上限攝取量 (UL)</span>
      <span>政大創創入門專案使用者訪談專用報告・僅供消費決策參考，非醫療診斷處方</span>
    </footer>
  `;
}
window.renderA4ReportSheet = renderA4ReportSheet;

// ========================================================
// 11. 家庭親友共管（父母 × 子女，最多 5 人）與長輩極簡大字模式
// ========================================================
const FAMILY_ROLE_LABELS = {
  caregiver: '子女／管理者',
  elder: '父母／長輩',
  minor: '學齡兒童'
};

const FAMILY_AGE_LABELS = {
  adult: '成人（19–49 歲）',
  senior: '熟齡長輩（50 歲以上）',
  child_4_6: '兒童 4–6 歲 DRIs',
  child_7_9: '學童 7–9 歲 DRIs',
  child_10_12: '高年級 10–12 歲 DRIs'
};

async function loadFamilyContext() {
  const realUid = getRealLineUserId();
  if (!realUid) {
    state.familyContext = { group: null, myMember: null, members: [], maxMembers: 5 };
    state.activeMemberId = null;
    state.elderPreviewMode = false;
    renderFamilySwitcherBar();
    renderFamilyManagementCard();
    return state.familyContext;
  }

  try {
    const res = await fetch(`/api/family/context?lineUserId=${encodeURIComponent(realUid)}&_t=${Date.now()}`, { cache: 'no-store' });
    const json = await res.json();
    if (json.success && json.data) {
      state.familyContext = json.data;
      const members = json.data.members || [];
      const myMember = json.data.myMember || null;

      if (myMember && myMember.role === 'elder') {
        state.activeMemberId = myMember.id;
        state.elderPreviewMode = false;
      } else if (members.length > 0) {
        const savedId = Number(localStorage.getItem('purepick_active_member_id') || 0);
        const stillValid = members.find(m => Number(m.id) === Number(state.activeMemberId || savedId));
        state.activeMemberId = stillValid ? stillValid.id : (myMember ? myMember.id : members[0].id);
      } else {
        state.activeMemberId = null;
      }
    }
  } catch (err) {
    console.error('載入家庭共管狀態失敗:', err);
  }

  applyRoleExperienceUI();
  renderFamilySwitcherBar();
  renderFamilyManagementCard();
  return state.familyContext;
}
window.loadFamilyContext = loadFamilyContext;

function applyRoleExperienceUI() {
  const isElder = isElderSimpleModeActive();
  document.body.classList.toggle('elder-mode-active', isElder);
  if (isElder && !['view-elder-home', 'view-settings'].includes(state.activeView)) {
    switchView('view-elder-home');
  } else if (isElder && state.activeView === 'view-elder-home') {
    renderElderHomeView();
  }
}

async function selectFamilyMember(memberId, targetView = null) {
  const members = state.familyContext?.members || [];
  const target = members.find(m => Number(m.id) === Number(memberId));
  if (!target) return;

  state.activeMemberId = target.id;
  state.elderPreviewMode = false;
  localStorage.setItem('purepick_active_member_id', String(target.id));

  await loadBootstrapData(true);
  applyRoleExperienceUI();
  renderFamilySwitcherBar();
  renderFamilyManagementCard();
  renderLineReminderCard();

  if (targetView) {
    switchView(targetView);
  } else if (state.activeView === 'view-wishlist') {
    renderWishlistView();
  } else if (state.activeView === 'view-calendar') {
    renderCalendarView();
  } else if (state.activeView === 'view-finder') {
    renderCatalog();
  }

  const roleText = FAMILY_ROLE_LABELS[target.role] || '';
  showToast(target.isMe ? '已切回您自己的個人保健櫃' : `已切換遠端代管【${target.displayName}（${roleText}）】`);
}
window.selectFamilyMember = selectFamilyMember;

async function previewElderModeForMember(memberId) {
  const members = state.familyContext?.members || [];
  const target = members.find(m => Number(m.id) === Number(memberId));
  if (!target) return;

  state.activeMemberId = target.id;
  state.elderPreviewMode = true;
  localStorage.setItem('purepick_active_member_id', String(target.id));
  await loadBootstrapData(true);
  applyRoleExperienceUI();
  renderFamilySwitcherBar();
  switchView('view-elder-home');
  showToast(`已進入「${target.displayName}」長輩極簡大字模式預覽`);
}
window.previewElderModeForMember = previewElderModeForMember;

async function exitElderPreviewMode() {
  state.elderPreviewMode = false;
  const myMember = state.familyContext?.myMember;
  if (myMember) {
    state.activeMemberId = myMember.id;
    localStorage.setItem('purepick_active_member_id', String(myMember.id));
  }
  await loadBootstrapData(true);
  applyRoleExperienceUI();
  renderFamilySwitcherBar();
  switchView('view-settings');
  showToast('已結束長輩模式預覽，回到子女管理者介面');
}
window.exitElderPreviewMode = exitElderPreviewMode;

function renderFamilySwitcherBar() {
  const bar = document.getElementById('family-switcher-bar');
  const pillsEl = document.getElementById('family-switcher-pills');
  const bannerEl = document.getElementById('family-managing-banner');
  if (!bar || !pillsEl || !bannerEl) return;

  const ctx = state.familyContext || {};
  const members = ctx.members || [];
  const myRole = ctx.myMember?.role || '';

  if (isElderSimpleModeActive() || myRole !== 'caregiver' || members.length < 2) {
    bar.style.display = 'none';
    return;
  }

  bar.style.display = 'block';
  const active = getActiveProfileMember();

  pillsEl.innerHTML = members.map(m => {
    const isAct = active && Number(active.id) === Number(m.id);
    const icon = m.role === 'elder' ? '👴' : (m.role === 'minor' ? '👶' : '👤');
    const roleShort = m.role === 'elder' ? '長輩' : (m.role === 'minor' ? '兒童' : (m.isMe ? '本人' : '子女'));
    const hasPendingReview = m.role === 'elder' && Number(m.wishlistCount || 0) > 0;
    return `
      <button type="button" class="family-pill ${isAct ? 'active' : ''}" onclick="selectFamilyMember(${m.id})">
        <span>${icon} ${escapeHtml(m.displayName)}</span>
        <span class="family-pill-badge">${roleShort}</span>
        ${hasPendingReview ? '<span class="family-pill-dot" title="長輩拍了想買的保健品待您把關"></span>' : ''}
      </button>
    `;
  }).join('');

  if (active && !active.isMe) {
    const ageLabel = FAMILY_AGE_LABELS[active.ageGroup] || '';
    const extraNotice = active.role === 'elder' && Number(active.wishlistCount || 0) > 0
      ? `・📸 有 ${active.wishlistCount} 款「買前拍一下」待把關`
      : '';
    bannerEl.style.display = 'flex';
    bannerEl.innerHTML = `
      <div>
        正在遠端代管 <strong>【${escapeHtml(active.displayName)}】</strong>（${FAMILY_ROLE_LABELS[active.role] || ''}・${ageLabel}）${extraNotice}
      </div>
      <div class="family-managing-actions">
        ${active.role === 'elder' ? `<button type="button" class="btn btn-sm btn-outline" onclick="previewElderModeForMember(${active.id})">預覽長輩畫面</button>` : ''}
        ${active.cardUrl ? `<button type="button" class="btn btn-sm btn-outline" onclick="copyMemberCardUrl(${active.id})">複製看診卡連結</button>` : ''}
        <button type="button" class="btn btn-sm btn-primary" onclick="selectFamilyMember(${ctx.myMember ? ctx.myMember.id : members[0].id})">切回本人</button>
      </div>
    `;
  } else {
    bannerEl.style.display = 'none';
  }
}
window.renderFamilySwitcherBar = renderFamilySwitcherBar;

function syncFamilyRoleAgeDefault() {
  const roleEl = document.getElementById('family-new-role');
  const ageEl = document.getElementById('family-new-age');
  if (!roleEl || !ageEl) return;
  if (roleEl.value === 'elder') ageEl.value = 'senior';
  else if (roleEl.value === 'minor') ageEl.value = 'child_7_9';
  else ageEl.value = 'adult';
}
window.syncFamilyRoleAgeDefault = syncFamilyRoleAgeDefault;

function renderFamilyManagementCard() {
  const body = document.getElementById('family-management-body');
  const pill = document.getElementById('family-count-pill');
  if (!body) return;

  const isLoggedIn = !!getRealLineUserId();
  const ctx = state.familyContext || {};
  const members = ctx.members || [];
  const maxMembers = ctx.maxMembers || 5;
  const myMember = ctx.myMember || null;
  const active = getActiveProfileMember();

  if (pill) {
    if (!isLoggedIn || members.length === 0) {
      pill.textContent = '尚未建立';
      pill.classList.remove('is-active');
    } else {
      pill.textContent = `${members.length} / ${maxMembers} 人共管中`;
      pill.classList.add('is-active');
    }
  }

  if (!isLoggedIn) {
    body.innerHTML = `
      <div class="reminder-login-gate">
        <p>請先以 LINE 登入帳號，即可建立「父母 × 子女」家庭共管群組（最多 5 人），並傳送專屬 LINE 邀請連結讓爸媽一鍵加入。</p>
        <div style="display:flex; gap:0.55rem; flex-wrap:wrap; align-items:center;">
          <button type="button" class="btn-line-auth" style="height:36px; padding:0 1rem; font-size:0.84rem;" onclick="startLineLogin()">
            <svg class="line-svg" viewBox="0 0 24 24" fill="currentColor"><path d="M19.365 9.863c.349.008.7.037 1.05.088C19.742 5.068 15.655 1.5 10.75 1.5 5.365 1.5 1 5.253 1 9.883c0 4.148 3.518 7.608 8.274 8.261.322.07.76.216.87.496.1.253.065.65.032.906l-.14 1.144c-.043.344-.2 1.346 1.18.734 1.38-.612 7.457-4.39 10.177-7.518.238-.273.456-.554.654-.84a8.92 8.92 0 0 0-2.682-3.203z"/></svg>
            <span>LINE 登入啟用家庭共管</span>
          </button>
        </div>
      </div>
      <div class="family-join-strip">
        <span style="font-size:0.84rem; font-weight:700;">收到子女傳來的 6 碼家庭邀請碼？</span>
        <div class="family-join-input-row">
          <input type="text" id="family-join-code-input" maxlength="8" placeholder="例：A7K9P2" />
          <button type="button" class="btn btn-sm btn-primary" onclick="handleJoinByCodeInput()">以 LINE 加入家庭</button>
        </div>
      </div>
    `;
    return;
  }

  // 若登入者是長輩身份（或正在預覽長輩模式）
  if (myMember && myMember.role === 'elder') {
    const cgNames = (ctx.group?.caregiverNames || []).join('、') || '子女';
    body.innerHTML = `
      <div class="family-member-card is-selected">
        <div class="family-member-top">
          <div class="family-member-name">
            <span>👴 ${escapeHtml(myMember.displayName)}</span>
            <span class="family-role-badge role-elder">父母／長輩模式</span>
          </div>
          <span class="family-bind-tag bound">已綁定 LINE</span>
        </div>
        <p style="font-size:0.9rem; margin:0; line-height:1.55;">
          您已加入「<strong>${escapeHtml(ctx.group?.name || '家庭共管')}</strong>」，目前由子女（<strong>${escapeHtml(cgNames)}</strong>）遠端協助維護保健品清單與劑量把關，系統已開啟防誤刪保護與大字極簡介面。
        </p>
        <div class="family-member-actions">
          <button type="button" class="btn btn-sm btn-primary" onclick="switchView('view-elder-home')">回到長輩大字首頁</button>
          <button type="button" class="btn btn-sm btn-outline" onclick="openDoctorFullscreenModal()">開啟 20 秒看診卡</button>
        </div>
      </div>
    `;
    return;
  }

  // 子女／管理者視角
  const memberCardsHtml = members.length > 0
    ? `<div class="family-member-grid">
        ${members.map(m => {
          const isSelected = active && Number(active.id) === Number(m.id);
          const roleLabel = FAMILY_ROLE_LABELS[m.role] || m.role;
          const ageLabel = FAMILY_AGE_LABELS[m.ageGroup] || '成人標準';
          const bindHtml = m.role === 'minor'
            ? `<span class="family-bind-tag bound">父母代管（免 LINE）</span>`
            : (m.isBoundLine
              ? `<span class="family-bind-tag bound">已綁定 LINE</span>`
              : `<span class="family-bind-tag pending">待點 LINE 邀請綁定</span>`);
          const pendingAlert = (m.role === 'elder' && Number(m.wishlistCount || 0) > 0)
            ? `<div style="font-size:0.8rem; font-weight:800; color:#BE123C;">📸 有 ${m.wishlistCount} 款「買前拍一下」等待您至分析頁把關</div>`
            : '';
          const lowStockAlert = Number(m.lowStockCount || 0) > 0
            ? `<div style="font-size:0.8rem; font-weight:800; color:#B45309;">🔔 有 ${m.lowStockCount} 款保健品剩餘 7 天內需補貨</div>`
            : '';

          return `
            <div class="family-member-card ${isSelected ? 'is-selected' : ''}">
              <div class="family-member-top">
                <div class="family-member-name">
                  <span>${escapeHtml(m.displayName)}${m.isMe ? '（本人）' : ''}</span>
                  <span class="family-role-badge role-${m.role}">${roleLabel}</span>
                </div>
                ${bindHtml}
              </div>
              <div class="family-member-meta">
                <span>標準：${ageLabel}</span>
                <span>已購：${m.purchasedCount} 款</span>
                <span>考慮／待把關：${m.wishlistCount} 款</span>
              </div>
              ${pendingAlert}
              ${lowStockAlert}
              <div class="family-member-actions">
                <button type="button" class="btn btn-sm ${isSelected ? 'btn-primary' : 'btn-outline'}" onclick="selectFamilyMember(${m.id}, 'view-wishlist')">
                  ${isSelected ? '目前管理中' : '切換代管'}
                </button>
                ${m.role !== 'minor' && !m.isBoundLine ? `<button type="button" class="btn btn-sm btn-outline" onclick="shareMemberLineInvite(${m.id})">用 LINE 邀請加入</button>` : ''}
                ${m.cardUrl ? `<button type="button" class="btn btn-sm btn-outline" onclick="shareMemberCardViaLine(${m.id})">傳看診卡連結</button>` : ''}
                ${m.role === 'elder' ? `<button type="button" class="btn btn-sm btn-outline" onclick="previewElderModeForMember(${m.id})">預覽長輩畫面</button>` : ''}
                ${!m.isOwner && !m.isMe ? `<button type="button" class="btn btn-sm btn-outline" onclick="deleteFamilyMember(${m.id}, '${escapeHtml(m.displayName)}')">移除</button>` : ''}
              </div>
              ${m.role !== 'minor' && !m.isBoundLine && m.inviteCode ? `
                <div style="font-size:0.76rem; color:var(--text-muted);">
                  專屬邀請碼：<strong>${escapeHtml(m.inviteCode)}</strong>（對方於 LINE 點邀請連結即可自動綁定）
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>`
    : `<div style="font-size:0.86rem; color:var(--text-muted); line-height:1.55;">
         尚未加入家庭成員。在下方新增「爸爸」「媽媽」或「小孩」後，系統會自動產生專屬 <strong>LINE 邀請連結</strong>（讓爸媽點擊綁定並自動切換大字極簡模式）與<strong>免登入即時同步看診卡網址</strong>。
       </div>`;

  const canAddMore = members.length < maxMembers;
  const addFormHtml = canAddMore
    ? `<form class="family-add-box" onsubmit="handleAddFamilyMember(event)">
         <div class="family-add-title">＋ 新增家庭成員（剩餘 ${Math.max(0, maxMembers - Math.max(1, members.length))} 個名額，含本人最多 5 人）</div>
         <div class="family-add-grid">
           <div class="family-add-field">
             <label for="family-new-name">成員稱呼</label>
             <input type="text" id="family-new-name" maxlength="20" placeholder="例：爸爸、媽媽、小寶" required />
           </div>
           <div class="family-add-field">
             <label for="family-new-role">身份角色（決定功能權限）</label>
             <select id="family-new-role" onchange="syncFamilyRoleAgeDefault()">
               <option value="elder">父母／長輩（大字極簡＋防誤刪）</option>
               <option value="caregiver">子女／共同照顧者（可代管全家）</option>
               <option value="minor">學齡兒童（套用兒童 DRIs 安全上限）</option>
             </select>
           </div>
           <div class="family-add-field">
             <label for="family-new-age">衛福部 DRIs 年齡上限</label>
             <select id="family-new-age">
               <option value="senior" selected>熟齡長輩（50 歲以上）</option>
               <option value="adult">成人（19–49 歲）</option>
               <option value="child_4_6">兒童（4–6 歲嚴格上限）</option>
               <option value="child_7_9">學童（7–9 歲嚴格上限）</option>
               <option value="child_10_12">高年級（10–12 歲上限）</option>
             </select>
           </div>
           <button type="submit" class="btn btn-primary" style="height:38px;">加入成員</button>
         </div>
       </form>`
    : `<div class="family-managing-banner">已達家庭共管上限（5 / 5 人）。若需調整成員，可先移除不再需要共管的檔案。</div>`;

  const joinStripHtml = members.length === 0
    ? `<div class="family-join-strip">
         <span style="font-size:0.84rem; font-weight:700;">或是輸入家人給的 6 碼邀請碼，加入現有家庭群組：</span>
         <div class="family-join-input-row">
           <input type="text" id="family-join-code-input" maxlength="8" placeholder="例：A7K9P2" />
           <button type="button" class="btn btn-sm btn-outline" onclick="handleJoinByCodeInput()">輸入加入</button>
         </div>
       </div>`
    : '';

  body.innerHTML = `${memberCardsHtml}${addFormHtml}${joinStripHtml}`;
}
window.renderFamilyManagementCard = renderFamilyManagementCard;

async function handleAddFamilyMember(event) {
  event.preventDefault();
  const ownerUid = getRealLineUserId();
  if (!ownerUid) {
    showToast('請先使用 LINE 登入帳號');
    return;
  }
  const nameInput = document.getElementById('family-new-name');
  const roleInput = document.getElementById('family-new-role');
  const ageInput = document.getElementById('family-new-age');
  const displayName = (nameInput?.value || '').trim();
  if (!displayName) {
    showToast('請輸入成員稱呼（例如：爸爸、媽媽）');
    return;
  }

  try {
    const res = await fetch('/api/family/members', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ownerLineUserId: ownerUid,
        ownerDisplayName: state.currentUser?.displayName || '本人',
        displayName,
        role: roleInput?.value || 'elder',
        ageGroup: ageInput?.value || 'senior'
      })
    });
    const json = await res.json();
    if (!json.success) {
      showToast(json.message || '新增成員失敗');
      return;
    }
    state.familyContext = {
      group: json.data.group,
      myMember: json.data.myMember,
      members: json.data.members,
      maxMembers: json.data.maxMembers
    };
    if (nameInput) nameInput.value = '';
    renderFamilySwitcherBar();
    renderFamilyManagementCard();
    showToast(json.message || `已新增「${displayName}」！`, { duration: 4200 });
  } catch (err) {
    showToast('新增家庭成員時發生錯誤');
  }
}
window.handleAddFamilyMember = handleAddFamilyMember;

async function deleteFamilyMember(memberId, memberName) {
  if (!confirm(`確定要從家庭共管群組移除「${memberName}」嗎？`)) return;
  const actorUid = getRealLineUserId();
  try {
    const res = await fetch(`/api/family/members/${memberId}?actorLineUserId=${encodeURIComponent(actorUid)}`, {
      method: 'DELETE'
    });
    const json = await res.json();
    if (!json.success) {
      showToast(json.message || '移除失敗');
      return;
    }
    if (Number(state.activeMemberId) === Number(memberId)) {
      state.activeMemberId = json.data?.myMember?.id || null;
      localStorage.removeItem('purepick_active_member_id');
    }
    await loadFamilyContext();
    await loadBootstrapData(true);
    showToast(json.message || '已移除成員');
  } catch (err) {
    showToast('移除成員失敗');
  }
}
window.deleteFamilyMember = deleteFamilyMember;

function copyTextFallback(text, successMsg) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast(successMsg)).catch(() => {
      window.prompt('請複製以下連結：', text);
    });
  } else {
    window.prompt('請複製以下連結：', text);
  }
}

function shareMemberLineInvite(memberId) {
  const m = (state.familyContext?.members || []).find(x => Number(x.id) === Number(memberId));
  if (!m || !m.inviteUrl) return;
  const sender = state.currentUser?.displayName || '家人';
  const roleHint = m.role === 'elder'
    ? '點開後會直接切換成超大字長輩模式，幫您整理每天要吃的保健品與 20 秒看診卡，不用學複雜操作！'
    : '點開即可一起協助照護家中長輩的保健品清單與看診卡！';
  const msg = `【PurePick 家庭共管邀請】\n${sender} 邀請您以「${m.displayName}」身份加入家庭保健共管：\n${roleHint}\n\n👉 請點此連結並用 LINE 一鍵加入：\n${m.inviteUrl}\n（或手動輸入邀請碼：${m.inviteCode}）`;

  copyTextFallback(m.inviteUrl, `已複製「${m.displayName}」的邀請連結，同時為您開啟 LINE 傳送視窗！`);
  const lineShareUrl = `https://line.me/R/msg/text/?${encodeURIComponent(msg)}`;
  window.open(lineShareUrl, '_blank', 'noopener,noreferrer');
}
window.shareMemberLineInvite = shareMemberLineInvite;

function copyMemberCardUrl(memberId) {
  const m = (state.familyContext?.members || []).find(x => Number(x.id) === Number(memberId));
  if (!m || !m.cardUrl) return;
  copyTextFallback(m.cardUrl, `已複製「${m.displayName}」免登入即時同步看診卡網址！`);
}
window.copyMemberCardUrl = copyMemberCardUrl;

function shareMemberCardViaLine(memberId) {
  const m = (state.familyContext?.members || []).find(x => Number(x.id) === Number(memberId));
  if (!m || !m.cardUrl) return;
  const msg = `【${m.displayName} 的 20 秒大字看診卡｜PurePick】\n看醫生時直接點開這條網址給醫師看，不用登入也會自動同步最新保健品清單：\n${m.cardUrl}`;
  copyTextFallback(m.cardUrl, `已複製「${m.displayName}」看診卡網址，並開啟 LINE 傳送！`);
  window.open(`https://line.me/R/msg/text/?${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
}
window.shareMemberCardViaLine = shareMemberCardViaLine;

function startLineLoginWithInvite(inviteCode) {
  const clean = String(inviteCode || '').trim().toUpperCase();
  if (clean) {
    try { sessionStorage.setItem('purepick_pending_invite', clean); } catch (e) {}
    window.location.href = `/auth/line?invite=${encodeURIComponent(clean)}`;
  } else {
    startLineLogin();
  }
}
window.startLineLoginWithInvite = startLineLoginWithInvite;

async function handleJoinByCodeInput() {
  const input = document.getElementById('family-join-code-input');
  const code = (input?.value || '').trim().toUpperCase();
  if (!code) {
    showToast('請先輸入 6 碼家庭邀請碼');
    return;
  }
  await openFamilyInviteModal(code);
}
window.handleJoinByCodeInput = handleJoinByCodeInput;

async function openFamilyInviteModal(inviteCode) {
  const modal = document.getElementById('family-invite-modal');
  const body = document.getElementById('family-invite-body');
  if (!modal || !body) return;

  const cleanCode = String(inviteCode || '').trim().toUpperCase();
  body.innerHTML = '<p style="text-align:center; padding:1.2rem;">正在讀取家庭邀請資訊...</p>';
  modal.style.display = 'flex';

  try {
    const res = await fetch(`/api/family/invite/${encodeURIComponent(cleanCode)}`);
    const json = await res.json();
    if (!json.success || !json.data) {
      body.innerHTML = `
        <div style="text-align:center; padding:0.75rem 0;">
          <p style="font-size:1rem; font-weight:800; color:#BE123C; margin-bottom:0.85rem;">${escapeHtml(json.message || '邀請碼無效或已過期')}</p>
          <button type="button" class="btn btn-outline" onclick="closeFamilyInviteModal()">關閉</button>
        </div>
      `;
      state.pendingInviteCode = '';
      try { sessionStorage.removeItem('purepick_pending_invite'); } catch (e) {}
      return;
    }

    const info = json.data;
    const roleLabel = FAMILY_ROLE_LABELS[info.role] || info.role;
    const isLoggedIn = !!getRealLineUserId();
    const roleDesc = info.role === 'elder'
      ? '加入後會自動切換為「長輩大字極簡首頁」：隨時出示 20 秒大字看診卡、點一下完成每日服用打卡、買新保健品前拍一下請子女幫忙把關！'
      : '加入後您將成為家庭共同照顧者，可協助維護長輩的保健品清單、確認成分不重複超標。';

    body.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:0.9rem;">
        <div style="padding:1rem; border-radius:0.95rem; background:var(--bg-subtle); border:1.5px solid var(--border-strong);">
          <div style="font-size:1.15rem; font-weight:900; margin-bottom:0.35rem;">
            ${escapeHtml(info.inviterName)} 邀請您加入「${escapeHtml(info.groupName)}」
          </div>
          <div style="font-size:0.95rem; font-weight:700; margin-bottom:0.45rem;">
            指派檔案：<strong>${escapeHtml(info.memberName)}</strong>（身份：${escapeHtml(roleLabel)}）
          </div>
          <p style="font-size:0.9rem; line-height:1.55; margin:0; color:var(--text-muted);">${roleDesc}</p>
        </div>
        ${isLoggedIn
          ? `<button type="button" class="btn btn-primary btn-block" style="height:46px; font-size:1.02rem;" onclick="submitJoinFamilyByCode('${escapeHtml(info.inviteCode)}')">
               確認以目前 LINE 帳號加入（${escapeHtml(state.currentUser?.displayName || '已登入')}）
             </button>`
          : `<button type="button" class="btn-line-auth" style="width:100%; justify-content:center; height:48px; font-size:1.02rem;" onclick="startLineLoginWithInvite('${escapeHtml(info.inviteCode)}')">
               <svg class="line-svg" viewBox="0 0 24 24" fill="currentColor"><path d="M19.365 9.863c.349.008.7.037 1.05.088C19.742 5.068 15.655 1.5 10.75 1.5 5.365 1.5 1 5.253 1 9.883c0 4.148 3.518 7.608 8.274 8.261.322.07.76.216.87.496.1.253.065.65.032.906l-.14 1.144c-.043.344-.2 1.346 1.18.734 1.38-.612 7.457-4.39 10.177-7.518.238-.273.456-.554.654-.84a8.92 8.92 0 0 0-2.682-3.203z"/></svg>
               <span>使用 LINE 帳號一鍵加入家庭</span>
             </button>`
        }
        <button type="button" class="btn btn-outline btn-block" onclick="closeFamilyInviteModal()">稍後再說</button>
      </div>
    `;
  } catch (err) {
    body.innerHTML = '<p style="text-align:center; color:#BE123C;">無法載入邀請資訊，請稍後再試。</p>';
  }
}
window.openFamilyInviteModal = openFamilyInviteModal;

function closeFamilyInviteModal() {
  const modal = document.getElementById('family-invite-modal');
  if (modal) modal.style.display = 'none';
  state.pendingInviteCode = '';
  try { sessionStorage.removeItem('purepick_pending_invite'); } catch (e) {}
}
window.closeFamilyInviteModal = closeFamilyInviteModal;

async function submitJoinFamilyByCode(inviteCode, silentIfBound = false) {
  const uid = getRealLineUserId();
  if (!uid) {
    startLineLoginWithInvite(inviteCode);
    return;
  }
  try {
    const res = await fetch('/api/family/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inviteCode,
        lineUserId: uid,
        displayName: state.currentUser?.displayName || '家庭成員'
      })
    });
    const json = await res.json();
    closeFamilyInviteModal();
    if (!json.success) {
      if (!silentIfBound) showToast(json.message || '加入家庭失敗');
      return;
    }
    await loadFamilyContext();
    await loadBootstrapData(true);
    applyRoleExperienceUI();
    if (isElderSimpleModeActive()) {
      switchView('view-elder-home');
    } else {
      switchView('view-settings');
    }
    showToast(json.message || '已成功加入家庭共管！', { duration: 4800 });
  } catch (err) {
    showToast('加入家庭時發生錯誤，請稍後再試');
  }
}
window.submitJoinFamilyByCode = submitJoinFamilyByCode;

// ==================== 長輩極簡大字首頁渲染與互動 ====================
function renderElderHomeView() {
  const root = document.getElementById('elder-home-root');
  if (!root) return;

  const active = getActiveProfileMember();
  const displayName = active?.displayName || state.currentUser?.displayName || '長輩';
  const caregivers = (state.familyContext?.group?.caregiverNames || []).join('、') || '家人';
  const todayStr = formatDateStr(new Date());
  const todayLog = state.calendarLogs[todayStr] || { takenIds: [], isSickMode: false };
  const takenSet = new Set((todayLog.takenIds || []).map(Number));
  const isSick = !!todayLog.isSickMode;
  const purchased = state.purchased || [];
  const pendingCount = (state.wishlist || []).length;

  const previewExitBtn = state.elderPreviewMode
    ? `<button type="button" class="btn btn-sm" style="background:#FFFFFF; color:#0E6251; font-weight:800;" onclick="exitElderPreviewMode()">結束長輩預覽・回子女端</button>`
    : '';

  const listHtml = purchased.length === 0
    ? `<div style="text-align:center; padding:1.6rem 1rem; font-size:1.05rem; font-weight:700; color:var(--text-muted);">
         目前子女尚未幫您建立日常保健品清單。<br>待子女於手機建檔後，這裡會自動同步顯示每天要吃的保健品！
       </div>`
    : `<div class="elder-supp-list">
         ${purchased.map(item => {
           const isTaken = takenSet.has(Number(item.id));
           return `
             <div class="elder-supp-row ${isTaken ? 'is-taken' : ''}" onclick="toggleElderTodayItem(${item.id})" role="button" tabindex="0">
               <div class="elder-supp-info">
                 <span class="elder-supp-timing">⏰ ${escapeHtml(item.intake_time || item.recommended_timing || '隨餐/飯後')}</span>
                 <span class="elder-supp-name">${escapeHtml(item.brand)}｜${escapeHtml(item.name)}</span>
                 <span class="elder-supp-dose">每日 ${Number(item.daily_units || 1)} 份・${escapeHtml(item.dosage_form || '保健品')}</span>
               </div>
               <div class="elder-check-pill">${isTaken ? '✅ 已吃完成' : '點一下打卡'}</div>
             </div>
           `;
         }).join('')}
       </div>`;

  const pendingBanner = pendingCount > 0
    ? `<div class="elder-pending-strip">
         📸 您已拍下 <strong>${pendingCount} 款</strong>想買的保健品送給「${escapeHtml(caregivers)}」幫忙把關，確認不重複超標後就會幫您更新清單！
       </div>`
    : '';

  root.innerHTML = `
    <div class="elder-hero-banner">
      <div class="elder-hero-top">
        <h1>${escapeHtml(displayName)} 您好！</h1>
        ${previewExitBtn}
      </div>
      <p>今天是 ${todayStr}｜由 ${escapeHtml(caregivers)} 遠端維護清單（防誤刪保護中）</p>
    </div>

    <div class="elder-big-actions">
      <button type="button" class="elder-big-btn is-doctor" onclick="openDoctorFullscreenModal()">
        <span class="elder-big-btn-title">🏥 20 秒大字看診卡</span>
        <span class="elder-big-btn-sub">看醫生、領慢箋時按這裡，全螢幕超大字直接給醫師核對</span>
      </button>

      <button type="button" class="elder-big-btn is-scan" onclick="openElderScanCheck()">
        <span class="elder-big-btn-title">📸 買前拍一下</span>
        <span class="elder-big-btn-sub">藥局或朋友推薦新保健品？拍張照讓子女幫忙檢查會不會重複超標</span>
      </button>
    </div>

    ${pendingBanner}

    <div class="elder-today-card">
      <div class="elder-today-head">
        <h2>💊 今日該吃保健品（${takenSet.size} / ${purchased.length}）</h2>
        <button type="button" class="elder-sick-btn ${isSick ? 'active' : ''}" onclick="toggleElderSickMode()">
          ${isSick ? '🤒 今日生病暫停中（點此恢復）' : '🤒 今天吃西藥／不舒服暫停'}
        </button>
      </div>
      ${isSick
        ? `<div class="family-managing-banner" style="margin-bottom:0.85rem; font-size:1rem;">已開啟「今日暫停服用模式」，系統今日不會發送 LINE 催促推播，請安心休養！</div>`
        : ''}
      ${listHtml}
    </div>
  `;
}
window.renderElderHomeView = renderElderHomeView;

async function toggleElderTodayItem(suppId) {
  const todayStr = formatDateStr(new Date());
  const cur = state.calendarLogs[todayStr] || {
    dateStr: todayStr,
    takenIds: [],
    energyLevel: '',
    digestionStatus: '',
    sleepEyeStatus: '',
    eyeStatus: '',
    note: '',
    isSickMode: false
  };
  const nextSet = new Set((cur.takenIds || []).map(Number));
  const numId = Number(suppId);
  if (nextSet.has(numId)) nextSet.delete(numId);
  else nextSet.add(numId);

  const nextLog = { ...cur, takenIds: Array.from(nextSet) };
  state.calendarLogs[todayStr] = nextLog;
  renderElderHomeView();

  try {
    await fetch('/api/calendar/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateStr: todayStr,
        takenIds: nextLog.takenIds,
        energyLevel: nextLog.energyLevel || '',
        digestionStatus: nextLog.digestionStatus || '',
        sleepEyeStatus: nextLog.sleepEyeStatus || '',
        eyeStatus: nextLog.eyeStatus || '',
        note: nextLog.note || '',
        isSickMode: !!nextLog.isSickMode,
        updatedBy: getActiveProfileDisplayName(),
        lineUserId: getActiveLineUserId()
      })
    });
    saveLoggedInUserStateToLocal();
  } catch (e) {
    showToast('同步打卡紀錄失敗，請檢查網路連線');
  }
}
window.toggleElderTodayItem = toggleElderTodayItem;

async function toggleElderSickMode() {
  const todayStr = formatDateStr(new Date());
  const cur = state.calendarLogs[todayStr] || {
    dateStr: todayStr,
    takenIds: [],
    energyLevel: '',
    digestionStatus: '',
    sleepEyeStatus: '',
    eyeStatus: '',
    note: '',
    isSickMode: false
  };
  const nextSick = !cur.isSickMode;
  const nextLog = { ...cur, isSickMode: nextSick };
  state.calendarLogs[todayStr] = nextLog;
  renderElderHomeView();

  try {
    await fetch('/api/calendar/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dateStr: todayStr,
        takenIds: nextLog.takenIds,
        energyLevel: nextLog.energyLevel || '',
        digestionStatus: nextLog.digestionStatus || '',
        sleepEyeStatus: nextLog.sleepEyeStatus || '',
        eyeStatus: nextLog.eyeStatus || '',
        note: nextLog.note || '',
        isSickMode: nextSick,
        updatedBy: getActiveProfileDisplayName(),
        lineUserId: getActiveLineUserId()
      })
    });
    saveLoggedInUserStateToLocal();
    showToast(nextSick ? '已開啟今日休養暫停模式，不會發送提醒推播！' : '已恢復今日正常保健提醒');
  } catch (e) {
    showToast('更新狀態失敗，請稍後再試');
  }
}
window.toggleElderSickMode = toggleElderSickMode;

function openElderScanCheck() {
  state.elderScanMode = true;
  openAddSupplementModal();
  const targetSel = document.getElementById('new-supp-target-list');
  if (targetSel) targetSel.value = 'wishlist';
  showToast('請直接拍下瓶身成分表，AI 辨識儲存後會自動通知子女幫您檢查！', { duration: 4500 });
}
window.openElderScanCheck = openElderScanCheck;





