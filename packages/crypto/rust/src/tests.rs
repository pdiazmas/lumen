use serde_json::{Value, json};

use crate::{CryptoError, call, sodium};

fn olm(method: &str, input: Value) -> Value {
    serde_json::from_str(&call(method, &input.to_string()).unwrap()).unwrap()
}

fn olm_err(method: &str, input: Value) -> CryptoError {
    call(method, &input.to_string()).unwrap_err()
}

fn b64(text: &str) -> String {
    crate::b64::encode(text)
}

fn hex(value: &str) -> Vec<u8> {
    (0..value.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&value[i..i + 2], 16).unwrap())
        .collect()
}

/// Un dispositivo con su cuenta y una clave de un solo uso publicada.
struct Device {
    account: String,
    identity_key: String,
    signing_key: String,
}

impl Device {
    fn new() -> Self {
        let created = olm("account.new", json!({}));
        Self {
            account: created["account"].as_str().unwrap().into(),
            identity_key: created["identityKey"].as_str().unwrap().into(),
            signing_key: created["signingKey"].as_str().unwrap().into(),
        }
    }

    fn publish(&mut self, count: usize) -> Vec<Value> {
        let out = olm(
            "account.oneTimeKeys",
            json!({ "account": self.account, "count": count }),
        );
        self.account = out["account"].as_str().unwrap().into();
        out["keys"].as_array().unwrap().clone()
    }

    fn open(&self, to: &Device, key: &Value) -> String {
        olm(
            "session.outbound",
            json!({
                "account": self.account,
                "identityKey": to.identity_key,
                "signingKey": to.signing_key,
                "oneTimeKey": key,
            }),
        )["session"]
            .as_str()
            .unwrap()
            .into()
    }

    fn identity(&self) -> String {
        self.identity_key.clone()
    }
}

fn encrypt(session: &mut String, text: &str) -> Value {
    let out = olm(
        "session.encrypt",
        json!({ "session": session, "plaintext": b64(text) }),
    );
    *session = out["session"].as_str().unwrap().into();
    out
}

fn decrypt(session: &mut String, message: &Value) -> String {
    let out = olm(
        "session.decrypt",
        json!({ "session": session, "type": message["type"], "body": message["body"] }),
    );
    *session = out["session"].as_str().unwrap().into();
    String::from_utf8(crate::b64::decode(out["plaintext"].as_str().unwrap()).unwrap()).unwrap()
}

#[test]
fn una_conversacion_completa_entre_dos_dispositivos() {
    let alice = Device::new();
    let mut bob = Device::new();
    let keys = bob.publish(2);
    assert_eq!(keys.len(), 2);

    let mut alice_session = alice.open(&bob, &keys[0]);
    let first = encrypt(&mut alice_session, "hola, Bob");
    assert_eq!(first["type"], "prekey");

    let inbound = olm(
        "session.inbound",
        json!({ "account": bob.account, "body": first["body"] }),
    );
    bob.account = inbound["account"].as_str().unwrap().into();
    let mut bob_session: String = inbound["session"].as_str().unwrap().into();
    assert_eq!(inbound["identityKey"], alice.identity_key.as_str());
    assert_eq!(
        crate::b64::decode(inbound["plaintext"].as_str().unwrap()).unwrap(),
        b"hola, Bob"
    );

    // Mientras Alice no recibe respuesta, sus mensajes siguen siendo iniciales de la misma sesión.
    let second = encrypt(&mut alice_session, "¿estás?");
    assert_eq!(second["type"], "prekey");
    assert_eq!(
        olm(
            "session.matches",
            json!({ "session": bob_session, "type": "prekey", "body": second["body"] })
        )["matches"],
        true
    );
    assert_eq!(decrypt(&mut bob_session, &second), "¿estás?");

    let reply = encrypt(&mut bob_session, "sí");
    assert_eq!(reply["type"], "message");
    assert_eq!(decrypt(&mut alice_session, &reply), "sí");
    assert_eq!(encrypt(&mut alice_session, "genial")["type"], "message");

    // Un mensaje repetido no se vuelve a abrir.
    let again = olm_err(
        "session.decrypt",
        json!({ "session": alice_session, "type": reply["type"], "body": reply["body"] }),
    );
    assert_eq!(again, CryptoError::DuplicateMessage);

    // La clave de un solo uso ya está gastada: otro mensaje inicial con ella no abre sesión.
    let replay = olm_err(
        "session.inbound",
        json!({ "account": bob.account, "body": first["body"] }),
    );
    assert_eq!(replay, CryptoError::DuplicateMessage);
}

#[test]
fn una_clave_no_firmada_por_la_identidad_se_rechaza() {
    let alice = Device::new();
    let mut bob = Device::new();
    let mut mallory = Device::new();
    let mut key = mallory.publish(1).remove(0);
    key["signature"] = bob.publish(1)[0]["signature"].clone();
    assert_eq!(
        olm_err(
            "session.outbound",
            json!({
                "account": alice.account,
                "identityKey": bob.identity_key,
                "signingKey": bob.signing_key,
                "oneTimeKey": key,
            }),
        ),
        CryptoError::InvalidSignature
    );
}

#[test]
fn la_clave_de_reserva_sirve_cuando_no_quedan_de_un_solo_uso() {
    let alice = Device::new();
    let mut bob = Device::new();
    let out = olm("account.fallbackKey", json!({ "account": bob.account }));
    bob.account = out["account"].as_str().unwrap().into();
    let fallback = out["keys"][0].clone();
    let mut session = alice.open(&bob, &fallback);
    let first = encrypt(&mut session, "con la de reserva");
    let inbound = olm(
        "session.inbound",
        json!({ "account": bob.account, "body": first["body"] }),
    );
    assert_eq!(
        crate::b64::decode(inbound["plaintext"].as_str().unwrap()).unwrap(),
        b"con la de reserva"
    );
}

#[test]
fn entradas_mal_formadas_dan_un_error_generico() {
    assert_eq!(olm_err("nada", json!({})), CryptoError::UnknownMethod);
    assert_eq!(
        olm_err(
            "account.oneTimeKeys",
            json!({ "account": "{}", "count": 1 })
        ),
        CryptoError::BadInput
    );
    assert_eq!(
        olm_err(
            "account.oneTimeKeys",
            json!({ "account": "x", "count": 1, "extra": 1 })
        ),
        CryptoError::BadInput
    );
}

#[test]
fn el_numero_de_seguridad_es_el_mismo_para_los_dos() {
    let (alice, bob, eve) = (Device::new(), Device::new(), Device::new());
    let seen_by = |me: &Device, my: &str, other: &Device, their: &str| {
        olm(
            "safety.number",
            json!({ "localName": my, "localIdentity": me.identity(), "remoteName": their, "remoteIdentity": other.identity() }),
        )
    };
    let a = seen_by(&alice, "alice", &bob, "bob");
    let b = seen_by(&bob, "bob", &alice, "alice");
    assert_eq!(a["displayable"], b["displayable"]);
    assert_eq!(a["displayable"].as_str().unwrap().len(), 60);
    assert!(
        a["displayable"]
            .as_str()
            .unwrap()
            .chars()
            .all(|c| c.is_ascii_digit())
    );

    let scan = |me: &Device, my: &str, other: &Device, their: &str, scanned: &Value| {
        olm(
            "safety.matches",
            json!({ "localName": my, "localIdentity": me.identity(), "remoteName": their,
                    "remoteIdentity": other.identity(), "scanned": scanned }),
        )["matches"]
            .as_bool()
            .unwrap()
    };
    assert!(scan(&alice, "alice", &bob, "bob", &b["scannable"]));
    assert!(!scan(&alice, "alice", &bob, "bob", &a["scannable"]));
    assert!(!scan(&alice, "alice", &eve, "bob", &b["scannable"]));
    assert!(!scan(&alice, "alice", &bob, "bob", &json!("basura")));
}

/// Vectores generados con libsodium-wrappers 0.8: lo que cifra uno lo abre el otro.
#[test]
fn las_primitivas_son_compatibles_con_libsodium() {
    let key = hex("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f");
    let nonce = hex("404142434445464748494a4b4c4d4e4f5051525354555657");
    let message = "Mensaje de prueba de LUMEN".as_bytes();
    let aead =
        hex("995c6b03b18a1c36eb91a7cedde900f0f39ac9a1331506d72f7f7a2840b317a50a0a1c102a341b729df0");
    assert_eq!(
        sodium::aead_encrypt(&key, &nonce, message, b"cuenta:campo").unwrap(),
        aead
    );
    assert_eq!(
        sodium::aead_decrypt(&key, &nonce, &aead, b"cuenta:campo").unwrap(),
        message
    );
    assert_eq!(
        sodium::aead_decrypt(&key, &nonce, &aead, b"otro:campo"),
        Err(CryptoError::InvalidMessage)
    );
    assert_eq!(
        sodium::generichash(32, message, None).unwrap(),
        hex("18f7de337485b391cf02878a43bc4ddd1048f47a7ed1bd7b8144af31805f3c71")
    );
    assert_eq!(
        sodium::generichash(32, message, Some(&key)).unwrap(),
        hex("22218d716af5a510430910f567c98916434878c0c36461201ce50e8805dd4b4d")
    );
    assert_eq!(
        sodium::kdf_derive(32, 7, "lumen-ct", &key).unwrap(),
        hex("a1889b7fc4c1516d56f7319c83ea8ee991cdafbaad68549086c95afd1a0c118a")
    );
    assert_eq!(
        sodium::pwhash(
            32,
            b"frase de prueba",
            &hex("00112233445566778899aabbccddeeff"),
            1,
            8192
        )
        .unwrap(),
        hex("72ebdb92e7a820b4d09e0dca6d5fa229dc1e69d34b0a8d9c5bb33ba101a06c96")
    );
    let stored = "$argon2id$v=19$m=8,t=1,p=1$tCL/5GagjAwniPQUS7KU+Q$tEBzZFGigOcd+P/32p7VNS5Xn/OOAhYdDO0RqaK57to";
    assert!(sodium::pwhash_str_verify(
        stored,
        "contraseña de prueba".as_bytes()
    ));
    assert!(!sodium::pwhash_str_verify(stored, b"otra"));
    assert!(!sodium::pwhash_str_verify("no es un hash", b"otra"));
    let ours = sodium::pwhash_str(b"clave", 1, 8192).unwrap();
    assert!(ours.starts_with("$argon2id$v=19$") && sodium::pwhash_str_verify(&ours, b"clave"));

    let handle = sodium::stream_pull_init(
        &key,
        &hex("804aaa61ddf0721b4377d10e89741ee8f6cf3129cb3c3d26"),
    )
    .unwrap();
    let first = sodium::stream_pull(
        handle,
        &hex("f592f2d6c4e6ac7d00274eec30ae573a00237d0577578beb81dc594119"),
    )
    .unwrap();
    assert_eq!(
        (first.data.as_slice(), first.last),
        (&b"primer trozo"[..], false)
    );
    let last = sodium::stream_pull(
        handle,
        &hex("55504205cb3610a672ddbf6d488815abfe3934e93c143c7f"),
    )
    .unwrap();
    assert_eq!(
        (last.data.as_slice(), last.last),
        ("último".as_bytes(), true)
    );
    // Al acabar, el estado se borra.
    assert_eq!(
        sodium::stream_pull(handle, &[0; 17]).map(|c| c.last),
        Err(CryptoError::BadInput)
    );
}

#[test]
fn un_flujo_cifrado_aqui_se_descifra_y_detecta_cambios() {
    let key = sodium::random_bytes(32).unwrap();
    let start = sodium::stream_push_init(&key).unwrap();
    let a = sodium::stream_push(start.handle, b"uno", false).unwrap();
    let b = sodium::stream_push(start.handle, b"dos", true).unwrap();
    let pull = sodium::stream_pull_init(&key, &start.header).unwrap();
    assert_eq!(sodium::stream_pull(pull, &a).unwrap().data, b"uno");
    let mut tampered = b.clone();
    tampered[0] ^= 1;
    assert_eq!(
        sodium::stream_pull(pull, &tampered).map(|c| c.last),
        Err(CryptoError::InvalidMessage)
    );
    assert!(sodium::equal(b"igual", b"igual") && !sodium::equal(b"igual", b"igua1"));
    assert_eq!(sodium::random_bytes(0), Err(CryptoError::BadInput));
}

/// Un aviso cerrado como lo cierra el servidor.
fn seal_notice(key: &[u8], envelope: &Value) -> String {
    let nonce = [7u8; 24];
    let text = envelope.to_string();
    let sealed = sodium::aead_encrypt(key, &nonce, text.as_bytes(), b"lumen-notice").unwrap();
    crate::b64::encode([&nonce[..], &sealed].concat())
}

/// Laia escribe a Marta con la app cerrada: su móvil tiene una copia de la sesión y sus chats.
struct Away {
    laia: String,
    marta: String,
}

impl Away {
    const KEY: [u8; 32] = [9u8; 32];

    fn new() -> Self {
        let laia = Device::new();
        let mut marta = Device::new();
        let key = marta.publish(1).remove(0);
        let mut session = laia.open(&marta, &key);
        let first = encrypt(&mut session, "hola");
        let inbound = olm(
            "session.inbound",
            json!({ "account": marta.account, "body": first["body"] }),
        );
        Self {
            laia: session,
            marta: inbound["session"].as_str().unwrap().into(),
        }
    }

    fn envelope(&mut self, content: Value) -> Value {
        let mut padded = content.to_string().into_bytes();
        padded.extend([0x80, 0, 0, 0]);
        let out = olm(
            "session.encrypt",
            json!({ "session": self.laia, "plaintext": crate::b64::encode(padded) }),
        );
        self.laia = out["session"].as_str().unwrap().into();
        json!({ "from": "laia", "device": 1, "type": out["type"], "body": out["body"] })
    }

    fn open(&self, envelope: &Value) -> Result<Value, CryptoError> {
        let input = json!({
            "key": crate::b64::encode(Self::KEY),
            "sealed": seal_notice(&Self::KEY, envelope),
            "vault": {
                "me": "marta",
                "sessions": { "laia.1": [self.marta] },
                "chats": {
                    "social:laia": { "title": "Laia", "href": "/mensajes/laia?modo=social" },
                    "social:g1": {
                        "title": "Cena",
                        "href": "/mensajes/g1?modo=social",
                        "members": { "marta": null, "laia": "Laia" },
                    },
                    "social:g2": { "title": "Otro", "href": "/", "members": { "marta": null } },
                },
                "texts": {
                    "attachment": { "image": "Foto", "file": "Documento" },
                    "viewOnce": { "image": "Foto · Ver una vez" },
                    "contact": "Contacto: {name}",
                    "call": "Llamada",
                    "videoCall": "Videollamada",
                },
            },
        });
        call("notice.open", &input.to_string()).map(|out| serde_json::from_str(&out).unwrap())
    }

    fn body_of(&mut self, content: Value) -> Result<String, CryptoError> {
        let mut full = json!({ "v": 1, "mode": "social", "from": "laia", "to": "marta" });
        full.as_object_mut()
            .unwrap()
            .extend(content.as_object().unwrap().clone());
        let envelope = self.envelope(full);
        self.open(&envelope)
            .map(|notice| notice["body"].as_str().unwrap().into())
    }
}

#[test]
fn un_aviso_dice_quien_escribe_y_que() {
    let mut away = Away::new();
    let text = json!({
        "v": 1, "kind": "text", "mode": "social", "from": "laia", "to": "marta", "text": "¿Cenamos?",
    });
    let envelope = away.envelope(text);
    let expected =
        json!({ "title": "Laia", "body": "¿Cenamos?", "href": "/mensajes/laia?modo=social" });
    assert_eq!(away.open(&envelope), Ok(expected.clone()));
    // No gasta nada: la app lo recibe después con la misma sesión.
    assert_eq!(away.open(&envelope), Ok(expected));
    // Y los siguientes se abren aunque la app siga cerrada.
    assert_eq!(
        away.body_of(json!({ "kind": "text", "text": "Venga" })),
        Ok("Venga".into())
    );
}

#[test]
fn un_aviso_resume_lo_que_no_es_texto() {
    let mut away = Away::new();
    let photo = json!({ "type": "image" });
    for (content, body) in [
        (
            json!({ "kind": "text", "groupId": "g1", "text": "yo voy" }),
            "Laia: yo voy",
        ),
        (json!({ "kind": "attachment", "attachment": photo }), "Foto"),
        (
            json!({ "kind": "attachment", "attachment": photo, "caption": "La playa" }),
            "La playa",
        ),
        (
            json!({ "kind": "attachment", "attachment": photo, "caption": "x", "viewOnce": true }),
            "Foto · Ver una vez",
        ),
        (
            json!({ "kind": "attachment", "attachment": { "type": "file", "name": "a\u{202e}fdp.exe" } }),
            "afdp.exe",
        ),
        (
            json!({ "kind": "contact", "contact": { "username": "pol" } }),
            "Contacto: @pol",
        ),
        (
            json!({ "kind": "poll", "poll": { "question": "¿Cuándo?" } }),
            "📊 ¿Cuándo?",
        ),
        (
            json!({ "kind": "event", "event": { "title": "Cena" } }),
            "📅 Cena",
        ),
        (
            json!({ "kind": "call", "action": "invite", "video": true }),
            "Videollamada",
        ),
    ] {
        assert_eq!(away.body_of(content), Ok(body.into()));
    }
}

#[test]
fn un_aviso_que_no_se_reconoce_se_queda_generico() {
    let mut away = Away::new();
    let text = |extra: Value| {
        let mut content = json!({ "kind": "text", "text": "hola" });
        content
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        content
    };
    for content in [
        // Un chat que no está en la copia: oculto, una solicitud o de Citas.
        text(json!({ "mode": "dating" })),
        // Un grupo en el que no está.
        text(json!({ "groupId": "g2" })),
        // Un sobre que era para otra persona, o que dice ser de otra.
        text(json!({ "to": "pol" })),
        text(json!({ "from": "pol" })),
        text(json!({ "conversationWith": "pol" })),
        json!({ "kind": "reaction" }),
        json!({ "kind": "call", "action": "end", "video": false }),
    ] {
        assert_eq!(away.body_of(content), Err(CryptoError::InvalidMessage));
    }
    let mut unknown = away.envelope(text(json!({})));
    unknown["device"] = json!(2);
    assert_eq!(away.open(&unknown), Err(CryptoError::InvalidMessage));
}
