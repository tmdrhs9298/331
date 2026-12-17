//! Current weather, today's range and air quality for one point in Korea (Open-Meteo, no key).

use serde::Serialize;
use serde_json::Value;

const FORECAST_URL: &str = "https://api.open-meteo.com/v1/forecast";
const AIR_URL: &str = "https://air-quality-api.open-meteo.com/v1/air-quality";

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Weather {
    pub temperature: f64,
    pub apparent: f64,
    /// WMO weather interpretation code.
    pub code: i32,
    pub is_day: bool,
    pub today_max: f64,
    pub today_min: f64,
    pub precip_prob: Option<f64>,
    pub pm10: Option<f64>,
    pub pm25: Option<f64>,
}

/// The widget only offers Korean regions; anything else is a corrupt or hand-edited setting.
pub fn valid_coords(lat: f64, lon: f64) -> bool {
    (33.0..=39.0).contains(&lat) && (124.0..=132.0).contains(&lon)
}

fn num(v: Option<&Value>) -> Option<f64> {
    v.and_then(Value::as_f64).filter(|n| n.is_finite())
}

fn first(root: &Value, daily_key: &str) -> Option<f64> {
    num(root.pointer(&format!("/daily/{daily_key}/0")))
}

pub fn parse_forecast(body: &str) -> Option<Weather> {
    let root: Value = serde_json::from_str(body).ok()?;
    let cur = root.get("current")?;
    Some(Weather {
        temperature: num(cur.get("temperature_2m"))?,
        apparent: num(cur.get("apparent_temperature"))?,
        code: cur.get("weather_code").and_then(Value::as_i64).and_then(|c| i32::try_from(c).ok())?,
        is_day: cur.get("is_day").and_then(Value::as_i64).unwrap_or(1) == 1,
        today_max: first(&root, "temperature_2m_max")?,
        today_min: first(&root, "temperature_2m_min")?,
        precip_prob: first(&root, "precipitation_probability_max"),
        pm10: None,
        pm25: None,
    })
}

pub fn parse_air(body: &str) -> (Option<f64>, Option<f64>) {
    let Ok(root) = serde_json::from_str::<Value>(body) else { return (None, None) };
    let cur = root.get("current");
    let pick = |k: &str| num(cur.and_then(|c| c.get(k))).filter(|v| *v >= 0.0);
    (pick("pm10"), pick("pm2_5"))
}

async fn get_text(client: &reqwest::Client, url: String) -> Option<String> {
    let resp = client.get(url).header("Accept", "application/json").send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.text().await.ok()
}

pub async fn fetch(client: &reqwest::Client, lat: f64, lon: f64) -> Result<Weather, String> {
    if !valid_coords(lat, lon) {
        return Err("날씨 지역이 올바르지 않아요. 설정에서 지역을 다시 골라 주세요.".into());
    }
    let forecast = format!(
        "{FORECAST_URL}?latitude={lat:.4}&longitude={lon:.4}\
         &current=temperature_2m,apparent_temperature,weather_code,is_day\
         &daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max\
         &timezone=Asia%2FSeoul&forecast_days=1"
    );
    let air = format!("{AIR_URL}?latitude={lat:.4}&longitude={lon:.4}&current=pm10,pm2_5&timezone=Asia%2FSeoul");
    let (f, a) = futures_util::join!(get_text(client, forecast), get_text(client, air));
    let mut weather = f
        .as_deref()
        .and_then(parse_forecast)
        .ok_or_else(|| "날씨를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.".to_string())?;
    // Air quality is a nice-to-have: without it the widget simply leaves those items out.
    (weather.pm10, weather.pm25) = a.as_deref().map(parse_air).unwrap_or((None, None));
    Ok(weather)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FORECAST: &str = r#"{"current":{"time":"2026-12-17T19:30","temperature_2m":4.9,"apparent_temperature":1.4,"weather_code":2,"is_day":0},
        "daily":{"time":["2026-12-17"],"temperature_2m_max":[7.1],"temperature_2m_min":[-1.2],"precipitation_probability_max":[10]}}"#;

    #[test]
    fn forecast_fields() {
        let f = parse_forecast(FORECAST).expect("forecast");
        assert_eq!(f.temperature, 4.9);
        assert_eq!(f.apparent, 1.4);
        assert_eq!(f.code, 2);
        assert!(!f.is_day);
        assert_eq!(f.today_max, 7.1);
        assert_eq!(f.today_min, -1.2);
        assert_eq!(f.precip_prob, Some(10.0));
        assert_eq!((f.pm10, f.pm25), (None, None));
    }

    #[test]
    fn forecast_without_daily_values_is_none() {
        let body = FORECAST.replace("[7.1]", "[]");
        assert!(parse_forecast(&body).is_none());
        assert!(parse_forecast("<html>").is_none());
        let body = FORECAST.replace(r#""temperature_2m":4.9,"#, "");
        assert!(parse_forecast(&body).is_none());
    }

    #[test]
    fn forecast_precipitation_is_optional() {
        let body = FORECAST.replace("[10]", "[null]");
        assert_eq!(parse_forecast(&body).expect("forecast").precip_prob, None);
    }

    #[test]
    fn air_quality() {
        assert_eq!(parse_air(r#"{"current":{"pm10":41.0,"pm2_5":22.5}}"#), (Some(41.0), Some(22.5)));
        assert_eq!(parse_air(r#"{"current":{"pm10":41.0,"pm2_5":null}}"#), (Some(41.0), None));
        assert_eq!(parse_air("oops"), (None, None));
    }

    #[test]
    fn coordinates_inside_korea_only() {
        assert!(valid_coords(37.5, 127.0));
        assert!(valid_coords(33.25, 126.5));
        assert!(!valid_coords(0.0, 0.0));
        assert!(!valid_coords(37.5, 200.0));
        assert!(!valid_coords(f64::NAN, 127.0));
    }
}
