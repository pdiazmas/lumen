//! Enlaces UniFFI para el módulo nativo `lumen-crypto` de iOS (Swift) y Android (Kotlin).
use crate::error::CryptoError;
use crate::sodium;

type Result<T> = std::result::Result<T, CryptoError>;

#[derive(uniffi::Record)]
pub struct StreamStart {
    pub handle: u64,
    pub header: Vec<u8>,
}

#[derive(uniffi::Record)]
pub struct StreamChunk {
    pub data: Vec<u8>,
    pub last: bool,
}

#[uniffi::export]
pub fn olm_call(method: String, input: String) -> Result<String> {
    crate::call(&method, &input)
}

#[uniffi::export]
pub fn random_bytes(length: u32) -> Result<Vec<u8>> {
    sodium::random_bytes(length)
}

#[uniffi::export]
pub fn aead_encrypt(
    key: Vec<u8>,
    nonce: Vec<u8>,
    message: Vec<u8>,
    context: Vec<u8>,
) -> Result<Vec<u8>> {
    sodium::aead_encrypt(&key, &nonce, &message, &context)
}

#[uniffi::export]
pub fn aead_decrypt(
    key: Vec<u8>,
    nonce: Vec<u8>,
    ciphertext: Vec<u8>,
    context: Vec<u8>,
) -> Result<Vec<u8>> {
    sodium::aead_decrypt(&key, &nonce, &ciphertext, &context)
}

#[uniffi::export]
pub fn generichash(length: u32, message: Vec<u8>, key: Option<Vec<u8>>) -> Result<Vec<u8>> {
    sodium::generichash(length, &message, key.as_deref())
}

#[uniffi::export]
pub fn kdf_derive(length: u32, subkey_id: u64, context: String, key: Vec<u8>) -> Result<Vec<u8>> {
    sodium::kdf_derive(length, subkey_id, &context, &key)
}

#[uniffi::export]
pub fn pwhash(
    length: u32,
    password: Vec<u8>,
    salt: Vec<u8>,
    opslimit: u64,
    memlimit: u64,
) -> Result<Vec<u8>> {
    sodium::pwhash(length, &password, &salt, opslimit, memlimit)
}

#[uniffi::export]
pub fn pwhash_str(password: Vec<u8>, opslimit: u64, memlimit: u64) -> Result<String> {
    sodium::pwhash_str(&password, opslimit, memlimit)
}

#[uniffi::export]
pub fn pwhash_str_verify(stored: String, password: Vec<u8>) -> bool {
    sodium::pwhash_str_verify(&stored, &password)
}

#[uniffi::export]
pub fn equal(a: Vec<u8>, b: Vec<u8>) -> bool {
    sodium::equal(&a, &b)
}

#[uniffi::export]
pub fn stream_push_init(key: Vec<u8>) -> Result<StreamStart> {
    let start = sodium::stream_push_init(&key)?;
    Ok(StreamStart {
        handle: start.handle,
        header: start.header,
    })
}

#[uniffi::export]
pub fn stream_push(handle: u64, chunk: Vec<u8>, last: bool) -> Result<Vec<u8>> {
    sodium::stream_push(handle, &chunk, last)
}

#[uniffi::export]
pub fn stream_pull_init(key: Vec<u8>, header: Vec<u8>) -> Result<u64> {
    sodium::stream_pull_init(&key, &header)
}

#[uniffi::export]
pub fn stream_pull(handle: u64, chunk: Vec<u8>) -> Result<StreamChunk> {
    let chunk = sodium::stream_pull(handle, &chunk)?;
    Ok(StreamChunk {
        data: chunk.data,
        last: chunk.last,
    })
}

#[uniffi::export]
pub fn stream_free(handle: u64) {
    sodium::stream_free(handle);
}
