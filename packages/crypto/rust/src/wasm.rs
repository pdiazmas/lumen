//! Enlace WebAssembly para Node (pruebas y herramientas) y la web: solo la mensajería; las
//! primitivas simétricas ahí las da libsodium.
use wasm_bindgen::prelude::*;

/// Devuelve el JSON de salida o lanza un error cuyo mensaje es el código (`INVALID_MESSAGE`…).
#[wasm_bindgen(js_name = olmCall)]
pub fn olm_call(method: &str, input: &str) -> Result<String, JsError> {
    crate::call(method, input).map_err(|error| JsError::new(error.code()))
}
