# Dibujos en disco

Es una app web para preparar una foto y grabarla como dibujo en la cara de un DVD. Funciona en el celular (iPhone y Android) y en el computador (Windows, Linux, Mac). También se puede instalar como app desde el navegador.

1. Elige una foto y acomódala: se arrastra con el dedo o el mouse, y se cambia de tamaño con dos dedos o la rueda.
2. Ajusta el tono mirando la vista previa del disco. Lo oscuro es lo que se quema.
3. Si quieres, agrega una canción (u otros archivos). Va dentro del disco, en un anillo muy fino junto al centro, y se puede escuchar en un computador o en un reproductor de DVD que lea MP3.
4. Pulsa **«Enviar para grabar»**. Quien graba los discos recibe el archivo por correo. Si no, pulsa **«Descargar archivo»** y mándalo como documento.

La foto se procesa en el propio equipo y no sale de ahí hasta que se pulsa «Enviar».

## Qué archivo se envía

Un PNG de 2048 × 2048 con la foto ya acomodada, que es lo mismo que el programa de escritorio le pasa a [Disc Image Studio](https://github.com/JiaFeiMiao-K-Cat/DiscImageStudio). Dentro lleva un bloque de texto `GrabadorImagenesDisco` con el disco (geometría del preset), el tono y los datos del pedido. Si se agregó música o archivos, van en el mismo PNG troceados en bloques privados `gdFi`, de 8 MB como máximo. Los visores de imágenes ignoran esos bloques. El programa de escritorio «Grabador de imágenes en disco» reconoce el trabajo al abrirlo. Si trae archivos, los saca a una carpeta, comprueba que no estén dañados y los deja puestos para que vayan dentro del disco. Así queda listo para grabar.

Por correo caben unos 17 MB en total. Para más (hasta 1,9 GB o la mitad del disco), se usa «Descargar archivo» y se manda por WhatsApp como «Documento».

## Archivos

- `index.html`, `estilo.css`, `app.js`: la app.
- `presets.json`: los tipos de disco. El primero de DVD es el Princo calibrado.
- `config.js`: la dirección del buzón (`envio`). Si está vacía, la app solo deja descargar el archivo.
- `sw.js` y `manifest.webmanifest`: permiten instalarla como app y abrirla sin conexión.
- `apps-script/`: el buzón de Google Apps Script que reenvía los trabajos al correo (ver su LEEME).

Licencia: GPL-3.0-or-later.
