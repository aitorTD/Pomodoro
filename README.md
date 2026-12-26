# Pomontaña

Un temporizador pomodoro que se camina. Eliges una ruta de senderismo, un caminante la recorre en 3D mientras trabajas y cada descanso es una parada real del camino. Al llegar a la meta ganas la medalla de la ruta.

| Ruta | Duración | Tramos de 25 min |
| --- | --- | --- |
| Paseo de la Fuente | 25 min | 1 |
| Hayedo del Zorro | 55 min | 2 |
| Senda del Faro | 1 h 25 min | 3 |
| Ibón Azul | 1 h 55 min | 4 |
| Barrancos del Sol | 3 h 5 min | 6 |
| Pico Tresnieves | 4 h 10 min | 8 |

## Ponerla en marcha

Hace falta Node 22.18 o posterior.

```sh
npm install
npm run dev      # http://localhost:5173, con la API incluida
```

En desarrollo, `http://localhost:5173/?ritmo=60` hace que cada minuto dure un segundo. Sirve para ver paradas y llegadas sin esperar.

```sh
npm test         # rutas, tiempos, cuentas y sesiones
npm run build    # comprueba los tipos y compila en dist/
npm start        # sirve la app y la API en un solo puerto
```

| Variable | Para qué | Por defecto |
| --- | --- | --- |
| `PORT` | Puerto del servidor | `3000` |
| `DATA_DIR` | Carpeta de la base de datos SQLite | `./data` |
| `TRUST_PROXY` | `1` si hay un proxy inverso delante | sin definir |

En producción sírvela por HTTPS: la instalación, el modo sin conexión y los avisos lo necesitan.

### En Vercel

`vercel.json` ya lo deja listo: `npm run build:vercel` publica los archivos estáticos y una función con la API. Como ahí no hay disco propio, las cuentas se guardan en [Turso](https://turso.tech), que es SQLite.

1. En el proyecto de Vercel, abre «Storage», crea una base de datos Turso y conéctala al proyecto. Eso añade `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN`.
2. Vuelve a desplegar. Las tablas se crean solas.

Sin base de datos conectada se publica la versión de invitado, sin inicio de sesión.

### Sin servidor

Para alojarla sin servidor, `VITE_SIN_CUENTAS=1 npm run build` deja en `dist/` una versión estática sin inicio de sesión. Las medallas se guardan solo en el navegador.

## Cómo está hecha

- `shared/`: las rutas y el cálculo del tiempo. La posición del caminante sale siempre del reloj, así que no se desvía aunque la pestaña quede en segundo plano o se recargue la página.
- `server/`: API con Hono y SQLite, en un archivo propio o en Turso. Contraseñas con scrypt y sesiones en cookie `HttpOnly`.
- `src/world/`: el mundo en Three.js. El terreno se genera por trozos y se recicla mientras se avanza.
- `src/app/`: reloj, sesión, sonido, avisos y navegación.
- `src/ui/`: pantallas en Preact.

Para añadir una ruta, defínela en `shared/routes.ts`, dale paisaje en `src/world/biomes.ts`, isla en `src/world/islands.ts` y medalla en `src/ui/medal.tsx`.
