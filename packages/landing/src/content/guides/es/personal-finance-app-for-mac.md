---
title: Cómo usar una app de finanzas personales en su Mac
description: Use MoneyMatter en un Mac sin descargar nada, añádala al Dock como una app propia, traiga su historial de otra aplicación y mantenga su iPhone sincronizado.
published: 2026-11-25
updated: 2026-12-23
related:
  - /features/dashboard
  - /features/import-transactions
  - /features/export-and-backup
docs:
  - label: Inicio rápido
    href: https://docs.moneymatter.app/getting-started/quick-start/
  - label: Otras fuentes de importación
    href: https://docs.moneymatter.app/import/other-import-sources/
  - label: Automatizaciones de pago en iPhone
    href: https://docs.moneymatter.app/iphone/payment-automations/
---

El software de finanzas personales para Mac solía significar una descarga, una licencia y un archivo de datos del que tenía que hacer copias usted mismo. MoneyMatter funciona de otra manera. Se ejecuta en su navegador, así que no hay nada que instalar, y sus datos están en su cuenta, así que su Mac, su iPhone y cualquier otro ordenador muestran las mismas cifras.

## ¿En qué navegadores de Mac funciona MoneyMatter?

Regístrese en moneymatter.app con Safari, Chrome, Firefox o Edge. Funciona igual en Mac con Intel y con Apple silicon, y no hay actualizaciones que instalar: siempre tiene la versión actual.

MoneyMatter necesita conexión a internet. No hay modo sin conexión.

![El panel de MoneyMatter con la barra lateral, la lista de saldos de las cuentas y los widgets «Balance trend», «Latest Transactions», «Cash Flow», «Expenses Structure» y «Categories Watchlist»](/img/landing/screenshots/features/getting-started/app-overview@2x.webp)

## ¿Puede MoneyMatter funcionar como una app propia en el Dock?

Puede dar a MoneyMatter su propia ventana y su propio icono en el Dock, para que esté junto a sus otras aplicaciones en lugar de escondida entre pestañas del navegador.

- **Safari** (macOS Sonoma o posterior): abra MoneyMatter y elija **Archivo** → **Añadir al Dock**.
- **Chrome**: abra MoneyMatter, haga clic en el menú ⋮ y después en **Cast, save and share** → **Install page as app**.

Ábrala desde el Dock, Launchpad o Spotlight como cualquier otra aplicación. Se abre sin la barra de direcciones ni las pestañas del navegador.

## ¿Cómo recibir recordatorios de pago en su Mac?

Abra **Ajustes** → **Notifications**, active **Browser notifications on this device** y haga clic en **Permitir**. A partir de ahí, MoneyMatter puede avisarle de un pago próximo, una alerta de precio de una lista de seguimiento, una alerta de pérdida no realizada o una invitación, incluso cuando su ventana está cerrada.

Si sale del navegador, lo que ocurre después depende de cuál use:

| Navegador              | Cuando se sale del navegador                                                          |
| ---------------------- | ------------------------------------------------------------------------------------- |
| Safari                 | Las notificaciones siguen llegando                                                    |
| Chrome, Edge o Firefox | Las notificaciones esperan hasta 24 horas y llegan cuando vuelve a abrir el navegador |

Si abre Chrome después de un fin de semana largo, las ventanas emergentes más antiguas ya no aparecen, pero todas las notificaciones siguen en la lista de la campana de MoneyMatter. Las notificaciones se activan por separado en cada navegador. Haga clic en **Send test notification** en la misma página para comprobar que llegan a su Mac.

## Introduzca transacciones desde el teclado

Estos atajos funcionan mientras el formulario de transacción está abierto:

| Atajo                  | Qué hace                                                           |
| ---------------------- | ------------------------------------------------------------------ |
| ⌘ + Intro              | Guarda la transacción                                              |
| ⌘ + Mayúsculas + Intro | Crea la transacción y deja el formulario abierto para la siguiente |
| ⌘ + D                  | Duplica la transacción que está editando                           |
| ⌥ Opción + T           | Abre sus plantillas cuando está añadiendo un gasto o un ingreso    |

Pongamos que tiene cinco recibos en efectivo del sábado. Haga clic en **Nueva transacción** en la parte superior de la aplicación, introduzca el primero y pulse ⌘ + Mayúsculas + Intro. El formulario se vacía, pero conserva la cuenta, la fecha y el tipo de pago, así que en los otros cuatro solo tiene que introducir el importe, la categoría y el beneficiario.

## ¿Puede traer su historial de otra aplicación?

Si viene de otra aplicación de finanzas, no tiene que empezar de cero:

- **Archivos CSV, OFX o QFX**, que los bancos y muchas aplicaciones de finanzas pueden exportar. Usted asigna las columnas de un archivo CSV, y MoneyMatter señala los posibles duplicados antes de guardar nada.
- **YNAB, Wallet by BudgetBakers y Microsoft Money** tienen sus propios importadores.
- **Extractos en PDF, capturas de pantalla de aplicaciones bancarias y fotos de extractos en papel** pasan por la IA, que enumera las transacciones para que las revise antes de guardar nada.

Cada importación tiene un límite de tamaño. Si un archivo CSV es más grande, divídalo e importe las partes una tras otra:

| Archivo                                     | Límite                        |
| ------------------------------------------- | ----------------------------- |
| CSV de un banco o de otra aplicación        | 10 MB y 50.000 transacciones  |
| OFX o QFX                                   | 10 MB y 100.000 transacciones |
| Microsoft Money (.mny)                      | 50 MB y 100.000 transacciones |
| Extracto en PDF, captura de pantalla o foto | Unos 7,5 MB por archivo       |

Tres casos que conviene conocer:

- **Su historial está en una hoja de cálculo de Numbers.** Expórtela primero desde Numbers como CSV, porque MoneyMatter no puede leer el archivo de Numbers.
- **Su banco solo muestra las transacciones en su sitio web.** Pulse Control + Mayúsculas + ⌘ + 4 y seleccione la lista para copiar una captura de pantalla de ella. Después abra **Importar desde cualquier fuente de texto** en MoneyMatter y pulse ⌘ + V.
- **Su archivo OFX o QFX procede de un bróker.** Ahí solo sirven los extractos de cuentas bancarias y de tarjetas de crédito, no los extractos de inversión.

Si una importación sale mal, elimínela desde **Historial de importaciones**. Así se quitan las transacciones que añadió, y puede corregir el archivo y volver a intentarlo.

Con el plan Plus también puede conectar su banco, y las transacciones nuevas llegan solas dos veces al día.

## Use la misma cuenta en su iPhone

La aplicación de MoneyMatter para iPhone está en beta pública en TestFlight. Inicie sesión con la misma cuenta, y todo lo que introduzca en su Mac estará allí, y al revés.

Con Plus, la aplicación para iPhone también añade acciones a la aplicación Atajos de Apple. Configure una automatización una vez, y su iPhone registra un pago cada vez que pasa la tarjeta en una tienda, o cuando su banco le envía un SMS sobre uno.

## Conserve su propia copia de sus datos

Sus datos no están atrapados en un archivo de un solo Mac, ni tampoco en MoneyMatter. Desde **Ajustes** puede:

- **Exportar** transacciones, presupuestos, suscripciones e inversiones como CSV, Excel o JSON.
- **Descargar una copia de seguridad**, un único zip con casi todos sus datos que puede dejar su cuenta tal como estaba.

Los archivos CSV se abren en Numbers, y una exportación admite hasta 250.000 filas.

MoneyMatter también guarda por sí sola una copia de seguridad cada noche posterior a un día en que haya usado la aplicación, y conserva las 7 más recientes. Una copia de seguridad no incluye sus conexiones bancarias, sus propias claves de IA ni los archivos adjuntos a sus transacciones, así que después de restaurarla tiene que volver a conectar sus bancos. Puede descargar copias de seguridad durante la prueba gratuita, pero para restaurarlas se necesita un plan de pago.

No se elimina nada cuando termina una prueba o una suscripción. Su cuenta pasa a ser de solo lectura, y aún puede iniciar sesión, verlo todo y descargar una exportación.

## ¿Cuándo le conviene más una aplicación de escritorio?

MoneyMatter no es la opción adecuada para todos los usuarios de Mac. Busque una aplicación que se instale si:

- **Trabaja sin conexión**, por ejemplo en vuelos o en algún lugar con mala conexión. Sin internet, MoneyMatter no carga sus datos.
- **Quiere que la única copia de sus datos esté en su propio disco.** En la versión en la nube, sus datos se almacenan en los servidores de MoneyMatter.

Para el segundo caso también hay un término medio. MoneyMatter es de código abierto, y puede ejecutarla por su cuenta con Docker en cualquier ordenador con al menos 2 GB de memoria, incluidos los Mac con Intel o con Apple silicon. Es gratis, y sus datos se quedan en su propia base de datos. A cambio, usted se encarga de las actualizaciones y de las copias de seguridad, y las conexiones bancarias y las funciones de IA necesitan sus propias claves. Si la ejecuta en su Mac, sus otros dispositivos solo pueden acceder a ella mientras el Mac está activo.
