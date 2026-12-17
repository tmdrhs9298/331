//! One-shot REST snapshot of tickers. Done in Rust so the webview never needs CORS.

use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
struct RawTicker {
    market: String,
    trade_price: f64,
    #[serde(default)]
    signed_change_rate: f64,
    #[serde(default)]
    change: String,
    #[serde(default)]
    trade_timestamp: Option<i64>,
    #[serde(default)]
    timestamp: Option<i64>,
}

#[derive(Serialize)]
pub struct Ticker {
    code: String,
    trade_price: f64,
    signed_change_rate: f64,
    change: String,
    timestamp: i64,
}

fn base_url(exchange: &str) -> Result<&'static str, String> {
    match exchange {
        "upbit" => Ok("https://api.upbit.com/v1/ticker"),
        "bithumb" => Ok("https://api.bithumb.com/v1/ticker"),
        _ => Err("지원하지 않는 거래소입니다.".into()),
    }
}

fn valid_code(code: &str) -> bool {
    code.len() <= 16
        && code.starts_with("KRW-")
        && code.len() > 4
        && code[4..].bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

pub async fn fetch(client: &reqwest::Client, exchange: &str, codes: &[String]) -> Result<Vec<Ticker>, String> {
    let url = base_url(exchange)?;
    if codes.is_empty() || codes.len() > 10 || !codes.iter().all(|c| valid_code(c)) {
        return Err("요청한 마켓 코드가 올바르지 않아요.".into());
    }
    let response = client
        // Codes are validated above (KRW-[A-Z0-9]+), so they are URL-safe as-is.
        .get(format!("{url}?markets={}", codes.join(",")))
        .header("Accept", "application/json")
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "시세 서버 응답이 늦어요. 잠시 후 다시 시도합니다.".to_string()
            } else {
                "시세 서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.".to_string()
            }
        })?;
    let status = response.status();
    if status.as_u16() == 429 {
        return Err("요청이 많아 잠시 제한되었어요. 곧 자동으로 다시 시도합니다.".into());
    }
    if !status.is_success() {
        return Err(format!("시세 서버가 요청을 처리하지 못했어요. (HTTP {})", status.as_u16()));
    }
    let raw: Vec<RawTicker> = response
        .json()
        .await
        .map_err(|_| "시세 데이터 형식이 예상과 달라요.".to_string())?;
    Ok(raw
        .into_iter()
        .filter(|t| t.trade_price.is_finite() && t.trade_price > 0.0)
        .map(|t| Ticker {
            code: t.market,
            trade_price: t.trade_price,
            signed_change_rate: if t.signed_change_rate.is_finite() { t.signed_change_rate } else { 0.0 },
            change: t.change,
            timestamp: t.trade_timestamp.or(t.timestamp).unwrap_or(0),
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::valid_code;

    #[test]
    fn market_codes() {
        assert!(valid_code("KRW-USDT"));
        assert!(valid_code("KRW-BTC"));
        assert!(!valid_code("KRW-"));
        assert!(!valid_code("USDT-KRW"));
        assert!(!valid_code("KRW-usdt"));
        assert!(!valid_code("KRW-BTC&x=1"));
    }
}
