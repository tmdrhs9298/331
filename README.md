# GlassDesk

Windows 10/11용 다크 글래스모피즘 데스크톱 위젯. 실시간 USDT/KRW 환산·복사, 주식 시세(국내·미국 지수 + 관심 종목), 날씨·미세먼지, 시계, 퀵 메모/체크리스트, BTC·ETH 미니 티커를 하나의 가벼운 상시 실행 창에 담았습니다.

## 사용법

| 동작 | 방법 |
| --- | --- |
| 어디서든 위젯 호출 (계산기 입력창에 커서, 기존 값 전체 선택) | `Alt` + `Shift` + `U` |
| 이전 창으로 포커스 돌려주기 (설정 화면에서는 설정 닫기) | `Esc` |
| 변환 방향 바꾸기 (USDT→KRW ⇄ KRW→USDT, 금액 쌍 유지) | 입력창에서 `Tab` 또는 ⇅ 버튼 |
| 환산 결과 복사 | 결과 영역 클릭 또는 입력창에서 `Enter` |
| 프리셋 금액 더하기 | 프리셋 버튼 `Shift` + 클릭 |
| 관심 종목 추가 | 설정 → 관심 종목에 6자리 종목코드(예: `005930`) 또는 미국 티커(예: `NVDA`) 입력 후 `Enter` (최대 12개) |
| 날씨 지역 바꾸기 | 설정 → 날씨 지역에서 시·군·구 검색 (예: `분당`, `해운대`), `↑` `↓` `Enter`로 선택 |
| 모듈 접기/펼치기 | 주식·날씨·메모 제목줄 클릭 |
| 할 일 수정 | 항목 더블클릭 (`Enter` 저장, `Esc` 취소) |
| 위젯 이동 | 상단 헤더 빈 곳을 드래그 |
| 숨기기 / 다시 보이기 | 헤더 `—` 버튼 · 트레이 아이콘 클릭 · `Alt+Shift+U` |
| 종료 | 트레이 우클릭 → 종료, 또는 설정 → 종료 (`Alt+F4`는 숨기기로 동작) |

트레이 우클릭 메뉴: 위젯 보이기/숨기기 · 항상 위에 고정 · 위치 초기화 · Windows 시작 시 자동 실행 · 종료

### 연결 상태 표시

- 초록: 실시간 연결됨
- 노랑(깜빡임): 연결/재연결 중 (1초 → 2초 → 4초 … 최대 30초 간격으로 자동 재시도)
- 빨강: 오프라인. 마지막으로 받은 시세와 그 시각을 계속 보여 주며, 네트워크가 돌아오면 즉시 다시 연결합니다.

PC 절전 복귀는 타이머 공백으로 감지해 즉시 재연결하고, 120초 유휴 끊김을 막기 위해 60초마다 `PING`을 보냅니다.

### 주식 · 날씨

- 주식: 코스피 · 코스닥 · S&P 500 · 나스닥이 항상 위에 나오고, 그 아래에 관심 종목이 붙습니다. 장이 열려 있으면 국내 10초 · 미국 30초, 둘 다 닫혀 있으면 5분마다 갱신합니다. 장이 닫힌 종목에는 `마감` 표시가 붙습니다.
- 날씨: 헤더에 현재 기온·체감 온도, 날씨 모듈에 최고·최저, 강수 확률, 미세먼지·초미세먼지 등급(환경부 기준)을 보여 줍니다. 15분마다 갱신합니다.
- 위젯이 숨겨져 있는 동안에는 주식·날씨 요청을 보내지 않고, 다시 보이는 순간 바로 갱신합니다.
- 인터넷이 끊겨도 마지막으로 받은 값과 그 시각(`HH:mm 기준`)을 계속 보여 줍니다. 앱을 새로 켰을 때도 마지막 값이 먼저 나옵니다.

## 데이터

모든 데이터는 이 PC에만 저장되며 외부로 전송되지 않습니다. 네트워크 통신은 공개 시세·날씨 조회뿐입니다(API 키 없음).

| 항목 | 출처 |
| --- | --- |
| USDT · BTC · ETH | 업비트 / 빗썸 공개 API |
| 국내 지수 · 종목 | 네이버 금융 실시간 시세 (`polling.finance.naver.com`, 비공식) |
| 미국 지수 · 종목 | Yahoo Finance 차트 API (`query1.finance.yahoo.com`, 비공식) |
| 날씨 · 대기질 | Open-Meteo 예보 / 대기질 API |
| 지역 좌표 | © OpenStreetMap 기여자 (앱에 내장, 실행 중 조회 없음) |

네이버·Yahoo 엔드포인트는 공식 공개 API가 아니어서 예고 없이 바뀔 수 있습니다. 바뀌면 해당 행에 `불러올 수 없음`이 표시되고 나머지 모듈은 그대로 동작합니다.

- 설정·메모·시세 캐시: `%APPDATA%\com.glassdesk.widget\store\*.json`
  - 저장할 때마다 임시 파일에 쓰고 디스크에 반영한 뒤 원자적으로 교체합니다. 직전 정상본은 `*.bak.json`으로 남고, 본 파일이 손상되면 자동으로 백업본을 읽습니다.
- 창 위치: `%APPDATA%\com.glassdesk.widget\.window-state.json`
- 백업/복원: 설정 → 데이터 → 내보내기 / 가져오기 (JSON 파일)

시작할 때 저장된 위치가 연결된 모니터 밖에 있으면(서브 모니터 분리 등) 주 모니터 우측 상단(여백 24px)으로 자동 복귀합니다.

## 개발

필요: Node.js 20+, Rust (stable, MSVC), Visual Studio 2022 Build Tools (C++ 워크로드), WebView2 런타임

```powershell
npm install
npm run tauri dev      # 개발 실행
npm test               # 프런트엔드 단위 테스트 (vitest)
cd src-tauri; cargo test   # 백엔드 단위 테스트
npm run tauri build    # 설치 파일 생성 (NSIS, 현재 사용자 설치)
```

Rust 빌드 산출물은 OneDrive 동기화를 피하려고 `src-tauri/.cargo/config.toml`에서 `C:/Users/dayar/.cache/glassdesk-target`으로 지정되어 있습니다. 설치 파일은 `C:/Users/dayar/.cache/glassdesk-target/release/bundle/nsis/`에 생성됩니다.

날씨 지역 목록(`src/weather/region-data.json`, 시·도 + 시·군·구 287곳)은 `python scripts/build-regions.py`로 OpenStreetMap Nominatim에서 한 번 생성해 둔 것입니다. 행정구역이 바뀌면 스크립트의 목록을 고치고 다시 실행하세요(요청 간 1.1초 대기, 약 6분).

브라우저에서 `npm run dev` 후 `http://localhost:1420`을 열면 네이티브 기능(블러, 트레이, 단축키 등)을 뺀 UI 미리보기를 볼 수 있습니다.

### 구조

```
src/
  components/   Widget(창 셸) · Header · Calculator · Stocks · Weather · Notes · Ticker · Settings · Toast
  market/       adapters(거래소 어댑터) · feed(WebSocket·PING·백오프·워치독) · store · useMarketFeed
  stocks/       store · schedule(갱신 주기) · symbols(종목 입력 해석) · useStocksFeed
  weather/      regions(내장 지역 검색) · describe(날씨 코드·미세먼지 등급) · store · useWeatherFeed
  stores/       settings · notes · toast (zustand, 디스크 영속화)
  lib/          poller(숨김 시 정지하는 폴링) · format(숫자 파싱·포맷) · storage(디바운스 저장) · tauri(백엔드 브리지) · backup
src-tauri/src/
  lib.rs        플러그인·커맨드·창 이벤트
  window.rs     배치·자동 높이·호출/숨김·백드롭
  placement.rs  모니터 좌표 계산 (순수 함수, 단위 테스트)
  win32.rs      포커스 반환(이전 전경 창 추적)·OS 빌드 확인
  tray.rs       트레이 메뉴 · storage.rs 원자적 저장 · market.rs REST 시세 · stocks.rs 주식 시세 · weather.rs 날씨 · backup.rs 내보내기/가져오기
```

### 참고: 빗썸 엔드포인트

빗썸은 업비트와 프로토콜·스키마가 동일한 공식 v1 API(`wss://ws-api.bithumb.com/websocket/v1`, `https://api.bithumb.com/v1/ticker`)를 사용합니다. 구 `pubwss.bithumb.com` 엔드포인트도 현재 동작하지만 레거시이며 메시지 형식이 달라, 하나의 검증된 파서를 공유하는 v1을 택했습니다.
