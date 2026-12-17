//! Stock quotes: KOSPI/KOSDAQ and Korean stocks from Naver Finance, US indices and stocks
//! from Yahoo Finance. Both are unofficial endpoints, so every response is validated field by
//! field and a bad symbol only fails its own row.

use futures_util::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::Value;

const MAX_SYMBOLS: usize = 16;
const NAVER: &str = "https://polling.finance.naver.com/api/realtime/domestic";
const YAHOO: &str = "https://query1.finance.yahoo.com/v8/finance/chart";
const NOT_FOUND: &str = "찾을 수 없는 종목이에요.";
const FAILED: &str = "시세를 불러오지 못했어요.";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Quote {
    pub name: String,
    pub price: f64,
    /// Percent change against the previous close; negative when falling.
    pub change_rate: f64,
    pub currency: String,
    pub market_open: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuoteOutcome {
    pub symbol: String,
    pub quote: Option<Quote>,
    pub error: Option<String>,
}

/// `KR:KOSPI`, `KR:KOSDAQ`, `KR:<6 digits>`, `US:<ticker>` (index tickers start with `^`).
/// Must accept exactly what `isStockSymbol` accepts in `src/stores/settings.ts`.
pub fn valid_symbol(s: &str) -> bool {
    if let Some(code) = s.strip_prefix("KR:") {
        return code == "KOSPI" || code == "KOSDAQ" || (code.len() == 6 && code.bytes().all(|b| b.is_ascii_digit()));
    }
    let Some(t) = s.strip_prefix("US:") else { return false };
    let t = t.strip_prefix('^').unwrap_or(t);
    let mut bytes = t.bytes();
    match bytes.next() {
        Some(b) if b.is_ascii_uppercase() || b.is_ascii_digit() => {}
        _ => return false,
    }
    t.len() <= 10 && bytes.all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'.' || b == b'-')
}

fn str_field<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str)
}

/// Naver polling response → (itemCode, quote). Items with missing or unparsable prices are
/// dropped; `None` means the body is not a Naver response at all (blocked, truncated, changed).
pub fn parse_naver(body: &str) -> Option<Vec<(String, Quote)>> {
    let root = serde_json::from_str::<Value>(body).ok()?;
    let items = root.get("datas").and_then(Value::as_array)?;
    let parsed = items
        .iter()
        .filter_map(|it| {
            let code = str_field(it, "itemCode")?.to_string();
            let price: f64 = str_field(it, "closePriceRaw")?.replace(',', "").parse().ok()?;
            if !price.is_finite() || price <= 0.0 {
                return None;
            }
            let ratio = str_field(it, "fluctuationsRatioRaw")
                .and_then(|r| r.replace(',', "").parse::<f64>().ok())
                .filter(|r| r.is_finite())
                .unwrap_or(0.0)
                .abs();
            // The raw ratio's sign is not reliable; the direction field is.
            let direction = it.get("compareToPreviousPrice").and_then(|c| str_field(c, "name")).unwrap_or("");
            let change_rate = match direction {
                "RISING" | "UPPER_LIMIT" => ratio,
                "FALLING" | "LOWER_LIMIT" => -ratio,
                _ => 0.0,
            };
            let name = str_field(it, "stockName").filter(|n| !n.trim().is_empty()).unwrap_or(&code).to_string();
            Some((
                code,
                Quote {
                    name,
                    price,
                    change_rate,
                    currency: "KRW".into(),
                    market_open: str_field(it, "marketStatus") == Some("OPEN"),
                },
            ))
        })
        .collect();
    Some(parsed)
}

#[derive(Deserialize)]
struct Period {
    start: i64,
    end: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TradingPeriods {
    regular: Option<Period>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct YahooMeta {
    symbol: Option<String>,
    short_name: Option<String>,
    long_name: Option<String>,
    currency: Option<String>,
    regular_market_price: Option<f64>,
    chart_previous_close: Option<f64>,
    regular_market_change_percent: Option<f64>,
    current_trading_period: Option<TradingPeriods>,
}

/// Yahoo chart response → quote. `now_secs` decides whether the regular session is open.
pub fn parse_yahoo(body: &str, now_secs: i64) -> Option<Quote> {
    let root: Value = serde_json::from_str(body).ok()?;
    let meta: YahooMeta = serde_json::from_value(root.pointer("/chart/result/0/meta")?.clone()).ok()?;
    let price = meta.regular_market_price.filter(|p| p.is_finite() && *p > 0.0)?;
    let change_rate = meta
        .regular_market_change_percent
        .filter(|r| r.is_finite())
        .or_else(|| {
            meta.chart_previous_close
                .filter(|p| p.is_finite() && *p > 0.0)
                .map(|prev| (price / prev - 1.0) * 100.0)
        })
        .unwrap_or(0.0);
    let market_open = meta
        .current_trading_period
        .and_then(|p| p.regular)
        .is_some_and(|p| now_secs >= p.start && now_secs < p.end);
    let name = [meta.short_name, meta.long_name, meta.symbol]
        .into_iter()
        .flatten()
        .find(|n| !n.trim().is_empty())
        .unwrap_or_else(|| "—".into());
    Some(Quote { name, price, change_rate, currency: meta.currency.unwrap_or_else(|| "USD".into()), market_open })
}

/// Yahoo answers an unknown ticker with `chart.error.code = "Not Found"`; any other unusable
/// body is a failure to load, not proof that the ticker does not exist.
fn yahoo_says_not_found(body: &str) -> bool {
    serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v.pointer("/chart/error/code").and_then(Value::as_str).map(|c| c == "Not Found"))
        .unwrap_or(false)
}

enum Fetched {
    Body(String),
    NotFound,
    Failed,
}

async fn get(client: &reqwest::Client, url: &str) -> Fetched {
    let Ok(resp) = client.get(url).header("Accept", "application/json").send().await else { return Fetched::Failed };
    match resp.status().as_u16() {
        404 => Fetched::NotFound,
        s if (200..300).contains(&s) => resp.text().await.map(Fetched::Body).unwrap_or(Fetched::Failed),
        _ => Fetched::Failed,
    }
}

fn now_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Encode a validated US ticker for a URL path (`^` is the only character that needs it).
fn yahoo_url(ticker: &str) -> String {
    format!("{YAHOO}/{}?range=1d&interval=1d", ticker.replace('^', "%5E"))
}

async fn naver_batch(client: &reqwest::Client, kind: &str, codes: &[&str]) -> Result<Vec<(String, Quote)>, &'static str> {
    if codes.is_empty() {
        return Ok(Vec::new());
    }
    match get(client, &format!("{NAVER}/{kind}/{}", codes.join(","))).await {
        // Naver reports unknown codes as an empty `datas`; anything else unusable is a failure.
        Fetched::Body(b) => parse_naver(&b).ok_or(FAILED),
        Fetched::NotFound | Fetched::Failed => Err(FAILED),
    }
}

pub async fn fetch(client: &reqwest::Client, symbols: &[String]) -> Result<Vec<QuoteOutcome>, String> {
    if symbols.is_empty() || symbols.len() > MAX_SYMBOLS || !symbols.iter().all(|s| valid_symbol(s)) {
        return Err("요청한 종목 코드가 올바르지 않아요.".into());
    }
    let kr: Vec<&str> = symbols.iter().filter_map(|s| s.strip_prefix("KR:")).collect();
    let indices: Vec<&str> = kr.iter().copied().filter(|c| !c.bytes().all(|b| b.is_ascii_digit())).collect();
    let stocks: Vec<&str> = kr.iter().copied().filter(|c| c.bytes().all(|b| b.is_ascii_digit())).collect();
    let us: Vec<&str> = symbols.iter().filter_map(|s| s.strip_prefix("US:")).collect();

    let us_requests = join_all(us.iter().map(|t| async move {
        let fetched = get(client, &yahoo_url(t)).await;
        (*t, fetched)
    }));
    let (idx, stk, us_results) =
        futures_util::join!(naver_batch(client, "index", &indices), naver_batch(client, "stock", &stocks), us_requests);

    let now = now_secs();
    let lookup_kr = |res: &Result<Vec<(String, Quote)>, &'static str>, code: &str| -> (Option<Quote>, Option<String>) {
        match res {
            Ok(list) => match list.iter().find(|(c, _)| c == code) {
                Some((_, q)) => (Some(q.clone()), None),
                None => (None, Some(NOT_FOUND.into())),
            },
            Err(e) => (None, Some((*e).into())),
        }
    };
    Ok(symbols
        .iter()
        .map(|symbol| {
            let (quote, error) = if let Some(code) = symbol.strip_prefix("KR:") {
                let source = if code.bytes().all(|b| b.is_ascii_digit()) { &stk } else { &idx };
                lookup_kr(source, code)
            } else {
                let ticker = &symbol[3..];
                match us_results.iter().find(|(t, _)| *t == ticker).map(|(_, f)| f) {
                    Some(Fetched::Body(b)) => match parse_yahoo(b, now) {
                        Some(q) => (Some(q), None),
                        None if yahoo_says_not_found(b) => (None, Some(NOT_FOUND.into())),
                        None => (None, Some(FAILED.into())),
                    },
                    Some(Fetched::NotFound) => (None, Some(NOT_FOUND.into())),
                    _ => (None, Some(FAILED.into())),
                }
            };
            QuoteOutcome { symbol: symbol.clone(), quote, error }
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn symbols() {
        for ok in ["KR:KOSPI", "KR:KOSDAQ", "KR:005930", "US:NVDA", "US:^GSPC", "US:BRK.B"] {
            assert!(valid_symbol(ok), "{ok} should be valid");
        }
        for bad in ["KR:12345", "KR:KOSPI2", "US:nvda", "US:", "US:A&B", "JP:7203", "", "KR:", "US:^"] {
            assert!(!valid_symbol(bad), "{bad} should be rejected");
        }
    }

    fn naver_item(code: &str, name: &str, price: &str, ratio: &str, dir: &str, status: &str) -> String {
        format!(
            r#"{{"itemCode":"{code}","stockName":"{name}","closePriceRaw":"{price}","fluctuationsRatioRaw":"{ratio}",
            "compareToPreviousPrice":{{"code":"2","text":"x","name":"{dir}"}},"marketStatus":"{status}"}}"#
        )
    }

    #[test]
    fn naver_rising_closed() {
        let body = format!(r#"{{"pollingInterval":7000,"datas":[{}]}}"#, naver_item("005930", "삼성전자", "180800", "3.91", "RISING", "CLOSE"));
        let out = parse_naver(&body).expect("valid body");
        assert_eq!(out.len(), 1);
        let (code, q) = &out[0];
        assert_eq!(code, "005930");
        assert_eq!(q.name, "삼성전자");
        assert_eq!(q.price, 180800.0);
        assert!((q.change_rate - 3.91).abs() < 1e-9);
        assert_eq!(q.currency, "KRW");
        assert!(!q.market_open);
    }

    #[test]
    fn naver_direction_sets_sign() {
        let items = [
            naver_item("A", "a", "100", "1.20", "FALLING", "OPEN"),
            naver_item("B", "b", "100", "-1.20", "FALLING", "OPEN"),
            naver_item("C", "c", "100", "29.9", "UPPER_LIMIT", "OPEN"),
            naver_item("D", "d", "100", "29.9", "LOWER_LIMIT", "OPEN"),
            naver_item("E", "e", "100", "0.00", "EVEN", "OPEN"),
        ];
        let body = format!(r#"{{"datas":[{}]}}"#, items.join(","));
        let rates: Vec<f64> = parse_naver(&body).unwrap().iter().map(|(_, q)| q.change_rate).collect();
        assert_eq!(rates, vec![-1.2, -1.2, 29.9, -29.9, 0.0]);
        assert!(parse_naver(&body).unwrap().iter().all(|(_, q)| q.market_open));
    }

    #[test]
    fn naver_skips_broken_items() {
        let body = r#"{"datas":[{"itemCode":"005930","stockName":"삼성전자"},{"itemCode":"000660","stockName":"SK하이닉스","closePriceRaw":"abc","fluctuationsRatioRaw":"1","marketStatus":"OPEN"}]}"#;
        assert_eq!(parse_naver(body).map(|v| v.len()), Some(0));
    }

    #[test]
    fn naver_unusable_body_is_an_error_not_an_empty_result() {
        // A WAF page or truncated JSON must not turn every stock into "not found".
        assert!(parse_naver("<html>blocked</html>").is_none());
        assert!(parse_naver(r#"{"datas":null}"#).is_none());
        assert!(parse_naver(r#"{"pollingInterval":7000}"#).is_none());
        assert_eq!(parse_naver(r#"{"datas":[]}"#).map(|v| v.len()), Some(0));
    }

    const YAHOO: &str = r#"{"chart":{"result":[{"meta":{"symbol":"NVDA","shortName":"NVIDIA Corporation","currency":"USD",
        "regularMarketPrice":123.28,"chartPreviousClose":119.22,"regularMarketChangePercent":3.405,
        "currentTradingPeriod":{"regular":{"start":1797517800,"end":1797541200}}}}],"error":null}}"#;

    #[test]
    fn yahoo_quote_and_session() {
        let q = parse_yahoo(YAHOO, 1797520000).expect("quote");
        assert_eq!(q.name, "NVIDIA Corporation");
        assert_eq!(q.price, 123.28);
        assert!((q.change_rate - 3.405).abs() < 1e-9);
        assert_eq!(q.currency, "USD");
        assert!(q.market_open);
        assert!(!parse_yahoo(YAHOO, 1797600000).expect("quote").market_open);
    }

    #[test]
    fn yahoo_change_falls_back_to_previous_close() {
        let body = YAHOO.replace(r#""regularMarketChangePercent":3.405,"#, "");
        let q = parse_yahoo(&body, 0).expect("quote");
        assert!((q.change_rate - (123.28 / 119.22 - 1.0) * 100.0).abs() < 0.01);
    }

    #[test]
    fn yahoo_without_price_is_none() {
        let body = YAHOO.replace(r#""regularMarketPrice":123.28,"#, "");
        assert!(parse_yahoo(&body, 0).is_none());
        assert!(parse_yahoo(r#"{"chart":{"result":null,"error":{"code":"Not Found"}}}"#, 0).is_none());
    }

    #[test]
    fn yahoo_not_found_only_when_yahoo_says_so() {
        assert!(yahoo_says_not_found(r#"{"chart":{"result":null,"error":{"code":"Not Found","description":"x"}}}"#));
        assert!(!yahoo_says_not_found(r#"{"chart":{"result":null,"error":{"code":"Internal Server Error"}}}"#));
        assert!(!yahoo_says_not_found("<html></html>"));
    }

    #[test]
    fn yahoo_name_skips_blank_short_name() {
        let body = YAHOO.replace(r#""shortName":"NVIDIA Corporation""#, r#""shortName":"  ","longName":"NVIDIA Corp""#);
        assert_eq!(parse_yahoo(&body, 0).unwrap().name, "NVIDIA Corp");
        let body = YAHOO.replace(r#""shortName":"NVIDIA Corporation""#, r#""shortName":"""#);
        assert_eq!(parse_yahoo(&body, 0).unwrap().name, "NVDA");
    }
}

