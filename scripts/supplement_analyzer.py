#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
supplement_analyzer.py
保健食品關鍵字解析、跨品牌成分重疊精算與去冗效益分析引擎
支援兩種模式：
1. mode="finder": 解析使用者自由輸入的困擾文字、勾選項目與預算區間，推薦最合適的營養素與跨品牌商品組合
2. mode="wishlist": 嚴格分析「有興趣清單」與「已購買清單」之間的成分重疊、劑量超標(UL)、吸收衝突，並找出可省錢刪除的冗餘商品
"""

import sys
import json
import re

# 台灣衛福部國人膳食營養素參考攝取量 (DRIs) 與國際臨床保健有效建議量 / 每日上限 (UL)
NUTRIENT_STANDARDS = {
    "omega3": {"name": "魚油有效成分 (Omega-3)", "unit": "毫克", "recommended": 1000, "min_effective": 600, "ul": 3000},
    "lutein": {"name": "葉黃素", "unit": "毫克", "recommended": 10, "min_effective": 6, "ul": 30},
    "zeaxanthin": {"name": "玉米黃素", "unit": "毫克", "recommended": 2, "min_effective": 1.2, "ul": 10},
    "probiotics": {"name": "益生菌好菌數", "unit": "億好菌", "recommended": 200, "min_effective": 100, "ul": 1000},
    "vitamin_b": {"name": "綜合維生素B群", "unit": "% 每日建議量", "recommended": 100, "min_effective": 80, "ul": 1500},
    "calcium": {"name": "鈣", "unit": "毫克", "recommended": 600, "min_effective": 300, "ul": 2500},
    "magnesium": {"name": "鎂", "unit": "毫克", "recommended": 200, "min_effective": 100, "ul": 700},
    "vitamin_d": {"name": "維生素D3", "unit": "單位(IU)", "recommended": 800, "min_effective": 400, "ul": 2000},
    "vitamin_c": {"name": "維生素C", "unit": "毫克", "recommended": 100, "min_effective": 100, "ul": 2000},
    "zinc": {"name": "鋅", "unit": "毫克", "recommended": 15, "min_effective": 10, "ul": 35},
    "iron": {"name": "鐵", "unit": "毫克", "recommended": 15, "min_effective": 10, "ul": 45},
    "collagen": {"name": "膠原蛋白", "unit": "毫克", "recommended": 5000, "min_effective": 3000, "ul": 15000},
    "gaba": {"name": "幫助入睡成分 (GABA)", "unit": "毫克", "recommended": 100, "min_effective": 50, "ul": 500},
    "uc2": {"name": "關節靈活保養膠原", "unit": "毫克", "recommended": 40, "min_effective": 40, "ul": 120}
}

# 高風險生理狀態／疾病／用藥關鍵字偵測（觸發時強制顯示醫療諮詢分流提醒，絕不提供疾病治療建議）
HIGH_RISK_MEDICAL_KEYWORDS = [
    "懷孕", "孕婦", "哺乳", "備孕", "產後",
    "慢性病", "高血壓", "糖尿病", "高血脂", "三高", "心臟病", "心血管",
    "腎臟", "洗腎", "肝病", "脂肪肝", "癌症", "腫瘤", "甲狀腺", "痛風", "氣喘", "自體免疫",
    "憂鬱", "焦慮症", "失眠症",
    "手術", "開刀", "拔牙", "西藥", "處方藥", "抗凝血", "阿斯匹靈", "降血壓", "降血糖", "降血脂", "抗生素",
    "治療", "治病", "發燒"
]

COMPLIANCE_STANDARD_BASIS = "衛生福利部《國人膳食營養素參考攝取量》第八版（DRIs）上限攝取量（UL）與產品公開營養標示"
COMPLIANCE_GENERAL_DISCLAIMER = (
    "本推薦結果由公開營養標示與衛福部 DRIs 第八版上限（UL）之確定性規則引擎試算排序，"
    "非 AI 醫療診斷、不含品牌業配；保健食品屬一般食品，不具預防、改善或治療疾病之醫療效能。"
    "慢性病用藥、懷孕哺乳或特殊體質者，補充前請務必諮詢醫師或藥師。"
)

# 自由輸入關鍵字與日常營養補給對應表（嚴格遵守食安法一般食品用語，不宣稱醫療效能）
KEYWORD_RULES = [
    {
        "category": "葉黃素",
        "goal_key": "eye",
        "label": "晶亮日常保養",
        "keywords": ["眼睛", "眼乾", "乾澀", "螢幕", "電腦", "手機", "追劇", "疲勞", "酸澀", "隱形眼鏡", "工程師", "考生", "看書", "藍光"],
        "advice": "建議選擇游離型葉黃素搭配玉米黃素（10:2 比例），每日補充 6~10 毫克即可作為日常晶亮營養補給，無須追求 30 毫克上限劑量以免增加負擔。"
    },
    {
        "category": "魚油",
        "goal_key": "cardio",
        "label": "外食族 Omega-3 補給",
        "keywords": ["外食", "少吃魚", "油膩", "循環", "思緒", "專注", "油炸", "便當", "代謝", "魚油"],
        "advice": "挑選魚油重點在於「Omega-3 有效濃度達 80% 以上」與 rTG 型態，並換算每 1000mg 有效成分的每日花費；低濃度魚油需吞服較多顆且含較多一般油脂。"
    },
    {
        "category": "B群",
        "goal_key": "energy",
        "label": "日常能量代謝與精神補給",
        "keywords": ["熬夜", "疲勞", "很累", "沒精神", "想睡", "加班", "體力", "應酬", "壓力", "上班族", "早起", "倦怠", "提神"],
        "advice": "經常熬夜或外食者，可依標示挑選緩釋型綜合 B 群，有助於維持能量正常代謝與日常精神補給；選購時請同步留意複方是否額外添加鋅或鐵以免與他瓶重複。"
    },
    {
        "category": "益生菌",
        "goal_key": "gut",
        "label": "維持消化道機能",
        "keywords": ["排便", "脹氣", "消化", "腸胃", "換季", "嗯嗯", "外食少菜", "青菜", "蔬果", "益生菌"],
        "advice": "挑選益生菌建議核對標示「公開菌株編號」、「保證菌數（100~300 億即可）」及「無額外添加砂糖、香料或番瀉葉等助瀉成分」，作為日常維持消化道機能之營養補給。"
    },
    {
        "category": "鈣鎂D",
        "goal_key": "bone",
        "label": "骨骼牙齒發育與幫助入睡",
        "keywords": ["睡不好", "淺眠", "難入睡", "半夜醒", "骨頭", "關節", "長輩", "少喝牛奶", "缺鈣", "緊繃", "咖啡", "補鈣"],
        "advice": "海藻鈣或檸檬酸鈣搭配鎂與維生素 D3，有助於維持骨骼與牙齒正常發育，鎂亦有助於心臟、肌肉及神經正常功能；睡前補充並與鐵劑間隔 2 小時以上較佳。"
    },
    {
        "category": "膠原蛋白",
        "goal_key": "beauty",
        "label": "日常氣色與養顏美容補給",
        "keywords": ["皮膚", "氣色", "乾燥", "膠原蛋白", "美顏", "暗沉", "保養", "愛美"],
        "advice": "挑選膠原蛋白可比較小分子標示、每日有效克數（3,000~5,000mg）及是否無額外添加糖分香料，並可搭配日常蔬果攝取維生素 C 促進膠原蛋白形成。"
    }
]


def parse_item_nutrients(item):
    raw = item.get("nutrients_json")
    if isinstance(raw, str):
        try:
            return json.loads(raw) or {}
        except Exception:
            return {}
    return item.get("nutrients") or {}


def check_bundle_ul_safety(items):
    """確定性檢核：確認組合中任一營養素加總皆不超過衛福部 DRIs 第八版 UL 上限"""
    totals = {}
    for item in items:
        nut = parse_item_nutrients(item)
        for k, val in nut.items():
            v = float(val or 0)
            if v > 0:
                totals[k] = totals.get(k, 0.0) + v
    exceeded = []
    for k, total_val in totals.items():
        std = NUTRIENT_STANDARDS.get(k)
        if std and total_val > std["ul"]:
            exceeded.append({
                "nutrientKey": k,
                "name": std["name"],
                "totalAmount": round(total_val, 1),
                "ul": std["ul"],
                "unit": std["unit"]
            })
    return {
        "allSafe": len(exceeded) == 0,
        "exceededNutrients": exceeded,
        "checkedCount": len(totals)
    }


def detect_high_risk_keywords(free_text):
    hits = [kw for kw in HIGH_RISK_MEDICAL_KEYWORDS if kw in free_text]
    return list(dict.fromkeys(hits))

def parse_budget_limit(budget_tier):
    mapping = {
        "under_500": (0, 500),
        "500_1200": (500, 1200),
        "1200_2000": (1200, 2000),
        "2000_3000": (2000, 3000),
        "above_3000": (3000, 99999)
    }
    return mapping.get(budget_tier, (500, 2000))

def analyze_finder(payload):
    free_text = (payload.get("freeText") or "").strip()
    selected_goals = payload.get("goals") or []
    diet = payload.get("diet") or "all"
    form_pref = payload.get("formPref") or "all"
    budget_tier = payload.get("budgetTier") or "1200_2000"
    supplements = payload.get("supplements") or []

    min_budget, max_budget = parse_budget_limit(budget_tier)

    matched_categories = []
    matched_reasons = []
    extracted_keywords = []

    # 1. 從使用者自由輸入文字進行關鍵字掃描
    for rule in KEYWORD_RULES:
        hits = [kw for kw in rule["keywords"] if kw in free_text]
        if hits or (rule["goal_key"] in selected_goals) or (rule["category"] in selected_goals):
            if rule["category"] not in matched_categories:
                matched_categories.append(rule["category"])
            if hits:
                extracted_keywords.extend(hits)
            matched_reasons.append({
                "category": rule["category"],
                "label": rule["label"],
                "matchedKeywords": hits,
                "buyingAdvice": rule["advice"]
            })

    # 若未命中任何特定類別，預設給予現代外食上班族最核心的「魚油 + B群」基礎方案
    if not matched_categories:
        matched_categories = ["魚油", "B群"]
        matched_reasons = [
            {
                "category": "魚油",
                "label": "日常基礎循環保養",
                "matchedKeywords": [],
                "buyingAdvice": KEYWORD_RULES[1]["advice"]
            },
            {
                "category": "B群",
                "label": "日常能量代謝打底",
                "matchedKeywords": [],
                "buyingAdvice": KEYWORD_RULES[2]["advice"]
            }
        ]

    # 檢查素食或特殊需求關鍵字
    is_vegan = (diet == "vegan") or ("吃素" in free_text) or ("素食" in free_text)
    avoid_capsule = (form_pref == "powder") or ("不會吞" in free_text) or ("吞嚥" in free_text)
    prefer_small = (form_pref == "small")

    # 2. 為每個命中的類別評分各品牌商品，並嚴格在 max_budget 上限內求最佳組合
    per_cat_scored = []
    all_candidates_flat = []

    for cat in matched_categories:
        cat_items = [s for s in supplements if s.get("category") == cat]
        if is_vegan:
            vegan_items = [s for s in cat_items if s.get("is_vegan")]
            if vegan_items:
                cat_items = vegan_items

        scored_items = []
        for item in cat_items:
            score = float(item.get("value_score") or 80)
            monthly = float(item.get("monthly_cost") or (float(item.get("daily_cost") or 20) * 30))
            dosage_form = item.get("dosage_form") or ""
            if avoid_capsule and ("粉" in dosage_form or "飲" in dosage_form or "液" in dosage_form):
                score += 8
            elif prefer_small and ("迷你" in dosage_form or "小顆" in dosage_form or "植物膠囊" in dosage_form):
                score += 6
            # 僅在「500元以下」小資打底區間給予低單價加權，避免中高預算區間誤推低價基礎款
            if budget_tier == "under_500" and monthly <= max_budget / max(1, len(matched_categories)):
                score += 6
            item_copy = dict(item)
            item_copy["computed_score"] = round(score, 1)
            scored_items.append(item_copy)
            all_candidates_flat.append(item_copy)

        scored_items.sort(key=lambda x: (-x["computed_score"], float(x.get("daily_cost") or 999), float(x.get("monthly_cost") or 9999)))
        if scored_items:
            per_cat_scored.append((cat, scored_items))

    # 嚴格預算區間最佳化：
    # 1. 絕對不超過 max_budget 上限
    # 2. 優先選擇總月費落在 [min_budget, max_budget] 區間內的組合（避免選 500~1200 卻推 400 元組合）
    # 3. 同在區間內時：優先涵蓋最多命中品類 -> 總效益分最高 -> 月費較省
    # 4. 僅當所選品類即使挑頂規仍自然低於 min_budget 時（如單選 B 群最高 $750 卻選 1200~2000），挑選高分旗艦規格
    best_combo = []
    best_tuple = (-1, -1, -1e9, -1e9)

    search_pools = []
    for cat, items in per_cat_scored:
        affordable_in_cat = [it for it in items if float(it.get("monthly_cost") or 0) <= max_budget]
        search_pools.append((cat, affordable_in_cat))

    def dfs_strict_budget(idx, current_list, current_cost, current_score):
        nonlocal best_combo, best_tuple
        if idx == len(search_pools):
            if not current_list:
                return
            # 嚴格合規把關：拒絕任何加總超過衛福部 DRIs 第八版 UL 上限的組合
            if not check_bundle_ul_safety(current_list)["allSafe"]:
                return
            in_range = 1 if (min_budget <= current_cost <= max_budget) else 0
            if in_range == 1:
                cand_tuple = (1, len(current_list), round(current_score, 2), -current_cost)
            else:
                tier_fit = current_score + (current_cost / max(1.0, float(min_budget))) * 12.0
                cand_tuple = (0, len(current_list), round(tier_fit, 2), -current_cost)
            if cand_tuple > best_tuple:
                best_tuple = cand_tuple
                best_combo = list(current_list)
            return

        remaining_cats = len(search_pools) - idx
        if best_tuple[0] == 1 and len(current_list) + remaining_cats < best_tuple[1]:
            return

        _, pool = search_pools[idx]
        for candidate in pool:
            m_cost = float(candidate.get("monthly_cost") or 0)
            if current_cost + m_cost <= max_budget:
                current_list.append(candidate)
                dfs_strict_budget(idx + 1, current_list, current_cost + m_cost, current_score + candidate["computed_score"])
                current_list.pop()

        dfs_strict_budget(idx + 1, current_list, current_cost, current_score)

    dfs_strict_budget(0, [], 0.0, 0.0)

    recommended_bundle = best_combo
    running_monthly_cost = sum(float(x.get("monthly_cost") or 0) for x in recommended_bundle)
    picked_by_cat = {x.get("category"): x for x in recommended_bundle}
    skipped_categories = [cat for cat, _ in per_cat_scored if cat not in picked_by_cat]

    closest_single_item = None
    if not recommended_bundle and all_candidates_flat:
        closest_single_item = min(all_candidates_flat, key=lambda x: (float(x.get("monthly_cost") or 99999), -x["computed_score"]))

    category_comparisons = []
    for cat, scored_items in per_cat_scored:
        picked_in_cat = picked_by_cat.get(cat)
        category_comparisons.append({
            "category": cat,
            "topPickId": picked_in_cat.get("id") if picked_in_cat else None,
            "products": scored_items
        })

    # 3. 產生不要亂花錢的良心省錢提醒
    money_saving_tips = []
    if not recommended_bundle and closest_single_item:
        c_cost = int(round(float(closest_single_item.get("monthly_cost") or 0)))
        money_saving_tips.append(
            f"您勾選的保養類別市售最低月費為 NT$ {c_cost}（{closest_single_item.get('brand')} {closest_single_item.get('name')}），超過您設定的 NT$ {max_budget} 月預算上限，系統已嚴格把關不強行湊單，您可參考下方單品評估。"
        )
    elif skipped_categories:
        money_saving_tips.append(
            f"為嚴格守住每月 NT$ {max_budget} 預算上限，系統優先為您保留最核心的 {len(recommended_bundle)} 款組合（共 NT$ {int(round(running_monthly_cost))}/月），暫不將超額的「{'、'.join(skipped_categories)}」塞入清單。"
        )
    if "葉黃素" in matched_categories:
        money_saving_tips.append("葉黃素屬於脂溶性營養素，體內累積需 3~6 個月，每日補充 6~10mg 游離型即足夠，不必買標榜 30mg 卻賣兩三千元的高溢價商品。")
    if "魚油" in matched_categories:
        money_saving_tips.append("買魚油別看單盒總價，請看「每 1000mg Omega-3 實際要花幾元」。濃度低於 50% 的魚油有一半以上是無效油脂，不建議購買。")
    if "膠原蛋白" in matched_categories and "B群" not in matched_categories:
        money_saving_tips.append("若日常飲食維生素 C 攝取不足（少吃芭樂、奇異果），單吃膠原蛋白粉吸收合成率有限，可從天然蔬果補足維生素 C。")

    bundle_ul_check = check_bundle_ul_safety(recommended_bundle)
    risk_hits = detect_high_risk_keywords(free_text)
    high_risk_message = (
        f"偵測到您輸入了涉及特殊生理狀態、慢性狀況或用藥相關字詞（{'、'.join(risk_hits)}）。"
        "一般保健食品不具預防或治療疾病效能，亦不可取代處方藥物；補充前請務必攜帶產品營養標示諮詢醫師或藥師，下方僅提供公開標示比價參考。"
    ) if risk_hits else ""

    compliance_notice = {
        "engineMode": "deterministic_rules_only",
        "standardBasis": COMPLIANCE_STANDARD_BASIS,
        "noBrandSponsorship": True,
        "highRiskDetected": len(risk_hits) > 0,
        "matchedRiskKeywords": risk_hits,
        "highRiskMessage": high_risk_message,
        "generalDisclaimer": COMPLIANCE_GENERAL_DISCLAIMER
    }

    return {
        "matchedCategories": matched_categories,
        "skippedCategories": skipped_categories,
        "closestSingleItem": closest_single_item,
        "extractedKeywords": list(dict.fromkeys(extracted_keywords)),
        "matchedReasons": matched_reasons,
        "budgetRange": {"min": min_budget, "max": max_budget, "tier": budget_tier},
        "recommendedBundle": recommended_bundle,
        "bundleMonthlyCost": int(round(running_monthly_cost)),
        "bundleDailyCost": int(round(running_monthly_cost / 30.0)),
        "bundleUlCheck": bundle_ul_check,
        "complianceNotice": compliance_notice,
        "categoryComparisons": category_comparisons,
        "moneySavingTips": money_saving_tips
    }

def analyze_wishlist(payload):
    wishlist = payload.get("wishlist") or []
    purchased = payload.get("purchased") or []

    # 1. 統計總花費
    wishlist_monthly_cost = sum(float(x.get("monthly_cost") or 0) for x in wishlist)
    purchased_monthly_cost = sum(float(x.get("monthly_cost") or 0) for x in purchased)

    # 2. 跨商品去冗比對 (「你不需要買 A，因為已經有 B」)
    redundancy_alerts = []
    potential_savings = 0
    flagged_redundant_ids = set()

    # 2A. 先檢查「有興趣商品」是否與「已購買正在吃的商品」重複！
    for w_item in wishlist:
        w_cat = w_item.get("category")
        w_nutrients = json.loads(w_item["nutrients_json"]) if isinstance(w_item.get("nutrients_json"), str) else (w_item.get("nutrients") or {})

        for p_item in purchased:
            p_cat = p_item.get("category")
            p_nutrients = json.loads(p_item["nutrients_json"]) if isinstance(p_item.get("nutrients_json"), str) else (p_item.get("nutrients") or {})

            # 同品類或核心主成分高度重疊
            shared_keys = [k for k in w_nutrients.keys() if k in p_nutrients and float(p_nutrients.get(k) or 0) >= NUTRIENT_STANDARDS.get(k, {}).get("min_effective", 1)]
            if w_cat == p_cat or shared_keys:
                w_cost = int(float(w_item.get("monthly_cost") or 0))
                if w_item.get("id") not in flagged_redundant_ids:
                    flagged_redundant_ids.add(w_item.get("id"))
                    potential_savings += w_cost
                shared_names = "、".join([NUTRIENT_STANDARDS.get(k, {}).get("name", k) for k in shared_keys]) or w_cat
                redundancy_alerts.append({
                    "type": "already_purchased_overlap",
                    "severity": "high",
                    "dropProductId": w_item.get("id"),
                    "dropProductName": f"{w_item.get('brand')} {w_item.get('name')}",
                    "keepProductId": p_item.get("id"),
                    "keepProductName": f"{p_item.get('brand')} {p_item.get('name')}（已在服用日曆中）",
                    "savedMonthly": w_cost,
                    "reason": f"您目前已經購買並正在服用【{p_item.get('brand')} {p_item.get('name')}】，其提供的「{shared_names}」已涵蓋相同保養需求。除非打算吃完換牌子，否則現在不需要再買【{w_item.get('brand')} {w_item.get('name')}】，每月可直接省下 NT$ {w_cost}。"
                })

    # 2B. 檢查「有興趣清單」內部的兩兩重疊與優劣比對
    n = len(wishlist)
    for i in range(n):
        for j in range(i + 1, n):
            item_a = wishlist[i]
            item_b = wishlist[j]
            cat_a = item_a.get("category")
            cat_b = item_b.get("category")
            nut_a = json.loads(item_a["nutrients_json"]) if isinstance(item_a.get("nutrients_json"), str) else (item_a.get("nutrients") or {})
            nut_b = json.loads(item_b["nutrients_json"]) if isinstance(item_b.get("nutrients_json"), str) else (item_b.get("nutrients") or {})

            shared_keys = [k for k in nut_a.keys() if k in nut_b and float(nut_a.get(k) or 0) > 0 and float(nut_b.get(k) or 0) > 0]

            if cat_a == cat_b or len(shared_keys) > 0:
                # 比較誰的綜合效益 (value_score) 更高、每日成本更划算
                score_a = float(item_a.get("value_score") or 75)
                score_b = float(item_b.get("value_score") or 75)
                cost_a = float(item_a.get("daily_cost") or 99)
                cost_b = float(item_b.get("daily_cost") or 99)

                if (score_b > score_a) or (score_b == score_a and cost_b <= cost_a):
                    keep_item, drop_item = item_b, item_a
                else:
                    keep_item, drop_item = item_a, item_b

                drop_monthly = int(float(drop_item.get("monthly_cost") or 0))
                if drop_item.get("id") not in flagged_redundant_ids:
                    flagged_redundant_ids.add(drop_item.get("id"))
                    potential_savings += drop_monthly

                shared_names = "、".join([NUTRIENT_STANDARDS.get(k, {}).get("name", k) for k in shared_keys]) or cat_a
                redundancy_alerts.append({
                    "type": "wishlist_duplicate",
                    "severity": "high" if cat_a == cat_b else "medium",
                    "dropProductId": drop_item.get("id"),
                    "dropProductName": f"{drop_item.get('brand')} {drop_item.get('name')}",
                    "keepProductId": keep_item.get("id"),
                    "keepProductName": f"{keep_item.get('brand')} {keep_item.get('name')}",
                    "savedMonthly": drop_monthly,
                    "reason": f"您可能不需要【{drop_item.get('brand')} {drop_item.get('name')}】，因為您已選了【{keep_item.get('brand')} {keep_item.get('name')}】。兩者皆提供「{shared_names}」，後者的有效成分規格與每元效益比更優（每日僅 NT$ {int(float(keep_item.get('daily_cost') or 0))}），剔除前者每月可省下 NT$ {drop_monthly}，並避免重複攝取。"
                })

    # 3. 彙整所有營養素總攝取量 (有興趣 + 已購買) 並對照 DRIs 與 UL 上限
    combined_items = wishlist + purchased
    nutrient_totals = {}
    nutrient_sources = {}

    for item in combined_items:
        nut = json.loads(item["nutrients_json"]) if isinstance(item.get("nutrients_json"), str) else (item.get("nutrients") or {})
        label = f"{item.get('brand')} {item.get('name')}"
        for k, val in nut.items():
            v = float(val or 0)
            if v <= 0:
                continue
            nutrient_totals[k] = nutrient_totals.get(k, 0.0) + v
            if k not in nutrient_sources:
                nutrient_sources[k] = []
            nutrient_sources[k].append(f"{label} ({v}{NUTRIENT_STANDARDS.get(k, {}).get('unit', '')})")

    dosage_check_list = []
    for k, total_val in nutrient_totals.items():
        std = NUTRIENT_STANDARDS.get(k, {"name": k, "unit": "mg", "recommended": 100, "min_effective": 50, "ul": 1000})
        rec = std["recommended"]
        ul = std["ul"]
        min_eff = std["min_effective"]
        pct_rec = int(round((total_val / rec) * 100)) if rec > 0 else 100

        if total_val > ul:
            status = "exceed_ul"
            status_label = "超過每日上限 (建議刪減)"
        elif len(nutrient_sources.get(k, [])) > 1 and total_val >= rec * 1.6:
            status = "duplicate_high"
            status_label = "多罐重疊偏高"
        elif total_val >= min_eff:
            status = "optimal"
            status_label = "足量達標"
        else:
            status = "low"
            status_label = "劑量偏低 (僅日常打底)"

        dosage_check_list.append({
            "nutrientKey": k,
            "name": std["name"],
            "totalAmount": round(total_val, 1),
            "unit": std["unit"],
            "recommended": rec,
            "ul": ul,
            "percentOfRecommended": pct_rec,
            "status": status,
            "statusLabel": status_label,
            "sources": nutrient_sources.get(k, [])
        })

    # 4. 吸收拮抗與服用時段提醒
    timing_warnings = []
    has_calcium = "calcium" in nutrient_totals
    has_iron = "iron" in nutrient_totals
    has_fish_oil = "omega3" in nutrient_totals
    has_lutein = "lutein" in nutrient_totals
    has_probiotics = "probiotics" in nutrient_totals
    has_b = "vitamin_b" in nutrient_totals

    if has_calcium and has_iron:
        timing_warnings.append("【鈣與鐵吸收互斥】您的清單同時含有「鈣」與「鐵」，兩者會在腸道競爭同一個吸收通道。請務必分開時段服用（例如：早餐後吃鐵、晚餐後或睡前吃鈣）。")
    if has_fish_oil and has_calcium:
        timing_warnings.append("【高劑量魚油與鈣】魚油建議隨餐（午餐或晚餐後）服用以利油脂帶動吸收；鈣鎂建議留在睡前服用，一來避免與油脂產生皂化反應影響吸收，二來能幫助夜間放鬆入睡。")
    if has_lutein and has_fish_oil:
        timing_warnings.append("【魚油＋葉黃素協同增效】魚油與葉黃素皆屬於脂溶性營養素，非常適合一起在「午餐或晚餐飯後」服用，吸收率比空腹吃高出 2 倍以上。")
    if has_probiotics:
        timing_warnings.append("【益生菌服用時機】益生菌建議於早上空腹或睡前搭配常溫水（< 40°C）服用；若有服用抗生素或濃茶咖啡，請至少間隔 1~2 小時。")
    if has_b:
        timing_warnings.append("【B群服用時機】綜合 B 群建議於早餐或午餐後服用，幫助白天能量代謝；避免於深夜睡前服用以免部分人精神過於亢奮。")

    return {
        "wishlistCount": len(wishlist),
        "purchasedCount": len(purchased),
        "wishlistMonthlyCost": int(round(wishlist_monthly_cost)),
        "purchasedMonthlyCost": int(round(purchased_monthly_cost)),
        "potentialMonthlySavings": int(round(potential_savings)),
        "optimizedMonthlyCost": max(0, int(round(wishlist_monthly_cost - potential_savings))),
        "redundancyAlerts": redundancy_alerts,
        "dosageChecks": dosage_check_list,
        "timingWarnings": timing_warnings
    }

def main():
    try:
        raw_input = sys.stdin.read()
        if not raw_input:
            print(json.dumps({"error": "No input provided"}))
            return
        payload = json.loads(raw_input)
        mode = payload.get("mode", "finder")
        if mode == "wishlist":
            result = analyze_wishlist(payload)
        else:
            result = analyze_finder(payload)
        print(json.dumps(result, ensure_ascii=False))
    except Exception as e:
        print(json.dumps({"error": str(e)}, ensure_ascii=False))
        sys.exit(1)

if __name__ == "__main__":
    main()
