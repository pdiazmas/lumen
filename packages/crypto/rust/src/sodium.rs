//! Primitivas simétricas compatibles byte a byte con libsodium (implementación dryoc). En el
//! servidor y en la web se usa libsodium; en el móvil, donde Hermes no tiene WebAssembly, estas.
//! Lo que cifra una se descifra con la otra (lo comprueban las pruebas del paquete).
use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};

use dryoc::classic::crypto_aead_xchacha20poly1305_ietf as aead;
use dryoc::classic::crypto_secretstream_xchacha20poly1305 as stream;
use dryoc::classic::{crypto_generichash, crypto_kdf, crypto_pwhash};
use dryoc::constants::{
    CRYPTO_AEAD_XCHACHA20POLY1305_IETF_ABYTES, CRYPTO_SECRETSTREAM_XCHACHA20POLY1305_ABYTES,
    CRYPTO_SECRETSTREAM_XCHACHA20POLY1305_TAG_FINAL,
    CRYPTO_SECRETSTREAM_XCHACHA20POLY1305_TAG_MESSAGE,
};
use subtle::ConstantTimeEq;

use crate::error::{CryptoError, Result};

/// Lo más que se pide de una vez a randombytes, como en `@lumen/crypto`.
const MAX_RANDOM_BYTES: u32 = 1 << 20;

pub fn random_bytes(length: u32) -> Result<Vec<u8>> {
    if length == 0 || length > MAX_RANDOM_BYTES {
        return Err(CryptoError::BadInput);
    }
    let mut out = vec![0u8; length as usize];
    getrandom::fill(&mut out).map_err(|_| CryptoError::BadInput)?;
    Ok(out)
}

pub fn aead_encrypt(key: &[u8], nonce: &[u8], message: &[u8], context: &[u8]) -> Result<Vec<u8>> {
    let mut out = vec![0u8; message.len() + CRYPTO_AEAD_XCHACHA20POLY1305_IETF_ABYTES];
    aead::crypto_aead_xchacha20poly1305_ietf_encrypt(
        &mut out,
        message,
        Some(context),
        &array(nonce)?,
        &array(key)?,
    )
    .map_err(|_| CryptoError::BadInput)?;
    Ok(out)
}

pub fn aead_decrypt(
    key: &[u8],
    nonce: &[u8],
    ciphertext: &[u8],
    context: &[u8],
) -> Result<Vec<u8>> {
    let length = ciphertext
        .len()
        .checked_sub(CRYPTO_AEAD_XCHACHA20POLY1305_IETF_ABYTES)
        .ok_or(CryptoError::InvalidMessage)?;
    let mut out = vec![0u8; length];
    aead::crypto_aead_xchacha20poly1305_ietf_decrypt(
        &mut out,
        ciphertext,
        Some(context),
        &array(nonce)?,
        &array(key)?,
    )
    .map_err(|_| CryptoError::InvalidMessage)?;
    Ok(out)
}

/// BLAKE2b con clave opcional.
pub fn generichash(length: u32, message: &[u8], key: Option<&[u8]>) -> Result<Vec<u8>> {
    let mut out = vec![0u8; length as usize];
    crypto_generichash::crypto_generichash(&mut out, message, key)
        .map_err(|_| CryptoError::BadInput)?;
    Ok(out)
}

pub fn kdf_derive(length: u32, subkey_id: u64, context: &str, key: &[u8]) -> Result<Vec<u8>> {
    let mut out = vec![0u8; length as usize];
    crypto_kdf::crypto_kdf_derive_from_key(
        &mut out,
        subkey_id,
        &array(context.as_bytes())?,
        &array(key)?,
    )
    .map_err(|_| CryptoError::BadInput)?;
    Ok(out)
}

/// Argon2id 1.3 con sal y parámetros explícitos (claves de copias de seguridad).
pub fn pwhash(
    length: u32,
    password: &[u8],
    salt: &[u8],
    opslimit: u64,
    memlimit: u64,
) -> Result<Vec<u8>> {
    let mut out = vec![0u8; length as usize];
    crypto_pwhash::crypto_pwhash(
        &mut out,
        password,
        salt,
        opslimit,
        usize::try_from(memlimit).map_err(|_| CryptoError::BadInput)?,
        crypto_pwhash::PasswordHashAlgorithm::Argon2id13,
    )
    .map_err(|_| CryptoError::BadInput)?;
    Ok(out)
}

/// Hash Argon2id en el formato de texto de libsodium (`$argon2id$v=19$…`).
pub fn pwhash_str(password: &[u8], opslimit: u64, memlimit: u64) -> Result<String> {
    crypto_pwhash::crypto_pwhash_str(
        password,
        opslimit,
        usize::try_from(memlimit).map_err(|_| CryptoError::BadInput)?,
    )
    .map_err(|_| CryptoError::BadInput)
}

/// Nunca falla: un hash mal formado es una contraseña que no coincide.
pub fn pwhash_str_verify(stored: &str, password: &[u8]) -> bool {
    crypto_pwhash::crypto_pwhash_str_verify(stored, password).is_ok()
}

pub fn equal(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && bool::from(a.ct_eq(b))
}

/// Cifrado por trozos (secretstream XChaCha20-Poly1305). El estado vive aquí, identificado por
/// un número, porque cruza el puente nativo trozo a trozo; se borra al acabar o con `stream_free`.
static STREAMS: Mutex<Option<HashMap<u64, stream::State>>> = Mutex::new(None);
static NEXT_STREAM: AtomicU64 = AtomicU64::new(1);

pub struct StreamStart {
    pub handle: u64,
    pub header: Vec<u8>,
}

pub struct StreamChunk {
    pub data: Vec<u8>,
    pub last: bool,
}

pub fn stream_push_init(key: &[u8]) -> Result<StreamStart> {
    let mut state = stream::State::new();
    let mut header = stream::Header::default();
    stream::crypto_secretstream_xchacha20poly1305_init_push(&mut state, &mut header, &array(key)?);
    Ok(StreamStart {
        handle: keep(state),
        header: header.to_vec(),
    })
}

pub fn stream_push(handle: u64, chunk: &[u8], last: bool) -> Result<Vec<u8>> {
    let tag = if last {
        CRYPTO_SECRETSTREAM_XCHACHA20POLY1305_TAG_FINAL
    } else {
        CRYPTO_SECRETSTREAM_XCHACHA20POLY1305_TAG_MESSAGE
    };
    let mut out = vec![0u8; chunk.len() + CRYPTO_SECRETSTREAM_XCHACHA20POLY1305_ABYTES];
    with_stream(handle, last, |state| {
        stream::crypto_secretstream_xchacha20poly1305_push(state, &mut out, chunk, None, tag)
            .map_err(|_| CryptoError::BadInput)
    })?;
    Ok(out)
}

pub fn stream_pull_init(key: &[u8], header: &[u8]) -> Result<u64> {
    let mut state = stream::State::new();
    stream::crypto_secretstream_xchacha20poly1305_init_pull(
        &mut state,
        &array(header)?,
        &array(key)?,
    );
    Ok(keep(state))
}

pub fn stream_pull(handle: u64, chunk: &[u8]) -> Result<StreamChunk> {
    let length = chunk
        .len()
        .checked_sub(CRYPTO_SECRETSTREAM_XCHACHA20POLY1305_ABYTES)
        .ok_or(CryptoError::InvalidMessage)?;
    let mut data = vec![0u8; length];
    let mut tag = 0u8;
    let mut last = false;
    with_stream(handle, false, |state| {
        stream::crypto_secretstream_xchacha20poly1305_pull(state, &mut data, &mut tag, chunk, None)
            .map_err(|_| CryptoError::InvalidMessage)?;
        last = tag == CRYPTO_SECRETSTREAM_XCHACHA20POLY1305_TAG_FINAL;
        Ok(())
    })?;
    if last {
        stream_free(handle);
    }
    Ok(StreamChunk { data, last })
}

pub fn stream_free(handle: u64) {
    if let Ok(mut streams) = STREAMS.lock() {
        streams.get_or_insert_with(HashMap::new).remove(&handle);
    }
}

fn keep(state: stream::State) -> u64 {
    let handle = NEXT_STREAM.fetch_add(1, Ordering::Relaxed);
    let mut streams = STREAMS.lock().unwrap_or_else(|e| e.into_inner());
    streams
        .get_or_insert_with(HashMap::new)
        .insert(handle, state);
    handle
}

/// Ejecuta sobre el estado de un flujo. Un error de autenticación o el último trozo lo borran:
/// un flujo dañado no se puede seguir leyendo.
fn with_stream(
    handle: u64,
    finish: bool,
    run: impl FnOnce(&mut stream::State) -> Result<()>,
) -> Result<()> {
    let mut streams = STREAMS.lock().unwrap_or_else(|e| e.into_inner());
    let streams = streams.get_or_insert_with(HashMap::new);
    let state = streams.get_mut(&handle).ok_or(CryptoError::BadInput)?;
    let result = run(state);
    if finish || result.is_err() {
        streams.remove(&handle);
    }
    result
}

fn array<const N: usize>(bytes: &[u8]) -> Result<[u8; N]> {
    bytes.try_into().map_err(|_| CryptoError::BadInput)
}
