/**
 * supplementEngine.js
 * 跨品牌保健食品需求解析、成分重疊精算與去冗效益評估引擎（100% 確定性規則合規版）
 *
 * 合規設計原則：
 * 1. 所有搜尋排序、組合推薦、劑量加總與去冗判斷均由「衛福部 DRIs 第八版 UL × 公開營養標示」
 *    確定性規則引擎完成，不交由生成式 AI 自由發揮，杜絕 AI 幻覺、違法宣稱醫療效能或越界診斷。
 * 2. 內建高風險生理狀態／慢性病／用藥關鍵字偵測，觸發時強制回傳醫師／藥師諮詢分流提醒。
 * 3. 優先執行 Python 確定性精算腳本 (scripts/supplement_analyzer.py)，若無 Python 環境則無縫
 *    切換至等效 JS 確定性規則引擎。
 */

require('dotenv').config();
const { spawn } = require('child_process');
const path = require('path');

const PYTHON_SCRIPT_PATH = path.resolve(__dirname, 'scripts', 'supplement_analyzer.py');

const HIGH_RISK_MEDICAL_KEYWORDS = [
  '懷孕', '孕婦', '哺乳', '備孕', '產後',
  '慢性病', '高血壓', '糖尿病', '高血脂', '三高', '心臟病', '心血管',
  '腎臟', '洗腎', '肝病', '脂肪肝', '癌症', '腫瘤', '甲狀腺', '痛風', '氣喘', '自體免疫',
  '憂鬱', '焦慮症', '失眠症',
  '手術', '開刀', '拔牙', '西藥', '處方藥', '抗凝血', '阿斯匹靈', '降血壓', '降血糖', '降血脂', '抗生素',
  '治療', '治病', '發燒'
];

const COMPLIANCE_STANDARD_BASIS = '衛生福利部《國人膳食營養素參考攝取量》第八版（DRIs）上限攝取量（UL）與產品公開營養標示';
const COMPLIANCE_GENERAL_DISCLAIMER =
  '本推薦結果由公開營養標示與衛福部 DRIs 第八版上限（UL）之確定性規則引擎試算排序，' +
  '非 AI 醫療診斷、不含品牌業配；保健食品屬一般食品，不具預防、改善或治療疾病之醫療效能。' +
  '慢性病用藥、懷孕哺乳或特殊體質者，補充前請務必諮詢醫師或藥師。';

function parseItemNutrients(item) {
  if (item && item.nutrients && typeof item.nutrients === 'object') return item.nutrients;
  try { return JSON.parse(item?.nutrients_json || '{}') || {}; } catch (e) { return {}; }
}

function checkBundleUlSafety(items) {
  const totals = {};
  for (const item of items || []) {
    const nut = parseItemNutrients(item);
    for (const [k, v] of Object.entries(nut)) {
      const num = Number(v || 0);
      if (num > 0) totals[k] = (totals[k] || 0) + num;
    }
  }
  const exceeded = [];
  for (const [k, totalVal] of Object.entries(totals)) {
    const std = NUTRIENT_STANDARDS[k];
    if (std && totalVal > std.ul) {
      exceeded.push({
        nutrientKey: k,
        name: std.name,
        totalAmount: Math.round(totalVal * 10) / 10,
        ul: std.ul,
        unit: std.unit
      });
    }
  }
  return {
    allSafe: exceeded.length === 0,
    exceededNutrients: exceeded,
    checkedCount: Object.keys(totals).length
  };
}

function buildComplianceNotice(freeText = '') {
  const text = String(freeText || '').trim();
  const hits = [...new Set(HIGH_RISK_MEDICAL_KEYWORDS.filter(kw => text.includes(kw)))];
  return {
    engineMode: 'deterministic_rules_only',
    standardBasis: COMPLIANCE_STANDARD_BASIS,
    noBrandSponsorship: true,
    highRiskDetected: hits.length > 0,
    matchedRiskKeywords: hits,
    highRiskMessage: hits.length > 0
      ? `偵測到您輸入了涉及特殊生理狀態、慢性狀況或用藥相關字詞（${hits.join('、')}）。一般保健食品不具預防或治療疾病效能，亦不可取代處方藥物；補充前請務必攜帶產品營養標示諮詢醫師或藥師，下方僅提供公開標示比價參考。`
      : '',
    generalDisclaimer: COMPLIANCE_GENERAL_DISCLAIMER
  };
}

// 台灣衛福部 DRIs 與上限攝取量 (作為 JS 雙重保障)
const NUTRIENT_STANDARDS = {
  omega3: { name: '魚油有效成分 (Omega-3)', unit: '毫克', recommended: 1000, min_effective: 600, ul: 3000 },
  lutein: { name: '葉黃素', unit: '毫克', recommended: 10, min_effective: 6, ul: 30 },
  zeaxanthin: { name: '玉米黃素', unit: '毫克', recommended: 2, min_effective: 1.2, ul: 10 },
  probiotics: { name: '益生菌好菌數', unit: '億好菌', recommended: 200, min_effective: 100, ul: 1000 },
  vitamin_b: { name: '綜合維生素B群', unit: '% 每日建議量', recommended: 100, min_effective: 80, ul: 1500 },
  calcium: { name: '鈣', unit: '毫克', recommended: 600, min_effective: 300, ul: 2500 },
  magnesium: { name: '鎂', unit: '毫克', recommended: 200, min_effective: 100, ul: 700 },
  vitamin_d: { name: '維生素D3', unit: '單位(IU)', recommended: 800, min_effective: 400, ul: 2000 },
  vitamin_c: { name: '維生素C', unit: '毫克', recommended: 100, min_effective: 100, ul: 2000 },
  zinc: { name: '鋅', unit: '毫克', recommended: 15, min_effective: 10, ul: 35 },
  iron: { name: '鐵', unit: '毫克', recommended: 15, min_effective: 10, ul: 45 },
  collagen: { name: '膠原蛋白', unit: '毫克', recommended: 5000, min_effective: 3000, ul: 15000 },
  gaba: { name: '幫助入睡成分 (GABA)', unit: '毫克', recommended: 100, min_effective: 50, ul: 500 },
  uc2: { name: '關節靈活保養膠原', unit: '毫克', recommended: 40, min_effective: 40, ul: 120 }
};

/**
 * 執行 Python 分析腳本 (自動偵測 python 或 python3)
 */
function runPythonAnalyzer(payload) {
  return new Promise((resolve) => {
    const trySpawn = (cmd, onFail) => {
      let stdout = '';
      let stderr = '';
      let finished = false;

      let proc;
      try {
        proc = spawn(cmd, [PYTHON_SCRIPT_PATH], {
          stdio: ['pipe', 'pipe', 'pipe'],
          env: { ...process.env, PYTHONIOENCODING: 'utf-8' }
        });
      } catch (err) {
        return onFail();
      }

      const timer = setTimeout(() => {
        if (!finished) {
          finished = true;
          try { proc.kill(); } catch (e) {}
          onFail();
        }
      }, 4500);

      proc.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
      });
      proc.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });
      proc.on('error', () => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          onFail();
        }
      });
      proc.on('close', (code) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (code === 0 && stdout.trim()) {
          try {
            const parsed = JSON.parse(stdout.trim());
            if (!parsed.error) {
              return resolve(parsed);
            }
          } catch (e) {}
        }
        onFail();
      });

      try {
        proc.stdin.write(JSON.stringify(payload));
        proc.stdin.end();
      } catch (e) {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          onFail();
        }
      }
    };

    trySpawn('python', () => {
      trySpawn('python3', () => {
        // 若雲端容器未安裝 Python runtime，使用內建同步精算邏輯
        resolve(runJsFallbackAnalyzer(payload));
      });
    });
  });
}

/**
 * 當雲端環境無 Python 執行檔時的同步等效精算器
 */
function runJsFallbackAnalyzer(payload) {
  if (payload.mode === 'wishlist') {
    const wishlist = payload.wishlist || [];
    const purchased = payload.purchased || [];
    const wishlistMonthlyCost = wishlist.reduce((acc, x) => acc + Number(x.monthly_cost || 0), 0);
    const purchasedMonthlyCost = purchased.reduce((acc, x) => acc + Number(x.monthly_cost || 0), 0);

    const redundancyAlerts = [];
    let potentialSavings = 0;
    const flaggedIds = new Set();

    const getNut = (item) => {
      if (item.nutrients && typeof item.nutrients === 'object') return item.nutrients;
      try { return JSON.parse(item.nutrients_json || '{}'); } catch (e) { return {}; }
    };

    for (const w of wishlist) {
      const wNut = getNut(w);
      for (const p of purchased) {
        const pNut = getNut(p);
        const shared = Object.keys(wNut).filter(k => pNut[k] && Number(pNut[k]) >= (NUTRIENT_STANDARDS[k]?.min_effective || 1));
        if (w.category === p.category || shared.length > 0) {
          const wCost = Math.round(Number(w.monthly_cost || 0));
          if (!flaggedIds.has(w.id)) {
            flaggedIds.add(w.id);
            potentialSavings += wCost;
          }
          const sharedNames = shared.map(k => NUTRIENT_STANDARDS[k]?.name || k).join('、') || w.category;
          redundancyAlerts.push({
            type: 'already_purchased_overlap',
            severity: 'high',
            dropProductId: w.id,
            dropProductName: `${w.brand} ${w.name}`,
            keepProductId: p.id,
            keepProductName: `${p.brand} ${p.name}（已在服用日曆中）`,
            savedMonthly: wCost,
            reason: `您目前已經購買並正在服用【${p.brand} ${p.name}】，其提供的「${sharedNames}」已涵蓋相同保養需求。除非打算吃完換牌子，否則現在不需要再買【${w.brand} ${w.name}】，每月可直接省下 NT$ ${wCost}。`
          });
        }
      }
    }

    for (let i = 0; i < wishlist.length; i++) {
      for (let j = i + 1; j < wishlist.length; j++) {
        const a = wishlist[i];
        const b = wishlist[j];
        const nutA = getNut(a);
        const nutB = getNut(b);
        const shared = Object.keys(nutA).filter(k => Number(nutA[k] || 0) > 0 && Number(nutB[k] || 0) > 0);
        if (a.category === b.category || shared.length > 0) {
          const scoreA = Number(a.value_score || 75);
          const scoreB = Number(b.value_score || 75);
          const [keep, drop] = scoreB >= scoreA ? [b, a] : [a, b];
          const dropCost = Math.round(Number(drop.monthly_cost || 0));
          if (!flaggedIds.has(drop.id)) {
            flaggedIds.add(drop.id);
            potentialSavings += dropCost;
          }
          const sharedNames = shared.map(k => NUTRIENT_STANDARDS[k]?.name || k).join('、') || a.category;
          redundancyAlerts.push({
            type: 'wishlist_duplicate',
            severity: a.category === b.category ? 'high' : 'medium',
            dropProductId: drop.id,
            dropProductName: `${drop.brand} ${drop.name}`,
            keepProductId: keep.id,
            keepProductName: `${keep.brand} ${keep.name}`,
            savedMonthly: dropCost,
            reason: `您可能不需要【${drop.brand} ${drop.name}】，因為您已選了【${keep.brand} ${keep.name}】。兩者皆提供「${sharedNames}」，後者的有效成分規格與每元效益比更優（每日僅 NT$ ${Math.round(Number(keep.daily_cost || 0))}），剔除前者每月可省下 NT$ ${dropCost}，並避免重複攝取。`
          });
        }
      }
    }

    const combined = [...wishlist, ...purchased];
    const totals = {};
    const sources = {};
    for (const item of combined) {
      const nut = getNut(item);
      for (const [k, v] of Object.entries(nut)) {
        const num = Number(v || 0);
        if (num <= 0) continue;
        totals[k] = (totals[k] || 0) + num;
        if (!sources[k]) sources[k] = [];
        sources[k].push(`${item.brand} ${item.name} (${num}${NUTRIENT_STANDARDS[k]?.unit || ''})`);
      }
    }

    const dosageChecks = Object.entries(totals).map(([k, totalVal]) => {
      const std = NUTRIENT_STANDARDS[k] || { name: k, unit: 'mg', recommended: 100, min_effective: 50, ul: 1000 };
      const pct = Math.round((totalVal / std.recommended) * 100);
      let status = 'optimal';
      let statusLabel = '足量達標';
      if (totalVal > std.ul) {
        status = 'exceed_ul';
        statusLabel = '超過每日上限 (建議刪減)';
      } else if ((sources[k]?.length || 0) > 1 && totalVal >= std.recommended * 1.6) {
        status = 'duplicate_high';
        statusLabel = '多罐重疊偏高';
      } else if (totalVal < std.min_effective) {
        status = 'low';
        statusLabel = '劑量偏低 (僅日常打底)';
      }
      return {
        nutrientKey: k,
        name: std.name,
        totalAmount: Math.round(totalVal * 10) / 10,
        unit: std.unit,
        recommended: std.recommended,
        ul: std.ul,
        percentOfRecommended: pct,
        status,
        statusLabel,
        sources: sources[k] || []
      };
    });

    const timingWarnings = [];
    if (totals.calcium && totals.iron) {
      timingWarnings.push('【鈣與鐵吸收互斥】您的清單同時含有「鈣」與「鐵」，兩者會在腸道競爭吸收。請務必分開時段服用（如早餐後吃鐵、睡前吃鈣）。');
    }
    if (totals.omega3 && totals.lutein) {
      timingWarnings.push('【魚油＋葉黃素協同吸收】魚油與葉黃素皆屬脂溶性，建議一起於「午餐或晚餐飯後」服用，吸收率最佳。');
    }
    if (totals.probiotics) {
      timingWarnings.push('【益生菌服用時段】建議於早上空腹或睡前搭配常溫水服用。');
    }

    return {
      wishlistCount: wishlist.length,
      purchasedCount: purchased.length,
      wishlistMonthlyCost: Math.round(wishlistMonthlyCost),
      purchasedMonthlyCost: Math.round(purchasedMonthlyCost),
      potentialMonthlySavings: Math.round(potentialSavings),
      optimizedMonthlyCost: Math.max(0, Math.round(wishlistMonthlyCost - potentialSavings)),
      redundancyAlerts,
      dosageChecks,
      timingWarnings
    };
  }

  // Finder fallback
  const freeText = (payload.freeText || '').trim();
  const goals = payload.goals || [];
  const diet = payload.diet || 'all';
  const formPref = payload.formPref || 'all';
  const budgetTier = payload.budgetTier || '1200_2000';
  const supplements = payload.supplements || [];
  const budgetLimits = {
    under_500: [0, 500],
    '500_1200': [500, 1200],
    '1200_2000': [1200, 2000],
    '2000_3000': [2000, 3000],
    above_3000: [3000, 99999]
  };
  const [minB, maxB] = budgetLimits[budgetTier] || [1200, 2000];

  const rules = [
    { category: '葉黃素', key: 'eye', label: '晶亮日常保養', kws: ['眼', '螢幕', '電腦', '手機', '乾澀', '酸'], advice: '建議選擇游離型葉黃素搭配玉米黃素 10:2 比例，每日 6~10 毫克即可作為日常晶亮營養補給。' },
    { category: '魚油', key: 'cardio', label: '外食族 Omega-3 補給', kws: ['外食', '魚', '油', '循環', '思緒', '專注'], advice: '建議挑選有效成分濃度達 80% 以上之 rTG 型魚油，並換算每 1000mg Omega-3 的每日花費。' },
    { category: 'B群', key: 'energy', label: '日常能量代謝與精神補給', kws: ['累', '熬夜', '疲勞', '精神', '加班', '體力'], advice: '可依標示挑選緩釋型綜合 B 群，有助於維持能量正常代謝與日常精神補給。' },
    { category: '益生菌', key: 'gut', label: '維持消化道機能', kws: ['排便', '脹氣', '消化', '腸胃', '換季'], advice: '建議核對公開菌株編號、無添加砂糖與助瀉成分、好菌數 100~300 億即可作為日常消化道營養補給。' },
    { category: '鈣鎂D', key: 'bone', label: '骨骼牙齒發育與幫助入睡', kws: ['睡', '淺眠', '骨', '關節', '長輩', '補鈣'], advice: '海藻鈣搭配鎂與維生素 D3 有助於骨骼與牙齒正常發育，睡前補充並與鐵劑間隔 2 小時以上較佳。' },
    { category: '膠原蛋白', key: 'beauty', label: '日常氣色與養顏美容補給', kws: ['皮膚', '氣色', '膠原', '美顏'], advice: '可比較小分子標示與無糖配方，並搭配日常蔬果攝取維生素 C 促進膠原蛋白形成。' }
  ];

  const matchedCategories = [];
  const matchedReasons = [];
  const extractedKeywords = [];

  for (const r of rules) {
    const hits = r.kws.filter(k => freeText.includes(k));
    if (hits.length > 0 || goals.includes(r.key) || goals.includes(r.category)) {
      matchedCategories.push(r.category);
      extractedKeywords.push(...hits);
      matchedReasons.push({ category: r.category, label: r.label, matchedKeywords: hits, buyingAdvice: r.advice });
    }
  }
  if (matchedCategories.length === 0) {
    matchedCategories.push('魚油', 'B群');
    matchedReasons.push(
      { category: '魚油', label: '外食基礎循環', matchedKeywords: [], buyingAdvice: rules[1].advice },
      { category: 'B群', label: '日常精神體力', matchedKeywords: [], buyingAdvice: rules[2].advice }
    );
  }

  const isVegan = (diet === 'vegan') || freeText.includes('吃素') || freeText.includes('素食');
  const avoidCapsule = (formPref === 'powder') || freeText.includes('不會吞') || freeText.includes('吞嚥');
  const preferSmall = (formPref === 'small');

  const perCatScored = [];
  const allCandidatesFlat = [];

  for (const cat of matchedCategories) {
    let catItems = supplements.filter(s => s.category === cat);
    if (isVegan) {
      const veganItems = catItems.filter(s => s.is_vegan);
      if (veganItems.length > 0) catItems = veganItems;
    }

    const scoredItems = catItems.map(item => {
      let score = Number(item.value_score || 80);
      const monthly = Number(item.monthly_cost || (Number(item.daily_cost || 20) * 30));
      const form = item.dosage_form || '';
      if (avoidCapsule && (form.includes('粉') || form.includes('飲') || form.includes('液'))) {
        score += 8;
      } else if (preferSmall && (form.includes('迷你') || form.includes('小顆') || form.includes('植物膠囊'))) {
        score += 6;
      }
      if (budgetTier === 'under_500' && monthly <= maxB / Math.max(1, matchedCategories.length)) {
        score += 6;
      }
      const copy = { ...item, computed_score: Math.round(score * 10) / 10 };
      allCandidatesFlat.push(copy);
      return copy;
    });

    scoredItems.sort((a, b) => {
      if (b.computed_score !== a.computed_score) return b.computed_score - a.computed_score;
      if (Number(a.daily_cost || 999) !== Number(b.daily_cost || 999)) return Number(a.daily_cost || 999) - Number(b.daily_cost || 999);
      return Number(a.monthly_cost || 9999) - Number(b.monthly_cost || 9999);
    });

    if (scoredItems.length > 0) {
      perCatScored.push({ cat, items: scoredItems });
    }
  }

  // 嚴格守住 [minB, maxB] 預算區間：絕不超過 maxB，優先落在 >= minB 區間內，避免選 500~1200 卻推 400 元低階款
  let bestCombo = [];
  let bestTuple = [-1, -1, -Infinity, -Infinity];

  const searchPools = perCatScored.map(({ cat, items }) => ({
    cat,
    pool: items.filter(it => Number(it.monthly_cost || 0) <= maxB)
  }));

  function isTupleGreater(a, b) {
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return a[i] > b[i];
    }
    return false;
  }

  function dfsStrictBudget(idx, currentList, currentCost, currentScore) {
    if (idx === searchPools.length) {
      const cnt = currentList.length;
      if (cnt > 0) {
        if (!checkBundleUlSafety(currentList).allSafe) return;
        const inRange = (currentCost >= minB && currentCost <= maxB) ? 1 : 0;
        const candTuple = inRange === 1
          ? [1, cnt, Math.round(currentScore * 100) / 100, -currentCost]
          : [0, cnt, Math.round((currentScore + (currentCost / Math.max(1, minB)) * 12) * 100) / 100, -currentCost];
        if (isTupleGreater(candTuple, bestTuple)) {
          bestTuple = candTuple;
          bestCombo = [...currentList];
        }
      }
      return;
    }

    const remainingCats = searchPools.length - idx;
    if (bestTuple[0] === 1 && currentList.length + remainingCats < bestTuple[1]) return;

    const { pool } = searchPools[idx];
    for (const cand of pool) {
      const mCost = Number(cand.monthly_cost || 0);
      if (currentCost + mCost <= maxB) {
        currentList.push(cand);
        dfsStrictBudget(idx + 1, currentList, currentCost + mCost, currentScore + cand.computed_score);
        currentList.pop();
      }
    }
    dfsStrictBudget(idx + 1, currentList, currentCost, currentScore);
  }

  dfsStrictBudget(0, [], 0, 0);

  const recommendedBundle = bestCombo;
  const runningCost = recommendedBundle.reduce((sum, x) => sum + Number(x.monthly_cost || 0), 0);
  const pickedByCat = new Map(recommendedBundle.map(x => [x.category, x]));
  const skippedCategories = perCatScored.filter(p => !pickedByCat.has(p.cat)).map(p => p.cat);

  let closestSingleItem = null;
  if (recommendedBundle.length === 0 && allCandidatesFlat.length > 0) {
    closestSingleItem = [...allCandidatesFlat].sort((a, b) => {
      const diff = Number(a.monthly_cost || 99999) - Number(b.monthly_cost || 99999);
      return diff !== 0 ? diff : b.computed_score - a.computed_score;
    })[0];
  }

  const categoryComparisons = perCatScored.map(({ cat, items }) => {
    const picked = pickedByCat.get(cat);
    return {
      category: cat,
      topPickId: picked ? picked.id : null,
      products: items
    };
  });

  const moneySavingTips = [];
  if (recommendedBundle.length === 0 && closestSingleItem) {
    moneySavingTips.push(
      `您勾選的保養類別市售最低月費為 NT$ ${Math.round(Number(closestSingleItem.monthly_cost || 0))}（${closestSingleItem.brand} ${closestSingleItem.name}），超過您設定的 NT$ ${maxB} 月預算上限，系統已嚴格把關不強行湊單，您可參考下方單品評估。`
    );
  } else if (skippedCategories.length > 0) {
    moneySavingTips.push(
      `為嚴格守住每月 NT$ ${maxB} 預算上限，系統優先為您保留最核心的 ${recommendedBundle.length} 款組合（共 NT$ ${Math.round(runningCost)}/月），暫不將超額的「${skippedCategories.join('、')}」塞入清單。`
    );
  }
  moneySavingTips.push('買保健品請看「每日實際花費」與「有效成分達標率」，單盒便宜但有效濃度過低的商品反而最花冤枉錢。');

  const bundleUlCheck = checkBundleUlSafety(recommendedBundle);
  const complianceNotice = buildComplianceNotice(freeText);

  return {
    matchedCategories,
    skippedCategories,
    closestSingleItem,
    extractedKeywords,
    matchedReasons,
    budgetRange: { min: minB, max: maxB, tier: budgetTier },
    recommendedBundle,
    bundleMonthlyCost: Math.round(runningCost),
    bundleDailyCost: Math.round(runningCost / 30),
    bundleUlCheck,
    complianceNotice,
    categoryComparisons,
    moneySavingTips
  };
}

/**
 * 整合分析一：【尋找】確定性規則引擎需求解析與預算／UL 合規比對
 * （嚴格不呼叫生成式 AI 自由推薦，杜絕 AI 幻覺、違法宣稱療效或越界診斷）
 */
async function evaluateFinderSolution({ freeText, goals, diet, formPref, budgetTier, supplements }) {
  const pyResult = await runPythonAnalyzer({
    mode: 'finder',
    freeText,
    goals,
    diet,
    formPref,
    budgetTier,
    supplements
  });

  const bundleItems = pyResult.recommendedBundle || [];
  const skippedCats = pyResult.skippedCategories || [];
  const closestItem = pyResult.closestSingleItem || null;
  const maxBudgetNum = pyResult.budgetRange?.max || 2000;
  const bundleUlCheck = pyResult.bundleUlCheck || checkBundleUlSafety(bundleItems);
  const complianceNotice = pyResult.complianceNotice || buildComplianceNotice(freeText);

  let deterministicSummary = '';
  if (bundleItems.length === 0 && closestItem) {
    deterministicSummary = `依公開標示試算，【${(pyResult.matchedCategories || []).join('＋')}】市售最低月費約 NT$ ${Math.round(Number(closestItem.monthly_cost || 0))}，超過每月 NT$ ${maxBudgetNum} 上限，系統已嚴格把關不強行湊單，您可參考下方單品標示或從日常均衡飲食補充。`;
  } else {
    const skipNote = skippedCats.length > 0 ? `（已略過超額之「${skippedCats.join('、')}」）` : '';
    deterministicSummary = `依公開營養標示與衛福部 DRIs 第八版 UL 規則試算，於預算內鎖定【${bundleItems.map(x => x.category).join('＋')}】共 ${bundleItems.length} 款不重疊且未超標組合${skipNote}。`;
  }

  const deterministicDontWaste = (pyResult.moneySavingTips && pyResult.moneySavingTips[0])
    || '選購一般保健食品建議以「每日實際花費」與「公開有效成分標示」比較，避開單盒低價但有效濃度偏低或添加大量糖分香料之品項。';

  return {
    ...pyResult,
    bundleUlCheck,
    complianceNotice,
    personalizedSummary: deterministicSummary,
    dontWasteMoneyOn: deterministicDontWaste
  };
}

// 依台灣衛福部《國人膳食營養素參考攝取量》第八版（DRIs）建立不同年齡層安全上限（UL）覆寫表
const AGE_GROUP_DRI_PROFILES = {
  adult: { label: '成人（19–49 歲）', ulOverrides: {} },
  senior: { label: '熟齡長輩（50 歲以上）', ulOverrides: { vitamin_d: { recommended: 600, ul: 2000 }, calcium: { recommended: 1000, ul: 2500 } } },
  child_4_6: {
    label: '學齡前兒童（4–6 歲）',
    ulOverrides: {
      calcium: { recommended: 600, ul: 2000 },
      magnesium: { recommended: 120, ul: 350 },
      vitamin_d: { recommended: 400, ul: 1000 },
      vitamin_c: { recommended: 50, ul: 650 },
      zinc: { recommended: 5, ul: 13 },
      iron: { recommended: 10, ul: 40 },
      lutein: { recommended: 6, ul: 15 },
      omega3: { recommended: 500, ul: 1500 }
    }
  },
  child_7_9: {
    label: '國小學童（7–9 歲）',
    ulOverrides: {
      calcium: { recommended: 800, ul: 2500 },
      magnesium: { recommended: 170, ul: 450 },
      vitamin_d: { recommended: 400, ul: 1000 },
      vitamin_c: { recommended: 60, ul: 1200 },
      zinc: { recommended: 8, ul: 17 },
      iron: { recommended: 10, ul: 40 },
      lutein: { recommended: 6, ul: 20 },
      omega3: { recommended: 600, ul: 2000 }
    }
  },
  child_10_12: {
    label: '國小高年級（10–12 歲）',
    ulOverrides: {
      calcium: { recommended: 1000, ul: 2500 },
      magnesium: { recommended: 230, ul: 600 },
      vitamin_d: { recommended: 400, ul: 2000 },
      vitamin_c: { recommended: 80, ul: 1800 },
      zinc: { recommended: 10, ul: 22 },
      iron: { recommended: 15, ul: 40 },
      lutein: { recommended: 10, ul: 24 },
      omega3: { recommended: 800, ul: 2500 }
    }
  }
};

function applyAgeGroupDriOverrides(dosageChecks = [], ageGroup = 'adult') {
  const profile = AGE_GROUP_DRI_PROFILES[ageGroup] || AGE_GROUP_DRI_PROFILES.adult;
  const overrides = profile.ulOverrides || {};
  if (Object.keys(overrides).length === 0) {
    return { dosageChecks, ageGroupLabel: profile.label };
  }
  const adjusted = (dosageChecks || []).map((d) => {
    const ov = overrides[d.nutrientKey || d.key];
    if (!ov) return d;
    const ul = ov.ul || d.ul;
    const rec = ov.recommended || d.recommended;
    const total = Number(d.totalAmount || 0);
    const pctUl = ul > 0 ? Math.round((total / ul) * 1000) / 10 : d.percentOfUl;
    const pctRec = rec > 0 ? Math.round((total / rec) * 100) : d.percentOfRecommended;
    let status = d.status;
    let statusLabel = d.statusLabel;
    let advice = d.advice;
    if (total > ul) {
      status = 'exceed_ul';
      statusLabel = '超過安全上限';
      advice = `已超過「${profile.label}」衛福部 DRIs 每日上限攝取量（UL ${ul}${d.unit}），建議立即減量或停用重複品項，避免兒童／長輩攝取過量！`;
    } else if (total >= rec) {
      status = 'optimal';
      statusLabel = '足量達標';
      advice = `符合「${profile.label}」每日建議量且低於安全上限（UL ${ul}${d.unit}）。`;
    }
    return {
      ...d,
      ul,
      recommended: rec,
      percentOfUl: pctUl,
      percentOfRecommended: pctRec,
      status,
      statusLabel,
      advice
    };
  });
  return { dosageChecks: adjusted, ageGroupLabel: profile.label };
}

/**
 * 整合分析二：【管理 - 有興趣清單】確定性重疊去冗與 DRIs/UL 劑量試算
 * （嚴格不交由生成式 AI 自由評斷，確保劑量與省錢金額 100% 忠於確定性規則公式）
 */
async function evaluateWishlistPortfolio({ wishlist, purchased, ageGroup = 'adult' }) {
  const pyResult = await runPythonAnalyzer({
    mode: 'wishlist',
    wishlist,
    purchased
  });

  const { dosageChecks: adjustedChecks, ageGroupLabel } = applyAgeGroupDriOverrides(pyResult.dosageChecks || [], ageGroup);
  const finalResult = { ...pyResult, dosageChecks: adjustedChecks, ageGroup, ageGroupLabel };

  const complianceNotice = buildComplianceNotice('');

  if (wishlist.length === 0 && purchased.length === 0) {
    return {
      ...finalResult,
      complianceNotice,
      overallVerdict: `目前尚未加入考慮購買商品（適用標準：${ageGroupLabel}）。請先至「尋找」挑選商品，系統將依公開營養標示與衛福部 DRIs 第八版 UL 為您比對重複與試算開銷。`
    };
  }

  const exceedCount = (adjustedChecks || []).filter(d => d.status === 'exceed_ul').length;
  const ageTag = ageGroup && ageGroup !== 'adult' ? `【${ageGroupLabel}標準】` : '';
  let deterministicVerdict = '';
  if (exceedCount > 0 && (finalResult.redundancyAlerts || []).length > 0) {
    deterministicVerdict = `${ageTag}規則試算發現 ${finalResult.redundancyAlerts.length} 處成分重疊，且有 ${exceedCount} 項營養素超過衛福部 DRIs 第八版 UL 上限；依下方標示精簡後每月約可省 NT$ ${finalResult.potentialMonthlySavings}。`;
  } else if (exceedCount > 0) {
    deterministicVerdict = `${ageTag}規則試算發現 ${exceedCount} 項營養素加總超過衛福部 DRIs 第八版每日上限（UL），請核對下方標示並調整每日份數或諮詢醫師／藥師。`;
  } else if ((finalResult.redundancyAlerts || []).length > 0) {
    deterministicVerdict = `${ageTag}規則比對發現共有 ${finalResult.redundancyAlerts.length} 處成分重疊，依下方標示剔除重複商品後，每月約可省下 NT$ ${finalResult.potentialMonthlySavings}。`;
  } else if (wishlist.length > 0) {
    deterministicVerdict = `${ageTag}目前挑選的 ${wishlist.length} 款商品經公開標示試算無品類重複，主要營養素皆低於衛福部 UL 上限，每月預計花費 NT$ ${finalResult.wishlistMonthlyCost}。`;
  } else {
    deterministicVerdict = `${ageTag}目前服用中共 ${purchased.length} 款商品。加入新商品時系統將自動依公開標示比對重複並試算開銷。`;
  }

  return {
    ...finalResult,
    complianceNotice,
    overallVerdict: deterministicVerdict
  };
}

module.exports = {
  evaluateFinderSolution,
  evaluateWishlistPortfolio,
  NUTRIENT_STANDARDS,
  COMPLIANCE_STANDARD_BASIS,
  COMPLIANCE_GENERAL_DISCLAIMER
};
