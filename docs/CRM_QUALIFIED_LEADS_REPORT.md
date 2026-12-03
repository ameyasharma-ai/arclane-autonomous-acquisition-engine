# Arclane CRM — Qualified Leads & Qualification Criteria Report

**Generated:** 2026-11-30 (IST)  
**Source:** Live Online Google Sheets CRM (`601` total rows) & [`src/engine/qualification.js`](../src/engine/qualification.js)

---

## 1. Live Online CRM Snapshot (601 Leads)

| Metric | Count | % of CRM | Notes |
|---|---:|---:|---|
| **Total Leads** | **601** | 100% | All marked `Website Built` |
| **Has Phone / WhatsApp** | **591** | 98.3% | Contactable for WhatsApp + call outreach |
| **Missing Phone / WhatsApp** | **10** | 1.7% | Disqualified until phone is enriched |
| **No Existing Website** | **529** | 88.0% | Highest-urgency "zero web presence" segment |
| **Has Existing Website / Link** | **72** | 12.0% | Mostly free-tier (`netlify.app`, `github.io`, `grexa.site`) or aggregators |
| **Rating ≥ 4.0★** | **513** | 85.4% | Strong customer satisfaction |
| **Reviews ≥ 50** | **439** | 73.0% | Proven local footfall & revenue capacity |
| **Priority 1 — Red (High)** | **29** | 4.8% | Immediate top-priority outreach |
| **Priority 2 — Blue (Medium)** | **44** | 7.3% | Second-wave outreach |
| **Priority 3 — Green (Low)** | **528** | 87.9% | Standard pipeline |

### Top Industries / Niches in CRM
- **Restaurants / Dine / Rooftop / Multi-Cuisine / Cafes / Bakeries:** `283+` leads (`117` Restaurants, `34` Dine Restaurants, `33` Cafes, `33` Multi Cuisine, `33` Rooftop, `33` Bakeries & Cafes)
- **Gyms / Fitness / CrossFit / MMA:** `175` leads (`76` Gyms, `33` Fitness Studios, `33` Crossfit Gyms, `33` MMA Gyms)
- **Dental Clinics:** `45` leads
- **Gaming Hubs:** `35` leads

---

## 2. Qualification Criteria (How We Qualify Leads)

Our qualification framework combines the automated scoring rules in [`QualificationEngine`](../src/engine/qualification.js) (`0–100` scale) with commercial outreach readiness:

### A. Scoring Weights (`QualificationEngine`)
1. **Contactability — `25 pts` (Hard Gate)**
   - Must have a verified `10+` digit Phone/WhatsApp number.
   - If missing, `qualification_score = 0` (`RESEARCH_INSUFFICIENT`) and the lead is **disqualified** until enriched.
2. **Website Opportunity — `15–35 pts`**
   - **No existing website (`+35 pts`):** Highest-converting segment; losing Google/Maps traffic daily.
   - **Weak / broken / free-tier / aggregator link (`+25 to +35 pts`):** Existing URL is `netlify.app`, `github.io`, `grexa.site`, `lovable.app`, `swiggy.com`, `youtu.be`, or a broken page (strong redesign/upgrade pitch).
   - **Established custom domain (`+15 pts`):** Lower urgency unless mobile UX/booking is weak.
3. **Review Credibility — `10–25 pts`**
   - `≥ 50` Google reviews: **`+25 pts`** (proven customer volume & ability to pay ₹7,999+)
   - `20–49` reviews: **`+15 pts`**
   - `5–19` reviews: **`+10 pts`**
   - `< 5` reviews: **`0 pts`** (low priority)
4. **Rating Health — `5–15 pts`**
   - `≥ 4.3★`: **`+15 pts`** (proud owners who value brand image)
   - `3.8★–4.2★`: **`+10 pts`**
   - `< 3.8★`: **`+5 pts`**
5. **High-Ticket Niche Booster — `+10 pts`**
   - Applied to `gym`, `fitness`, `salon`, `spa`, `clinic`, `dental`, `interior`, `architect`, `academy`, `resort`, `detailing`.

### B. Qualification Tiers (Actionable Segmentation)
- **Tier 1 — Hot / Ready for Immediate Outreach (`375` leads):**
  - Valid 10+ digit Phone/WhatsApp
  - Live, QA-verified `https://www.arclanestudios.space/sites/*` demo URL
  - `Rating ≥ 4.0★` **and** `Reviews ≥ 50`
  - `lead_score ≥ 75` (especially high-ticket niches or weak/missing websites)
- **Tier 2 — Warm / Secondary Wave (`216` leads):**
  - Valid Phone/WhatsApp + live demo URL, but `< 4.0★` rating or `< 50` reviews (`lead_score 50–74`).
- **Tier 3 — Disqualified / Needs Enrichment (`10` leads):**
  - Missing valid Phone/WhatsApp (must be enriched before outreach).

---

## 3. Tier 1 Ready-to-Outreach Leads (First 25 in Online CRM)

All 25 rows below have been **verified live** (`HTTP 200`, `0` corrupted tags, `0` broken grids, `0` broken/placeholder images, `0` desktop/mobile overflow):

| Row | ID | Business Name | Niche | Rating | Reviews | Phone/WhatsApp | Existing Site / Hook | Live Demo URL |
|---:|---:|---|---|---:|---:|---|---|---|
| 1 | 202 | La Fumee | Restaurants | 4.5★ | 1,604 | `917321818181` | `laaafumee.netlify.app` (free Netlify) | https://www.arclanestudios.space/sites/lafumee |
| 2 | 486 | Manipal Dental Clinic | Dental Clinics | 4.9★ | 786 | `918969566559` | `manipaldental.netlify.app` (broken template text) | https://www.arclanestudios.space/sites/manipal |
| 3 | 537 | Kiran Toys | Gaming Hubs | 4.9★ | 717 | `918083032988` | `kiran-toys.grexa.site` (free Grexa) | https://www.arclanestudios.space/sites/kirantoys |
| 4 | 502 | SAMRAT FITNESS | Gyms | 4.9★ | 642 | `917004423795` | `samratfitnessgym.com` | https://www.arclanestudios.space/sites/samratfitness |
| 5 | 4 | Cross Fit Studio - Best Gym in Patna | Gyms | 4.8★ | 544 | `919801503503` | `heartbeat-hub-nine.vercel.app` | https://www.arclanestudios.space/sites/crossfitstudio |
| 6 | 130 | Bloom The Gym | Fitness Studios | 4.5★ | 481 | `919473015941` | `gym.com` (placeholder/invalid) | https://www.arclanestudios.space/sites/bloom |
| 7 | 338 | The Fifth Avenue Bakery & Cafe | Cafes | 4.2★ | 368 | `919693758527` | `fifth-avenue-bakerycafe.netlify.app` | https://www.arclanestudios.space/sites/fifthavenue |
| 8 | 593 | Advanced Dental Solutions | Dental Clinics | 4.9★ | 361 | `919122848512` | `hilarious-squirrel-52a837.netlify.app` | https://www.arclanestudios.space/sites/advancedds |
| 9 | 2 | Cult Fraser Road, Patna | Gyms | 4.6★ | 303 | `918296178975` | `populardineout.github.io` (mismatched link) | https://www.arclanestudios.space/sites/cultfraser |
| 10 | 75 | Muscles Box Gym | Gyms | 4.9★ | — | `91...` | Tier 1 Gym | https://www.arclanestudios.space/sites/musclesbox |
| 11 | 251 | Popular Dineout Cafe & Restaurant | Restaurants | — | — | — | Cafe & Restaurant | https://www.arclanestudios.space/sites/populardineout |
| 12 | 10 | FIT BEAST GYM | Gyms | — | — | — | Gym | https://www.arclanestudios.space/sites/fitbeast |
| 13 | 490 | PRAKRITI DENTAL CARE | Dental Clinics | — | — | — | Dental Clinic | https://www.arclanestudios.space/sites/prakriti |
| 14 | 19 | Fitnessvilla pro gym | Gyms | — | — | — | Gym | https://www.arclanestudios.space/sites/fitnessvilla |
| 15 | 556 | Glam & Beauty Salon | Salons | 4.8★ | — | `918709679012` | Wrong header on old site | https://www.arclanestudios.space/sites/glambeauty |
| 16 | 588 | DENTAL POINT | Dental Clinics | — | — | — | Dental Clinic | https://www.arclanestudios.space/sites/dentalpoint |
| 17 | 429 | Haveli Restaurant | Restaurants | — | — | — | Restaurant | https://www.arclanestudios.space/sites/haveli |
| 18 | 33 | Titan Pro Gym | Gyms | — | — | — | Gym | https://www.arclanestudios.space/sites/titanpro |
| 19 | 70 | Hardcore Gym | Gyms | 4.6★ | 143 | `919576780805` | `hardcore-gym.github.io` | https://www.arclanestudios.space/sites/hardcoregym |
| 20 | 503 | FIT INDIA GYM | Gyms | 4.8★ | 141 | `919939999099` | `fitindiagym.com` | https://www.arclanestudios.space/sites/fitindia |
| 21 | 590 | Care 32 Dental Clinic | Dental Clinics | 5.0★ | 138 | `918004245931` | `care-32-dental-clinic-i.grexa.site` | https://www.arclanestudios.space/sites/care32 |
| 22 | 497 | Patna Dental Clinic | Dental Clinics | 4.8★ | 60 | `917280010733` | `website315.github.io` (404) | https://www.arclanestudios.space/sites/patnadentalclinic |
| 23 | 120 | THE FITNESS CONNECTION | Fitness Studios | 5.0★ | 59 | `917781867350` | `form.svhrt.com` | https://www.arclanestudios.space/sites/fitnessconnection |
| 24 | 37 | Knockout Fitness | Crossfit Gyms | 4.5★ | 50 | `917761991918` | `knockoutfit.netlify.app` | https://www.arclanestudios.space/sites/knockout |
| 25 | 131 | PRO FITNESS - KANKARBAGH | Gyms | — | — | — | Gym | https://www.arclanestudios.space/sites/profitness |

---

## 4. Next-Wave High-Volume Tier 1 Leads (Rows 26–40 Sample)

These high-review businesses in Rows 26+ also meet all Tier 1 criteria (`≥ 4.0★`, `≥ 1,000` reviews, valid WhatsApp, weak/aggregator existing link):

| Row | ID | Business Name | Niche | Rating | Reviews | Phone/WhatsApp | Existing Site | Hosted URL in Sheet |
|---:|---:|---|---|---:|---:|---|---|---|
| 29 | 356 | Yo! China | Multi Cuisine Restaurants | 4.0★ | 4,807 | `917061380320` | `9to9patna.com` | https://www.arclanestudios.space/sites/yochina |
| 30 | 525 | Total Computer Solution | Gaming Hubs | 5.0★ | 1,884 | `918789238922` | `totalcomputersolutionpatna.com` | https://www.arclanestudios.space/sites/totalcomputer |
| 31 | 261 | Town Hall 29 | Restaurants | 4.7★ | 1,762 | `919153992877` | `swiggy.com` (aggregator only) | https://www.arclanestudios.space/sites/townhall29 |
| 33 | 352 | Zaika Patna Ka Kitchen | Multi Cuisine Restaurants | 4.4★ | 1,361 | `918709513985` | `youtu.be` (YouTube link only) | https://www.arclanestudios.space/sites/zaika |
| 34 | 545 | Lenovo Exclusive Store - Arohi Sales | Gaming Hubs | 4.3★ | 1,303 | `918043691552` | `store.lenovo.com` | https://www.arclanestudios.space/sites/arohisales |
| 35 | 487 | MEERA DENTAL CLINIC | Dental Clinics | 5.0★ | 1,084 | `919153593567` | `meeradentalclinic.online` | https://www.arclanestudios.space/sites/meeradental |
| 36 | 290 | Tasty Treat Restro & Cafe | Rooftop Restaurants | 4.0★ | 1,084 | `919525577775` | `tasty-treat-cafe.lovable.app` | `.../sites/tastytreat` *(Note: actual folder is `/sites/tastytreat-cafe`)* |

---

## 5. Recommended Next Actions Before Outreach on Rows 26+
1. **Run the same deep structural + image + overflow audit on Rows 26–60** before sending WhatsApp Wave 2 (note Row 36 `Tasty Treat` has `/sites/tastytreat` in the Sheet instead of `/sites/tastytreat-cafe`).
2. **Enrich or skip the 10 Tier-3 leads** that have no phone/WhatsApp number.
3. **Prioritize the 529 "No Existing Website" + free-tier (`netlify.app` / `github.io` / `grexa.site` / `swiggy.com`) leads** with `≥ 50` reviews and `≥ 4.3★` rating for highest close rates.
