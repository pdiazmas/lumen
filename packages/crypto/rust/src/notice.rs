//! Lo que enseña un aviso con la app cerrada (D-298). La extensión de avisos del iPhone no abre la
//! base de los chats: lee una copia de solo lectura (`Vault`) que la app le deja al salir. Aquí se abre
//! el mensaje con ella sin guardar nada, así que la app lo recibe después como siempre. Lo que no se
//! reconoce es un error, y entonces el aviso se queda con su texto genérico.
use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::error::{CryptoError, Result};
use crate::{b64, olm, sodium};

/// Liga lo cifrado a los avisos: no vale en otro sitio.
const CONTEXT: &[u8] = b"lumen-notice";
const NONCE_BYTES: usize = 24;
/// Con lo que empieza el relleno de cada mensaje (`padding.ts` de @lumen/messaging).
const PADDING_START: u8 = 0x80;

/// Lo que la app deja a la extensión. Solo entran los chats que se pueden enseñar: ni ocultos, ni
/// solicitudes, ni los de Citas.
#[derive(Deserialize)]
pub struct Vault {
    /// La cuenta abierta en el móvil.
    me: String,
    /// Sesiones Olm de cada dispositivo (`cuenta.dispositivo`): la que se usa y la anterior.
    sessions: HashMap<String, Vec<String>>,
    /// Por modo y contacto o grupo (`social:id`).
    chats: HashMap<String, Chat>,
    texts: Texts,
}

#[derive(Deserialize)]
struct Chat {
    title: String,
    href: String,
    /// En un grupo, el nombre de cada miembro, si se sabe.
    members: Option<HashMap<String, Option<String>>>,
}

/// Los textos en el idioma de la app.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Texts {
    /// Por tipo de archivo (`image`, `voice`…).
    attachment: HashMap<String, String>,
    view_once: HashMap<String, String>,
    /// Con `{name}` donde va el nombre.
    contact: String,
    call: String,
    video_call: String,
}

/// Lo que manda el servidor dentro del aviso, cifrado para este móvil.
#[derive(Deserialize)]
struct Envelope {
    from: String,
    device: u32,
    #[serde(rename = "type")]
    kind: String,
    body: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Content {
    mode: String,
    group_id: Option<String>,
    /// Solo lo llevan las copias a los otros móviles de quien escribe.
    conversation_with: Option<String>,
    from: Option<String>,
    to: Option<String>,
    #[serde(flatten)]
    body: Body,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Body {
    Text {
        text: String,
    },
    #[serde(rename_all = "camelCase")]
    Attachment {
        attachment: Attachment,
        caption: Option<String>,
        #[serde(default)]
        view_once: bool,
    },
    Contact {
        contact: Contact,
    },
    Poll {
        poll: Poll,
    },
    Event {
        event: Event,
    },
    Call {
        action: String,
        video: bool,
    },
}

#[derive(Deserialize)]
struct Attachment {
    #[serde(rename = "type")]
    kind: String,
    name: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Contact {
    username: String,
    display_name: Option<String>,
}

#[derive(Deserialize)]
struct Poll {
    question: String,
}

#[derive(Deserialize)]
struct Event {
    title: String,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct Notice {
    pub title: String,
    pub body: String,
    /// El chat que abre al tocarlo.
    pub href: String,
}

pub fn open(key: &str, sealed: &str, vault: &Vault) -> Result<Notice> {
    let envelope = unseal(key, sealed)?;
    let content = decrypt(&envelope, vault)?;
    let from_sender = content.from.as_ref() == Some(&envelope.from);
    let for_me = content.to.as_ref() == Some(&vault.me);
    if !from_sender || !for_me || content.conversation_with.is_some() {
        return Err(CryptoError::InvalidMessage);
    }
    let peer = content.group_id.as_ref().unwrap_or(&envelope.from);
    let chat = vault
        .chats
        .get(&format!("{}:{peer}", content.mode))
        .filter(|chat| chat.members.is_some() == content.group_id.is_some())
        .ok_or(CryptoError::InvalidMessage)?;
    let text = summary(&content.body, &vault.texts)?;
    let body = match &chat.members {
        None => text,
        // Quien ya no está en el grupo no puede escribir en él.
        Some(members) => match members.get(&envelope.from) {
            None => return Err(CryptoError::InvalidMessage),
            Some(None) => text,
            Some(Some(name)) => format!("{name}: {text}"),
        },
    };
    Ok(Notice {
        title: plain(&chat.title),
        body: plain(&body),
        href: chat.href.clone(),
    })
}

fn unseal(key: &str, sealed: &str) -> Result<Envelope> {
    let sealed = b64::decode(sealed)?;
    let (nonce, ciphertext) = sealed
        .split_at_checked(NONCE_BYTES)
        .ok_or(CryptoError::InvalidMessage)?;
    let opened = sodium::aead_decrypt(&b64::decode(key)?, nonce, ciphertext, CONTEXT)?;
    parse(&opened)
}

fn decrypt(envelope: &Envelope, vault: &Vault) -> Result<Content> {
    let sender = format!("{}.{}", envelope.from, envelope.device);
    let sessions = vault.sessions.get(&sender).map_or(&[][..], Vec::as_slice);
    let opened = sessions
        .iter()
        .find_map(|session| olm::decrypt(session, &envelope.kind, &envelope.body).ok())
        .ok_or(CryptoError::InvalidMessage)?;
    let padded = b64::decode(&opened.plaintext)?;
    let end = padded
        .iter()
        .rposition(|byte| *byte != 0)
        .filter(|at| padded[*at] == PADDING_START)
        .ok_or(CryptoError::InvalidMessage)?;
    parse(&padded[..end])
}

/// El texto corto del mensaje, como en la bandeja (`bodyText.ts` de la app).
fn summary(body: &Body, texts: &Texts) -> Result<String> {
    let of_kind = |labels: &HashMap<String, String>, kind: &str| {
        labels.get(kind).cloned().ok_or(CryptoError::InvalidMessage)
    };
    Ok(match body {
        Body::Text { text } => text.clone(),
        Body::Attachment {
            attachment,
            view_once: true,
            ..
        } => of_kind(&texts.view_once, &attachment.kind)?,
        Body::Attachment {
            attachment,
            caption,
            ..
        } => match caption.as_ref().or(attachment.name.as_ref()) {
            Some(text) => text.clone(),
            None => of_kind(&texts.attachment, &attachment.kind)?,
        },
        Body::Contact { contact } => {
            let name = contact
                .display_name
                .clone()
                .unwrap_or_else(|| format!("@{}", contact.username));
            texts.contact.replace("{name}", &name)
        }
        Body::Poll { poll } => format!("📊 {}", poll.question),
        Body::Event { event } => format!("📅 {}", event.title),
        Body::Call { action, video } if action == "invite" => if *video {
            &texts.video_call
        } else {
            &texts.call
        }
        .clone(),
        Body::Call { .. } => return Err(CryptoError::InvalidMessage),
    })
}

/// Sin los caracteres que dan la vuelta al texto: con ellos «…fdp.exe» se lee «…exe.pdf».
fn plain(text: &str) -> String {
    text.chars()
        .filter(|c| {
            let turns = matches!(c, '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}');
            *c == '\n' || !(turns || c.is_control())
        })
        .collect()
}

fn parse<T: serde::de::DeserializeOwned>(json: &[u8]) -> Result<T> {
    serde_json::from_slice(json).map_err(|_| CryptoError::InvalidMessage)
}
