//! The API-key route: the Claude API (official Rust SDK) and the OpenAI Responses API.

use anthropic::types::beta::messages::{
    BetaBase64ImageSourceMediaType, BetaContentBlockParam, BetaEffortLevel, BetaFallbacksParam, BetaImageBlockParamSource,
    BetaJsonOutputFormat, BetaMessageContentParam, BetaMessageParam, BetaOutputConfig, BetaStopReason, BetaThinkingConfigParam,
    MessageCreateParams,
};
use anthropic::types::beta::AnthropicBeta;
use serde_json::{json, Value};

pub const CLAUDE_MODEL: &str = "claude-opus-5-5";
pub const OPENAI_MODEL: &str = "gpt-6.3-astra";

fn http_message(status: u16, body: &str) -> String {
    let lower = body.to_lowercase();
    match status {
        401 | 403 => "The API key was refused.".into(),
        429 => "Rate limited, try again in a minute.".into(),
        _ if lower.contains("credit balance") => "The Claude Console organization has no credits.".into(),
        _ if lower.contains("insufficient_quota") || lower.contains("billing") => "The OpenAI account has no credits.".into(),
        _ => format!("The request failed ({status})."),
    }
}

/// Claude: images and the prompt in one user message, the answer constrained to `schema`.
pub async fn claude(key: &str, model: Option<&str>, prompt: &str, images_b64: &[String], schema: &Value) -> Result<Value, String> {
    let client = anthropic::Client::new(key).map_err(|e| format!("The API key cannot be used: {e}"))?;
    let mut content: Vec<BetaContentBlockParam> = images_b64
        .iter()
        .map(|b64| BetaContentBlockParam::image(BetaImageBlockParamSource::base64(b64.clone(), BetaBase64ImageSourceMediaType::Png)))
        .collect();
    content.push(BetaContentBlockParam::text(prompt));
    let params = MessageCreateParams::new(
        model.unwrap_or(CLAUDE_MODEL).to_string(),
        [BetaMessageParam::user(BetaMessageContentParam::Blocks(content))],
        16000,
    )
    .thinking(BetaThinkingConfigParam::adaptive())
    .output_config(
        BetaOutputConfig::new()
            .effort(BetaEffortLevel::Medium)
            .format(BetaJsonOutputFormat::new(schema.clone())),
    )
    .fallbacks(BetaFallbacksParam::Default)
    .betas(vec![AnthropicBeta::ServerSideFallback2026_07_01]);

    let message = client.beta().messages().create(params).await.map_err(|e| match &e {
        anthropic::CallError::Api(api) => http_message(api.status().as_u16(), &api.to_string()),
        anthropic::CallError::Timeout(_) | anthropic::CallError::Connection(_) => "Could not reach the Claude API.".into(),
        other => format!("The Claude API request failed: {other}"),
    })?;
    if message.stop_reason == Some(BetaStopReason::Refusal) {
        return Err("The model declined to read this image.".into());
    }
    let text = message.text();
    serde_json::from_str(text.trim()).map_err(|_| "The Claude API returned an answer that is not JSON.".into())
}

/// The body of an OpenAI Responses API request.
pub fn openai_body(model: Option<&str>, prompt: &str, images_b64: &[String], schema: &Value) -> Value {
    let mut content = vec![json!({ "type": "input_text", "text": prompt })];
    content.extend(images_b64.iter().map(|b64| json!({ "type": "input_image", "image_url": format!("data:image/png;base64,{b64}") })));
    json!({
        "model": model.unwrap_or(OPENAI_MODEL),
        "input": [{ "role": "user", "content": content }],
        "text": { "format": { "type": "json_schema", "name": "tab", "schema": schema, "strict": true } },
    })
}

/// The answer in an OpenAI Responses API reply.
pub fn openai_answer(reply: &Value) -> Result<Value, String> {
    let parts = reply["output"].as_array().into_iter().flatten().filter(|o| o["type"] == "message").flat_map(|o| o["content"].as_array().into_iter().flatten());
    for part in parts {
        if part["type"] == "refusal" {
            return Err("The model declined to read this image.".into());
        }
        if part["type"] == "output_text" {
            let text = part["text"].as_str().unwrap_or_default();
            return serde_json::from_str(text.trim()).map_err(|_| "OpenAI returned an answer that is not JSON.".into());
        }
    }
    Err("OpenAI returned no answer.".into())
}

pub async fn openai(key: &str, model: Option<&str>, prompt: &str, images_b64: &[String], schema: &Value) -> Result<Value, String> {
    let res = reqwest::Client::new()
        .post("https://api.openai.com/v1/responses")
        .bearer_auth(key)
        .json(&openai_body(model, prompt, images_b64, schema))
        .send()
        .await
        .map_err(|_| "Could not reach the OpenAI API.".to_string())?;
    let status = res.status().as_u16();
    let body = res.text().await.unwrap_or_default();
    if !(200..300).contains(&status) {
        return Err(http_message(status, &body));
    }
    let reply: Value = serde_json::from_str(&body).map_err(|_| "OpenAI sent a reply that could not be read.".to_string())?;
    openai_answer(&reply)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn openai_body_has_the_prompt_images_and_a_strict_schema() {
        let b = openai_body(None, "read", &["AAA".into()], &json!({ "type": "object" }));
        assert_eq!(b["model"], OPENAI_MODEL);
        assert_eq!(b["input"][0]["content"][0], json!({ "type": "input_text", "text": "read" }));
        assert_eq!(b["input"][0]["content"][1]["image_url"], "data:image/png;base64,AAA");
        assert_eq!(b["text"]["format"]["strict"], true);
    }

    #[test]
    fn openai_answer_reads_output_text_and_reports_refusals() {
        let ok = json!({ "output": [{ "type": "reasoning" }, { "type": "message", "content": [{ "type": "output_text", "text": "{\"a\":1}" }] }] });
        assert_eq!(openai_answer(&ok).unwrap(), json!({ "a": 1 }));
        let no = json!({ "output": [{ "type": "message", "content": [{ "type": "refusal", "refusal": "no" }] }] });
        assert_eq!(openai_answer(&no).unwrap_err(), "The model declined to read this image.");
    }

    #[test]
    fn http_errors_become_messages_for_the_user() {
        assert_eq!(http_message(401, ""), "The API key was refused.");
        assert_eq!(http_message(400, "Your credit balance is too low"), "The Claude Console organization has no credits.");
    }
}
