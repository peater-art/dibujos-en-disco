# Buzón de «Dibujos en disco» (te manda los trabajos a tu Gmail)

Es un pequeño programa que vive en **tu** cuenta de Google. Cuando alguien pulsa «Enviar para grabar» en la app, este buzón recibe el archivo y te lo manda por correo, desde tu Gmail a tu Gmail. No guarda nada en Drive ni puede leer tu correo.

Se hace una sola vez y tarda unos 5 minutos.

## Pasos

1. Entra a **https://script.google.com** con tu cuenta de Gmail y pulsa **«Nuevo proyecto»**.
2. Borra lo que aparece en el editor y pega **todo** el contenido del archivo `Code.gs`.
3. Busca esta línea:
   ```
   const CLAVE = 'CAMBIA-ESTO';
   ```
   Cambia `CAMBIA-ESTO` por un código que inventes, por ejemplo `discos2026`. Ese es el **código de envío** que les das a quienes te mandan diseños. Sin él, la app no deja enviar.
4. Arriba, donde dice «Proyecto sin título», ponle un nombre: **Buzón Dibujos en disco**. Guarda con **Ctrl+S**.
5. Pulsa el botón azul **«Implementar»** → **«Nueva implementación»**. En el engranaje ⚙ elige **«Aplicación web»** y rellena:
   - **Ejecutar como:** Yo (tu correo)
   - **Quién tiene acceso:** Cualquier usuario (en algunas versiones dice «Cualquier persona»). No elijas la opción «con una cuenta de Google», porque quien te envía diseños no tendría por qué iniciar sesión.

   Después pulsa **«Implementar»**.
6. Google pide permiso. Pulsa **«Autorizar acceso»** y elige tu cuenta.
   - Saldrá «Google no ha verificado esta aplicación». Es normal, porque la app es tuya: pulsa **«Configuración avanzada»** → **«Ir a Buzón Dibujos en disco (no seguro)»**.
   - Comprueba que solo pida **enviar correo en tu nombre** y **ver tu dirección de correo**. Luego pulsa **«Permitir»**.
7. Copia la **«URL de la aplicación web»** (termina en `/exec`) y pégala en el chat con Claude. Con esa dirección se activa el botón «Enviar para grabar».

Para comprobar que funciona, abre esa URL en el navegador. Tiene que salir algo como `{"ok":true,"servicio":"Dibujos en disco","listo":true}`.

## Si más adelante cambias el código de envío

Edita `CLAVE`, guarda y ve a **«Implementar» → «Gestionar implementaciones»**. Pulsa el lápiz ✏, elige **Versión: «Nueva versión»** y pulsa **«Implementar»**. Así la dirección sigue siendo la misma y no hay que cambiar la app.

## Límites

Gmail deja enviar unos 100 correos al día con este método. Un diseño solo pesa entre 0,5 y 8 MB, y con una canción, unos 5 a 15 MB. La app no manda por correo más de 17 MB: para algo más grande pide descargar el archivo y enviarlo por WhatsApp como documento. Sin el código de envío nadie puede usar el buzón.
