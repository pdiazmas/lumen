//! Base64 estándar con relleno: el formato con el que los bytes cruzan a TypeScript.
use base64::Engine;
use base64::engine::general_purpose::STANDARD;

use crate::error::{CryptoError, Result};

pub fn encode(bytes: impl AsRef<[u8]>) -> String {
    STANDARD.encode(bytes)
}

pub fn decode(value: &str) -> Result<Vec<u8>> {
    STANDARD.decode(value).map_err(|_| CryptoError::BadInput)
}

pub fn decode_array<const N: usize>(value: &str) -> Result<[u8; N]> {
    decode(value)?.try_into().map_err(|_| CryptoError::BadInput)
}
