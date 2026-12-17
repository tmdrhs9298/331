# 주식·날씨 모듈 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** GlassDesk에 주식(지수 + 관심 종목)과 날씨(헤더 한 줄 + 접이식 상세) 모듈을 추가한다.

**Architecture:** 모든 외부 요청은 Rust(reqwest)에서 출처별로 파싱·검증해 정규화된 구조로 프론트에 넘긴다. 프론트는 모듈별 zustand 스토어 + 화면 표시 여부를 따르는 폴러로 갱신하고, 마지막 값을 디스크 캐시에 둔다. 지역 검색은 빌드 시 생성한 시·군·구 좌표 목록(`src/weather/regions.json`)으로 오프라인 처리한다.

**Tech Stack:** Tauri 2 / Rust (reqwest 0.13, serde, futures-util), React 19 + TS strict, zustand 5, Tailwind 4, lucide-react, vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-stocks-weather-design.md`

## Global Constraints
- 데이터 출처: 날씨 `api.open-meteo.com/v1/forecast`, 미세먼지 `air-quality-api.open-meteo.com/v1/air-quality`, 국내 `polling.finance.naver.com/api/realtime/domestic/{index|stock}/{codes}`, 미국 `query1.finance.yahoo.com/v8/finance/chart/{symbol}?range=1d&interval=1d`. 키 없음.
- 프론트 CSP(`tauri.conf.json` connect-src)는 넓히지 않는다. 모든 요청은 Rust 명령으로.
- 갱신 주기: 국내 장중 10초, 미국 장중 30초, 둘 다 마감이면 5분, 날씨 15분. 위젯 숨김 중 폴링 금지, 다시 보이면 즉시 갱신.
- 관심 종목 최대 12개. 기본 지수: 코스피, 코스닥, S&P500, 나스닥.
- 색: 상승 `text-rise`(빨강), 하락 `text-fall`(파랑), 보합 `text-even` — 기존 토큰 재사용.
- 사용자 문구는 한국어, 해요체, 조치 가능한 문장. 내부 코드·HTTP 상태를 그대로 노출하지 않는다.
- 기존 위젯 높이 규칙(240–640px, 초과 시 내부 스크롤) 유지.
- 저장소가 git이 아니므로 커밋 단계는 없다. 각 태스크 끝에 테스트 통과를 확인한다.

## Review Focus
1. 비공식 응답 형식 변경·존재하지 않는 종목 하나 → 그 행만 "불러올 수 없음", 나머지 행과 다른 모듈은 정상. (Task 1: 종목별 결과 + 필드 누락 파싱 테스트)
2. 관심 종목에 없는 코드(예: `999999`, `ZZZZZZZ`) 추가 → 목록에 들어가지 않고 "찾을 수 없는 종목이에요" 안내. (Task 6: 추가 흐름이 조회 결과로 판정)
3. 시작 시 오프라인 → 캐시된 값과 "HH:mm 기준" 표시, 스켈레톤이 무한히 남지 않음. (Task 5: 실패 후 settled 테스트)
4. 지역 검색 "분당", "성남 분당", "서울", 결과 없음 → 공백 무시 부분 일치, 결과 없으면 빈 상태 문구. (Task 3: searchRegions 테스트)
5. 위젯 숨김 → 폴링 정지, 보이기 → 즉시 1회 갱신 후 주기 재개. (Task 5: poller 테스트)

---

### Task 1: Rust 주식 시세 조회

**Files:**
- Create: `src-tauri/src/stocks.rs`
- Modify: `src-tauri/src/lib.rs` (mod, `fetch_quotes` 명령 등록), `src-tauri/Cargo.toml` (`futures-util = "0.3"`)

**Interfaces:**
- Produces: Tauri 명령 `fetch_quotes(symbols: Vec<String>) -> Result<Vec<QuoteOutcome>, String>`
  - 심볼 형식: `KR:KOSPI`, `KR:KOSDAQ`, `KR:<6자리 숫자>`, `US:<1~10자 [A-Z0-9.-], 지수는 ^ 접두>`
  - `QuoteOutcome { symbol: String, quote: Option<Quote>, error: Option<String> }`
  - `Quote { name: String, price: f64, change_rate: f64 /* 퍼센트, 하락은 음수 */, currency: String /* "KRW"|"USD" */, market_open: bool }`
  - serde `rename_all = "camelCase"`

- [ ] **Step 1: 실패하는 테스트 작성** (`stocks.rs` `#[cfg(test)]`)
  - `valid_symbol`: 통과 `KR:KOSPI`, `KR:005930`, `US:NVDA`, `US:^GSPC`, `US:BRK.B`; 거부 `KR:12345`, `KR:KOSPI2`, `US:nvda`, `US:`, `US:A&B`, `JP:7203`.
  - `parse_naver(json)`: 실측 형식 픽스처(아래 필드만)로
    - 상승: `closePriceRaw:"180800"`, `fluctuationsRatioRaw:"3.91"`, `compareToPreviousPrice.name:"RISING"`, `marketStatus:"CLOSE"`, `stockName:"삼성전자"`, `itemCode:"005930"` → price 180800.0, change_rate 3.91, market_open false, name "삼성전자"
    - 하락: `name:"FALLING"`, `fluctuationsRatioRaw:"1.20"` → change_rate -1.20 (부호는 방향 필드로 결정, 원값 부호와 무관)
    - `LOWER_LIMIT` → 음수, `UPPER_LIMIT` → 양수, `EVEN` → 0
    - `marketStatus:"OPEN"` → market_open true
    - `closePriceRaw` 누락 항목은 결과에서 빠짐(패닉 없음)
  - `parse_yahoo(json, now_secs)`: 픽스처 meta `regularMarketPrice:123.28`, `chartPreviousClose:119.22`, `regularMarketChangePercent:3.405`, `shortName:"NVIDIA Corporation"`, `currency:"USD"`, `currentTradingPeriod.regular{start:1797517800,end:1797541200}`
    - now=1797520000 → market_open true; now=1797600000 → false
    - `regularMarketChangePercent` 누락 → (123.28/119.22-1)*100 ≈ 3.405 (오차 0.01)
    - `regularMarketPrice` 누락 → `None`

- [ ] **Step 2: 실패 확인** — Run: `cargo test --manifest-path src-tauri/Cargo.toml stocks` / Expected: 컴파일 실패(함수 없음)

- [ ] **Step 3: 구현**
  - `fn valid_symbol(s: &str) -> bool`, `fn parse_naver(body: &str) -> Vec<(String /*itemCode*/, Quote)>`, `fn parse_yahoo(body: &str, now_secs: i64) -> Option<Quote>`
  - `pub async fn fetch(client, symbols) -> Result<Vec<QuoteOutcome>, String>`: 심볼 1~16개·전부 유효해야 함(아니면 `Err("요청한 종목 코드가 올바르지 않아요.")`). 국내 지수 1회 + 국내 종목 1회(쉼표 묶음) + 미국 심볼별 요청을 `futures_util::future::join_all`로 동시에. 각 요청에 `User-Agent: Mozilla/5.0` 헤더(네이버·야후는 기본 UA 거부 가능). 요청 단위 실패는 해당 심볼들의 `error`로("시세를 불러오지 못했어요."), 응답엔 있지만 파싱 불가/누락 심볼은 `error: "찾을 수 없는 종목이에요."`. 입력 순서 유지.
  - 국내 지수 응답의 `itemCode`는 `KOSPI`/`KOSDAQ`, 종목은 6자리 — `KR:` 접두로 되돌려 매칭.

- [ ] **Step 4: 통과 확인** — Run: `cargo test --manifest-path src-tauri/Cargo.toml` / Expected: 기존 16개 + 신규 전부 PASS, 경고 0

### Task 2: Rust 날씨 조회와 표시 상태 이벤트

**Files:**
- Create: `src-tauri/src/weather.rs`
- Modify: `src-tauri/src/lib.rs` (`fetch_weather` 등록), `src-tauri/src/events.rs` (`WIDGET_VISIBILITY = "glassdesk://widget-visibility"`), `src-tauri/src/window.rs` (`summon`·`reveal_passive` 끝에 `true`, `hide` 끝에 `false` emit), `src/lib/tauri.ts` (EVENTS·`native.fetchWeather`·`native.fetchQuotes`·타입)

**Interfaces:**
- Produces: `fetch_weather(lat: f64, lon: f64) -> Result<Weather, String>`
  - `Weather { temperature: f64, apparent: f64, code: i32, is_day: bool, today_max: f64, today_min: f64, precip_prob: Option<f64>, pm10: Option<f64>, pm25: Option<f64> }` (camelCase)
- Produces (TS): `native.fetchQuotes(symbols: string[]): Promise<QuoteOutcome[]>`, `native.fetchWeather(lat: number, lon: number): Promise<Weather>`, `EVENTS.widgetVisibility`; `QuoteOutcome`/`Quote`/`Weather` 타입을 Rust와 같은 camelCase 필드로.

- [ ] **Step 1: 실패하는 테스트** — `parse_forecast(body)`: `current{temperature_2m:4.9, apparent_temperature:1.4, weather_code:2, is_day:0}`, `daily{temperature_2m_max:[7.1,..], temperature_2m_min:[-1.2,..], precipitation_probability_max:[10,..]}` → 필드 일치, `is_day` false. `daily` 배열 비었으면 `None`. `parse_air(body)`: `current{pm10:41.0, pm2_5:22.5}` → (Some(41.0), Some(22.5)); `pm2_5: null` → pm25 None. `valid_coords`: (37.5,127.0) 통과, (0,0)·(37.5, 200)·NaN 거부 (범위 위도 33–39, 경도 124–132).
- [ ] **Step 2: 실패 확인** — `cargo test ... weather` 컴파일 실패
- [ ] **Step 3: 구현** — forecast 쿼리: `current=temperature_2m,apparent_temperature,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FSeoul&forecast_days=1`; air: `current=pm10,pm2_5&timezone=Asia%2FSeoul`. 두 요청 `join`, forecast 실패면 `Err("날씨를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.")`, air 실패는 pm 값 `None`. 좌표는 소수 4자리로 포맷.
- [ ] **Step 4: 통과 확인** — `cargo test ...` 전부 PASS; `npx tsc -p tsconfig.json --noEmit` 통과

### Task 3: 지역 목록·검색과 날씨 표현 (프론트 순수 함수)

**Files:**
- Create: `src/weather/regions.json` (`scripts/build-regions.py` 산출물, `{label, lat, lon}[]`), `src/weather/regions.ts`, `src/weather/describe.ts`, `src/weather/weather.test.ts`

**Interfaces:**
- Produces: `interface Region { label: string; lat: number; lon: number }`, `DEFAULT_REGION: Region = { label: '서울', lat: 37.5665, lon: 126.978 }`, `searchRegions(query: string, limit = 8): Region[]`
- Produces: `describeWeather(code: number, isDay: boolean): { label: string; icon: WeatherIcon }` (`WeatherIcon = 'sun'|'moon'|'cloud-sun'|'cloud-moon'|'cloud'|'fog'|'drizzle'|'rain'|'snow'|'storm'`), `pmGrade(kind: 'pm10'|'pm25', value: number): AirGrade` (`'좋음'|'보통'|'나쁨'|'매우 나쁨'`)

- [ ] **Step 1: 실패하는 테스트**
  - `searchRegions('분당')[0].label === '경기 성남시 분당구'`; `searchRegions('성남 분당')[0].label === '경기 성남시 분당구'`; `searchRegions('서울')[0].label === '서울'`; `searchRegions('강남').some(r => r.label === '서울 강남구')`; `searchRegions('없는지역')` → `[]`; `searchRegions('  ')` → `[]`; 결과 수 ≤ limit.
  - `describeWeather(0, true)` → `{label:'맑음', icon:'sun'}`, `(0,false)` → icon `'moon'`, `(2,true)` → `'구름 조금'`/`'cloud-sun'`, `(3,true)` → `'흐림'`, `(45,…)` → `'안개'`, `(61,…)` → `'비'`, `(71,…)` → `'눈'`, `(95,…)` → `'뇌우'`, 미지 코드 `(42,…)` → `'—'`/`'cloud'`.
  - `pmGrade('pm10', 30)='좋음'`, `31='보통'`, `81='나쁨'`, `151='매우 나쁨'`; `pmGrade('pm25', 15)='좋음'`, `16='보통'`, `36='나쁨'`, `76='매우 나쁨'` (환경부 기준).
- [ ] **Step 2: 실패 확인** — `npx vitest run src/weather` FAIL
- [ ] **Step 3: 구현** — 검색: 질의와 label 모두 공백 제거 후 질의 토큰 각각이 label에 포함되면 일치; 정렬은 (마지막 구획이 질의로 시작) → (label 짧은 순). WMO 매핑: 0 맑음, 1–2 구름 조금, 3 흐림, 45/48 안개, 51–57 이슬비, 61–67·80–82 비, 71–77·85–86 눈, 95–99 뇌우.
- [ ] **Step 4: 통과 확인** — `npx vitest run` 전부 PASS

### Task 4: 설정 모델 확장

**Files:**
- Modify: `src/stores/settings.ts`
- Create: `src/stores/settings.test.ts`

**Interfaces:**
- Consumes: `Region`, `DEFAULT_REGION` (Task 3)
- Produces: `ModuleId = 'clock'|'notes'|'ticker'|'stocks'|'weather'`; `Settings` 에 `watchlist: string[]`, `region: Region`, `collapsed: { notes; stocks; weather }` 추가. 기본값 `modules.stocks = true`, `modules.weather = true`, `watchlist = []`, `region = DEFAULT_REGION`, collapsed 전부 false. 상수 `MAX_WATCHLIST = 12`, `DEFAULT_INDICES = ['KR:KOSPI','KR:KOSDAQ','US:^GSPC','US:^IXIC']`, 함수 `isStockSymbol(s: string): boolean` (Task 1의 Rust 규칙과 동일 정규식). 액션 `addToWatchlist(symbol)`, `removeFromWatchlist(symbol)`, `setRegion(region)`.

- [ ] **Step 1: 실패하는 테스트** — `normalizeSettings({})`가 위 기본값; 구버전 객체(`modules`에 stocks 없음) → stocks/weather true; `watchlist: ['KR:005930','bad','KR:005930', ...13개 유효]` → 중복·무효 제거 후 12개; `region: {label:'x', lat: 0, lon: 0}` → `DEFAULT_REGION`; `region` 정상값 유지. `isStockSymbol` 케이스는 Task 1과 동일 목록.
- [ ] **Step 2: 실패 확인** — `npx vitest run src/stores` FAIL
- [ ] **Step 3: 구현** — `normalizeSettings`·`partialize` 갱신, persist `version: 2`(migrate는 normalize). 백업은 `normalizeSettings`를 거치므로 자동 포함.
- [ ] **Step 4: 통과 확인** — `npx vitest run` + `npx tsc --noEmit` PASS

### Task 5: 스토어와 폴러

**Files:**
- Create: `src/lib/poller.ts`, `src/lib/poller.test.ts`, `src/stocks/store.ts`, `src/stocks/schedule.ts`, `src/stocks/useStocksFeed.ts`, `src/weather/store.ts`, `src/weather/useWeatherFeed.ts`, `src/hooks/useWidgetVisible.ts`
- Test: `src/stocks/stocks.test.ts`

**Interfaces:**
- Consumes: `native.fetchQuotes`, `native.fetchWeather`, `EVENTS.widgetVisibility` (Task 2); `Settings` (Task 4)
- Produces:
  - `createPoller(opts: { run: () => Promise<number /* 다음 지연 ms */>; setTimeout?; clearTimeout? }): { setActive(active: boolean): void; refreshNow(): void; stop(): void }` — 활성화 시 즉시 1회 실행, 실행 중 중복 호출 금지, 비활성 시 타이머 해제.
  - `nextStocksDelay(quotes: Quote[], ok: boolean): number` — 실패면 60_000; 국내 개장 종목 있음 10_000; 미국 개장 30_000; 그 외 300_000.
  - `useStocks` 스토어: `{ quotes: Record<string, Quote>; errors: Record<string, string>; receivedAt: number | null; settled: boolean; failed: boolean; applyOutcomes(o: QuoteOutcome[]): void; markFailed(): void }`, 캐시 키 `stocks-cache`(15초 디바운스 쓰기, 시작 시 로드).
  - `useWeather` 스토어: `{ data: Weather | null; receivedAt; settled; failed; apply(w): void; markFailed(): void }`, 캐시 키 `weather-cache` (지역 label 함께 저장, 다른 지역 캐시는 무시).
  - `useWidgetVisible(): boolean` (기본 true, 이벤트로 갱신), `useStocksFeed(enabled: boolean, symbols: string[], visible: boolean): { refresh(): void }`, `useWeatherFeed(enabled: boolean, region: Region, visible: boolean): { refresh(): void }`.

- [ ] **Step 1: 실패하는 테스트** (가짜 타이머)
  - poller: `setActive(true)` → run 즉시 1회; run이 1000 반환 → 1000ms 후 재실행; `setActive(false)` 후 시간 경과해도 run 추가 호출 없음; 다시 `setActive(true)` → 즉시 1회; run이 진행 중일 때 `refreshNow()` → 중복 실행 없음; run이 reject → 60_000 후 재시도.
  - `nextStocksDelay`: 위 4가지 분기.
  - `useStocks.applyOutcomes`: 성공 심볼은 quotes 갱신·errors에서 제거, 실패 심볼은 이전 quote 유지 + errors 기록, `settled` true. `markFailed()` → `settled` true, `failed` true, 기존 quotes 유지.
- [ ] **Step 2: 실패 확인** — `npx vitest run` FAIL
- [ ] **Step 3: 구현** — 피드 훅은 심볼 목록 = `DEFAULT_INDICES + watchlist`, 목록이 바뀌면 `refreshNow`. 비활성 조건: 모듈 꺼짐 또는 위젯 숨김. 날씨 run은 성공 시 900_000, 실패 시 60_000 반환.
- [ ] **Step 4: 통과 확인** — `npx vitest run` PASS

### Task 6: 화면 — 주식·날씨 모듈, 헤더 날씨, 설정

**Files:**
- Create: `src/components/Stocks.tsx`, `src/components/Weather.tsx`, `src/components/WeatherIcon.tsx`, `src/components/settings/WatchlistEditor.tsx`, `src/components/settings/RegionPicker.tsx`
- Modify: `src/components/Widget.tsx`, `src/components/Header.tsx`, `src/components/Settings.tsx`, `src/lib/format.ts` (`formatStockPrice(price: number, currency: 'KRW'|'USD'): string` — KRW 정수 콤마, USD 소수 2자리 콤마; 지수(KOSPI 등)는 소수 2자리), `README.md`

**Interfaces:**
- Consumes: Task 3~5 산출물 전부.

- [ ] **Step 1: `formatStockPrice` 테스트를 `format.test.ts`에 추가** — `(180800,'KRW')='180,800'`, `(123.28,'USD')='123.28'`, `(23448.498,'USD')='23,448.50'`; 지수용 `formatIndex(5153.66)='5,153.66'`. 실패 확인 → 구현 → 통과.
- [ ] **Step 2: 구현 — 화면 규칙**
  - 주식 섹션(메모와 같은 접이식 헤더 "주식"): 행 높이 28px, `이름 | 현재가 | 등락률`, 이름 truncate. 장 마감 행은 등락률 옆 작은 "마감" 표기. 로딩 전 스켈레톤 4행, 실패한 행 "불러올 수 없음"(ink-3), 전체 실패 + 캐시 있음 → 섹션 헤더 우측 "HH:mm 기준". 순서: 지수 4개 → 구분선 → 관심 종목. 관심 종목 0개면 지수만 + 섹션 하단 "설정에서 관심 종목을 추가할 수 있어요" 한 줄.
  - 날씨 섹션 "날씨 · {지역 마지막 구획}": 펼치면 `최고 7° / 최저 -1° · 강수 10% · 미세 보통 · 초미세 보통`(등급 색: 좋음 accent, 보통 ink-2, 나쁨 wait, 매우 나쁨 rise). pm 값 없으면 해당 항목 생략.
  - 헤더: 시계 오른쪽에 `[아이콘] 4.9° 체감 1°`(날씨 모듈 켜짐 + 데이터 있을 때만, drag-region 유지, 숫자 반올림 정수). 시계 꺼져 있으면 헤더 왼쪽에 칩만.
  - 설정: 모듈 섹션에 "주식"(설명 "코스피·코스닥·S&P500·나스닥 + 관심 종목"), "날씨" 스위치. 새 섹션 "관심 종목": 입력(placeholder "005930 또는 NVDA") + 추가 버튼(Enter 지원, IME 조합 중 무시). 추가 시 `native.fetchQuotes([symbol])`로 확인 → 성공이면 추가 + 토스트 "삼성전자 추가했어요", `error`면 그 문구 토스트, 12개 초과면 "관심 종목은 최대 12개까지예요". 형식 오류는 입력 아래 "6자리 종목코드나 미국 티커를 입력해 주세요". 목록 행: 이름(캐시된 quote 이름, 없으면 코드) + 삭제 X. 새 섹션 "날씨 지역": 현재 지역 표시 + 검색 입력, 결과 최대 8개 드롭다운(키보드 ↑↓ Enter), 결과 없으면 "찾는 지역이 없어요. 시·군·구 이름으로 검색해 보세요". 데이터 섹션 안내 아래 출처 한 줄: "시세: 네이버 금융·Yahoo Finance · 날씨: Open-Meteo · 지역: © OpenStreetMap".
  - Widget: 렌더 순서 Calculator → Stocks → Weather → Notes → Ticker. `useWidgetVisible`, `useStocksFeed`, `useWeatherFeed` 연결.
  - README: 모듈 설명·데이터 출처·지역 목록 재생성 방법(`python -I scripts/build-regions.py`) 추가.
- [ ] **Step 3: 확인** — `npx tsc -p tsconfig.json --noEmit`, `npx vitest run`, `npm run build` 모두 통과. 브라우저 미리보기(`npm run dev`, localhost:1420)에서 설정 화면 렌더링 확인(네이티브 조회는 미리보기에서 비활성이므로 빈/스켈레톤 상태 확인).

### Task 7: 실기 검증

- [ ] **Step 1:** `npx tauri build` 성공, 경고 0.
- [ ] **Step 2:** 릴리스 실행 → 주식 4지수 표시·장 마감 표기, 헤더 날씨 칩, 날씨 섹션 상세(실제 화면 캡처로 확인).
- [ ] **Step 3:** 설정에서 `005930` 추가 → 이름 "삼성전자" 행 생김; `999999` 추가 → 안내 토스트, 목록 불변; `NVDA` 추가 → 행 생김; 삭제 동작.
- [ ] **Step 4:** 지역 "분당" 검색·선택 → 날씨 섹션 제목·값 갱신; 재시작 후 유지.
- [ ] **Step 5:** 위젯 숨김 30초 동안 CDP/네트워크 요청 0건, 다시 보이면 즉시 1회 요청(디버그 빌드 + 원격 디버깅으로 확인).
- [ ] **Step 6:** 높이: 관심 종목 12개 + 모든 모듈 펼침 → 640px에서 내부 스크롤, 잘림 없음.
