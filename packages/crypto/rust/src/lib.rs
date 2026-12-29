//! Núcleo criptográfico de LUMEN, el mismo en el móvil (enlaces nativos) y en Node y la web
//! (WebAssembly). Solo lo usa `@lumen/crypto` (regla de código 7 de AGENTS.md).
//!
//! - Mensajería: Olm de vodozemac, por una única llamada `call(método, JSON)` para que los
//!   enlaces de cada plataforma sean mínimos.
//! - Primitivas simétricas compatibles con libsodium, para el móvil.

mod b64;
mod error;
mod notice;
mod olm;
pub mod safety;
pub mod sodium;

#[cfg(feature = "ffi")]
mod ffi;
#[cfg(feature = "wasm")]
mod wasm;

use serde::Deserialize;
use serde::de::DeserializeOwned;

pub use error::{CryptoError, Result};
pub use olm::SignedKey;

#[cfg(feature = "ffi")]
uniffi::setup_scaffolding!();

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AccountInput {
    account: String,
    #[serde(default)]
    count: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OutboundInput {
    account: String,
    identity_key: String,
    signing_key: String,
    one_time_key: SignedKey,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EncryptInput {
    session: String,
    plaintext: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MessageInput {
    session: String,
    #[serde(rename = "type")]
    kind: String,
    body: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct InboundInput {
    account: String,
    body: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoticeInput {
    key: String,
    sealed: String,
    vault: notice::Vault,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SafetyInput {
    local_name: String,
    local_identity: String,
    remote_name: String,
    remote_identity: String,
    #[serde(default)]
    scanned: String,
}

/// Llamada genérica: el método y su entrada en JSON; devuelve la salida en JSON.
pub fn call(method: &str, input: &str) -> Result<String> {
    match method {
        "account.new" => json(&olm::new_account()?),
        "account.oneTimeKeys" => {
            let i: AccountInput = parse(input)?;
            json(&olm::one_time_keys(&i.account, i.count)?)
        }
        "account.fallbackKey" => json(&olm::fallback_key(&parse::<AccountInput>(input)?.account)?),
        "session.outbound" => {
            let i: OutboundInput = parse(input)?;
            json(&serde_json::json!({
                "session": olm::outbound(&i.account, &i.identity_key, &i.signing_key, &i.one_time_key)?
            }))
        }
        "session.encrypt" => {
            let i: EncryptInput = parse(input)?;
            json(&olm::encrypt(&i.session, &i.plaintext)?)
        }
        "session.decrypt" => {
            let i: MessageInput = parse(input)?;
            json(&olm::decrypt(&i.session, &i.kind, &i.body)?)
        }
        "session.inbound" => {
            let i: InboundInput = parse(input)?;
            json(&olm::inbound(&i.account, &i.body)?)
        }
        "session.matches" => {
            let i: MessageInput = parse(input)?;
            json(&serde_json::json!({ "matches": olm::matches(&i.session, &i.body)? }))
        }
        "notice.open" => {
            let i: NoticeInput = parse(input)?;
            json(&notice::open(&i.key, &i.sealed, &i.vault)?)
        }
        "safety.number" => {
            let i: SafetyInput = parse(input)?;
            json(&safety::safety_number(
                &i.local_name,
                &i.local_identity,
                &i.remote_name,
                &i.remote_identity,
            )?)
        }
        "safety.matches" => {
            let i: SafetyInput = parse(input)?;
            json(&serde_json::json!({ "matches": safety::matches_scanned(
                &i.local_name,
                &i.local_identity,
                &i.remote_name,
                &i.remote_identity,
                &i.scanned,
            )? }))
        }
        _ => Err(CryptoError::UnknownMethod),
    }
}

fn parse<T: DeserializeOwned>(input: &str) -> Result<T> {
    serde_json::from_str(input).map_err(|_| CryptoError::BadInput)
}

fn json(value: &impl serde::Serialize) -> Result<String> {
    serde_json::to_string(value).map_err(|_| CryptoError::BadInput)
}

#[cfg(test)]
mod tests;
