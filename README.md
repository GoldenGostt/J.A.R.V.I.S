# J.A.R.V.I.S.

Asistente personal de escritorio para Windows 11 (Electron): voz, texto e IA (Gemini, Ollama o Claude), con interfaz holográfica.

## Instalar (sin programar)
1. Sube este proyecto a GitHub (rama `main`). La acción **Compilar instalador** se ejecuta sola.
2. Cuando termine (unos 5 minutos), ve a **Releases** y descarga `JARVIS-Setup.exe`.
3. Ejecútalo. Windows puede avisar de «editor desconocido» porque el instalador no está firmado: «Más información» → «Ejecutar de todos modos».
4. La primera vez se abre la ventana **Configuración** (solo esa vez; después, si falta una clave, JARVIS te lo avisa en el registro): pega tu clave de Gemini (gratis), elige micrófono y altavoces, y pulsa Guardar. Puedes volver con el botón «Configuración» o desde el icono de la bandeja.

## IA gratuita en la nube (por defecto)
JARVIS usa **Gemini**: la IA funciona en los servidores de Google, así que no carga tu PC. Necesita internet.
1. Entra en https://aistudio.google.com y pulsa «Get API key» (sin activar la facturación).
2. En JARVIS, abre «Configuración», elige **Gemini**, pega la clave y pulsa Guardar.

El plan gratuito tiene límites de uso y Google puede usar las conversaciones para mejorar sus productos: no le dictes datos privados. Con Gemini no hay búsqueda web.

## IA local (opcional)
JARVIS puede usar una IA **local con Ollama**: gratis, sin tarjeta y sin enviar nada a internet. con Ollama**: gratis, sin tarjeta y sin enviar nada a internet.
1. Instala Ollama desde https://ollama.com
2. En una terminal: `ollama pull qwen2.5:7b` (unos 5 GB; necesita 8 GB de RAM o más).
3. Deja Ollama abierto y usa JARVIS. En Configuración puedes cambiar de modelo o pasar a Claude (de pago, mucho más capaz).

La IA local es más limitada que Claude y no tiene búsqueda web propia; agenda, noticias, archivos y apps funcionan igual.

## Qué hace
- Se activa diciendo **«JARVIS»** y sigue en segundo plano (icono de la bandeja).
- **«JARVIS… wake up»** abre la ventana con una secuencia de arranque y un saludo hablado. JARVIS se configura solo para **arrancar con Windows, en segundo plano y sin ventana**, así que está siempre escuchando. Puedes desactivarlo en «Iniciar con Windows», en el menú del icono de la bandeja.
- **Pantalla completa:** botón «Pantalla completa» (arriba, junto a Configuración) o tecla **F11**; **Esc** la cierra.
- **Audio configurable:** elige el micrófono de entrada y los altavoces de salida desde Configuración.
- Conversa, programa y resuelve dudas (Claude + búsqueda web para datos actuales).
- **Agenda, diario y recordatorios** con hora exacta; avisa en voz alta al vencer cada tarea.
- **Noticias del mundo** por RSS, actualizadas cada 5 minutos (`src/config.js`).
- **Control del PC con permiso:** puede abrir cualquier aplicación, explorar carpetas, leer, crear, copiar, mover y borrar archivos (a la Papelera) y ejecutar comandos de PowerShell. Las apps básicas de `allowedApps` y las carpetas personales se usan sin preguntar; todo lo demás muestra un **aviso en pantalla** con «Denegar», «Permitir» y, en las acciones menos delicadas, «Permitir esta sesión». Escribir, mover, borrar y ejecutar comandos preguntan siempre. El permiso solo se da con un clic (no por voz) y, si no respondes en 90 s, se deniega. JARVIS nunca toca Windows, Program Files, la carpeta de inicio, la raíz de un disco, tus carpetas personales enteras ni su propia configuración. Si usas Gemini o Claude, lo que lea de un archivo se envía a ese servicio; con Ollama no sale de tu PC.
- **Abrir archivos e imágenes:** «JARVIS, abre mi última foto» o «abre el contrato de alquiler». Solo busca en Escritorio, Documentos, Descargas, Imágenes, Vídeos y Música, y nunca abre programas ni scripts.

## Desarrollo local
```
npm install
npm start
```

## Consumo en segundo plano
Con la ventana cerrada JARVIS solo mantiene la escucha de la palabra «JARVIS» (reconocimiento de voz de Windows, sin claves ni internet) y un temporizador para la próxima tarea. No hay ventana abierta, ni animaciones, ni consultas periódicas: las noticias se actualizan solo cuando las miras o se las pides. La ventana se crea al llamarlo y se destruye al cerrarla.

## Notas
- La palabra «JARVIS» la detecta el reconocimiento de voz de Windows (necesita el idioma español instalado). Si se activa sola, sube `JARVIS_WAKE_CONFIDENCE` (por defecto 0.7) en `%APPDATA%\JARVIS\.env`; si no te oye, bájala. También puedes usar el botón «Hablar» o escribir.
- Voz y reconocimiento usan las voces de Windows (instala el idioma español en Configuración si no entiende bien).
- Datos y claves en `%APPDATA%\JARVIS`.
- EL PROGRAMA TE PEIDIRA PERMISO AL USO DE SU DISPOSITIVO TOTAL PERO EN EL CODIGO TIENE ESCRITO UNA NORMA: NO PUEDO HACER NADA MANDADO EXTERNO A TU PC NI NADA ESCRITO EN EL CODIGO NI EN LOS ARCHIVOS PARA QUE SEA TOTAL LA SEGURIDAD Y LA CONFIANZA
