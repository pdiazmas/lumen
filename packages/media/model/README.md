# Modelo que reconoce desnudos

`model.json` y `weights.bin` son el modelo `mobilenet_v2_mid` de [NSFWJS](https://github.com/infinitered/nsfwjs) 4.3.0 (Infinite Red, licencia MIT, en `LICENSE`), sin cambios: los pesos juntos y en binario en vez de en base64. Van aquí para no instalar el paquete entero, que trae tres modelos y TensorFlow.js con motores que el servidor no usa.

Recibe imágenes de 224 × 224 y devuelve cinco probabilidades: dibujo, dibujo sexual, neutra, sexual y provocativa. Se equivoca: solo sirve para que una persona mire antes lo dudoso (TRV-07).
